/**
 * Punch photo check: does the selfie taken at punch-in / punch-out show the
 * same person as the employee's face photos?
 *
 * The selfie is compared with every photo of the employee's approved face
 * enrollment (straight, left, right, chin up, chin down, plus recent punches
 * that matched very strongly — src/lib/faceEnrollment.ts) and the best
 * match counts. An employee with no approved enrollment is compared with the
 * profile photo, as before.
 *
 * Runs on this server with the open-source @vladmandic/human face models
 * (TensorFlow.js on its WebAssembly backend — no native modules, no
 * download at runtime, photos never leave the server). The punch is never
 * blocked: the result is stored on AttendanceSourceDay and HR sees a
 * warning on Daily Attendance.
 *
 * Results: match | mismatch | noface | multiple | spoof | noprofile | error.
 *
 * Images are decoded with pure-JavaScript decoders (jpeg-js, pngjs) that
 * throw on bad input instead of crashing the process; anything that is not
 * a complete JPEG/PNG is treated as unreadable.
 */

import path from 'node:path';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { prisma } from './prisma';
import { identityMatch, punchRejection, shouldLearn, MAX_AUTO_SAMPLES, type RefFace } from './faceScoring';

export type PhotoCheck = 'match' | 'mismatch' | 'noface' | 'multiple' | 'spoof' | 'small' | 'noprofile' | 'error';

/**
 * Similarity to the straight photo (or a learned punch) at or above this counts
 * as the same person (0..1). 0.55 from Suki's real punches, 11 Nov 2026: the
 * account holder 0.57–0.68, other people 0.48 and below. Few samples so far —
 * keep calibrating with FACE_MATCH_THRESHOLD as more staff enrol.
 */
export function matchThreshold(): number {
  const v = Number(process.env.FACE_MATCH_THRESHOLD);
  return Number.isFinite(v) && v > 0 && v < 1 ? v : 0.55;
}
/** A punch matching the enrolled photos at least this well is added to them (0..1). */
export function learnThreshold(): number {
  const v = Number(process.env.FACE_AUTO_LEARN_THRESHOLD);
  return Number.isFinite(v) && v > 0 && v < 1 ? v : 0.8;
}
/** Anti-spoof "real" score below this flags a photo of a photo / screen. */
const SPOOF_THRESHOLD = 0.3;
/** An enrollment photo's face must be at least this share of the image width. */
const MIN_FACE_WIDTH = 0.15;
/**
 * A punch selfie whose face is narrower than this share of the photo is too
 * small to identify reliably (a far-away face scores close to anyone). Real
 * punches on Suki: 0.51–0.74; the wrongly matched punch: 0.26.
 */
const MIN_PUNCH_FACE_WIDTH = 0.35;

/** Minimal view of the parts of Human we use (the library ships its own types we cannot import by path). */
interface HumanFace { embedding?: number[]; real?: number; score?: number; box?: [number, number, number, number] }
interface HumanLike {
  load(): Promise<void>;
  detect(input: unknown): Promise<{ face: HumanFace[] }>;
  match: { similarity(a: number[], b: number[]): number };
  tf: { tensor3d(data: Int32Array | Uint8Array, shape: [number, number, number], dtype: string): { dispose(): void } };
}

let humanPromise: Promise<HumanLike> | null = null;

/** Node's fetch cannot read file:// URLs; the model loader uses fetch, so serve local model files. */
function installFileFetch() {
  const g = globalThis as unknown as { __hrmsFileFetch?: boolean; fetch: typeof fetch };
  if (g.__hrmsFileFetch) return;
  g.__hrmsFileFetch = true;
  const real = g.fetch.bind(globalThis);
  g.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url.startsWith('file://')) {
      const buf = readFileSync(fileURLToPath(url));
      return new Response(buf, { status: 200, headers: { 'content-type': url.endsWith('.json') ? 'application/json' : 'application/octet-stream' } });
    }
    return real(input as RequestInfo, init);
  }) as typeof fetch;
}

function loadHuman(): Promise<HumanLike> {
  if (humanPromise) return humanPromise;
  humanPromise = (async () => {
    installFileFetch();
    const root = process.cwd();
    // Loaded by file path at runtime: the package's export map is malformed,
    // and the models/wasm files must be read from node_modules, not bundled.
    const nodeRequire = createRequire(path.join(root, 'package.json'));
    const mod = nodeRequire(path.join(root, 'node_modules/@vladmandic/human/dist/human.node-wasm.js')) as { Human: new (cfg: unknown) => HumanLike };
    const human = new mod.Human({
      backend: 'wasm',
      wasmPath: pathToFileURL(path.join(root, 'node_modules/@tensorflow/tfjs-backend-wasm/dist')).href + '/',
      modelBasePath: pathToFileURL(path.join(root, 'node_modules/@vladmandic/human/models')).href + '/',
      debug: false,
      face: {
        enabled: true,
        detector: { rotation: false, maxDetected: 3 },
        mesh: { enabled: true },
        iris: { enabled: false },
        description: { enabled: true },
        emotion: { enabled: false },
        antispoof: { enabled: true },
        liveness: { enabled: false },
      },
      body: { enabled: false }, hand: { enabled: false }, object: { enabled: false }, gesture: { enabled: false }, segmentation: { enabled: false },
    });
    await human.load();
    return human;
  })().catch((err) => {
    humanPromise = null; // retry on the next call
    throw err;
  });
  return humanPromise;
}

interface Rgb { data: Uint8Array; width: number; height: number }

/** Decode a JPEG or PNG into RGB pixels. Throws on anything else or a damaged file. */
async function decodeRgb(buf: Buffer): Promise<Rgb> {
  const isJpeg = buf.length > 1024 && buf[0] === 0xff && buf[1] === 0xd8;
  const isPng = buf.length > 1024 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (isJpeg) {
    const { decode } = await import('jpeg-js');
    const img = decode(buf, { useTArray: true, formatAsRGBA: false, maxMemoryUsageInMB: 256, maxResolutionInMP: 40 });
    return { data: img.data as Uint8Array, width: img.width, height: img.height };
  }
  if (isPng) {
    const { PNG } = await import('pngjs');
    const png = PNG.sync.read(buf);
    const rgb = new Uint8Array(png.width * png.height * 3);
    for (let i = 0, j = 0; i < png.data.length; i += 4) { rgb[j++] = png.data[i]!; rgb[j++] = png.data[i + 1]!; rgb[j++] = png.data[i + 2]!; }
    return { data: rgb, width: png.width, height: png.height };
  }
  throw new Error('unsupported or incomplete image');
}

interface FaceRead { faces: number; embedding: number[] | null; real: number | null; widthShare: number | null; image: Rgb }

async function readFace(buf: Buffer): Promise<FaceRead> {
  const human = await loadHuman();
  const image = await decodeRgb(buf);
  const tensor = human.tf.tensor3d(image.data, [image.height, image.width, 3], 'int32');
  try {
    const result = await human.detect(tensor);
    const faces = result.face.filter((f) => (f.score ?? 1) >= 0.5);
    const main = faces[0];
    return {
      faces: faces.length,
      embedding: main?.embedding?.length ? Array.from(main.embedding) : null,
      real: main?.real ?? null,
      widthShare: main?.box ? main.box[2] / image.width : null,
      image,
    };
  } finally {
    tensor.dispose();
  }
}

const dataUrlBuffer = (dataUrl: string) => Buffer.from(dataUrl.split(',')[1] ?? '', 'base64');

/** Similarity of two face embeddings (0..1), as the punch check measures it. */
export async function faceSimilarity(): Promise<(a: number[], b: number[]) => number> {
  const human = await loadHuman();
  return (a, b) => human.match.similarity(a, b);
}

const roundEmbedding = (e: number[]) => e.map((v) => Math.round(v * 1e5) / 1e5);

/** A small JPEG copy (max 320 px wide) for HR to review, made from the very pixels that were analysed. */
async function thumbnail(img: Rgb): Promise<string> {
  const { encode } = await import('jpeg-js');
  const scale = Math.min(1, 320 / img.width);
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  const out = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) {
    const sy = Math.min(img.height - 1, Math.floor(y / scale));
    for (let x = 0; x < w; x++) {
      const sx = Math.min(img.width - 1, Math.floor(x / scale));
      const si = (sy * img.width + sx) * 3;
      const di = (y * w + x) * 4;
      out[di] = img.data[si]!; out[di + 1] = img.data[si + 1]!; out[di + 2] = img.data[si + 2]!; out[di + 3] = 255;
    }
  }
  return 'data:image/jpeg;base64,' + Buffer.from(encode({ data: out, width: w, height: h }, 80).data).toString('base64');
}

export type EnrollPhotoProblem = 'unreadable' | 'unavailable' | 'noface' | 'multiple' | 'spoof' | 'small';

export const ENROLL_PROBLEM_TEXT: Record<EnrollPhotoProblem, string> = {
  unreadable: 'The photo could not be read. Please try again.',
  unavailable: "The photo check isn't working right now. Please try again in a few minutes, or tell HR.",
  noface: 'No face found. Make sure your face is in the oval and well lit.',
  multiple: 'More than one face in the photo. Only you should be in the frame.',
  spoof: 'This looks like a photo of a photo or a screen. Use your live face.',
  small: 'Your face is too small. Move closer to the camera.',
};

/** Check one enrollment photo and, if usable, return its embedding and a review thumbnail. */
export async function analyzeEnrollPhoto(photoDataUrl: string): Promise<{ ok: true; embedding: number[]; thumbnail: string } | { ok: false; problem: EnrollPhotoProblem }> {
  // A model that fails to load is a server problem, not a bad photo — say so, and log it.
  try {
    await loadHuman();
  } catch (err) {
    console.error('[face-check] face model could not be loaded', err instanceof Error ? err.message : err);
    return { ok: false, problem: 'unavailable' };
  }
  let read: FaceRead;
  try {
    read = await readFace(dataUrlBuffer(photoDataUrl));
  } catch {
    return { ok: false, problem: 'unreadable' };
  }
  if (read.faces === 0 || !read.embedding) return { ok: false, problem: 'noface' };
  if (read.faces > 1) return { ok: false, problem: 'multiple' };
  if (read.real !== null && read.real < SPOOF_THRESHOLD) return { ok: false, problem: 'spoof' };
  if (read.widthShare !== null && read.widthShare < MIN_FACE_WIDTH) return { ok: false, problem: 'small' };
  return { ok: true, embedding: roundEmbedding(read.embedding), thumbnail: await thumbnail(read.image) };
}

/** The employee's approved face photos (enrolled poses + learned punches), or none. */
export async function activeGallery(employeeId: number): Promise<{ enrollmentId: number; refs: (RefFace & { id: number; createdAt: Date })[] } | null> {
  const enrollment = await prisma.faceEnrollment.findFirst({
    where: { employeeId, status: 'approved' },
    orderBy: { reviewedAt: 'desc' },
    select: { id: true, samples: { select: { id: true, pose: true, embedding: true, createdAt: true } } },
  });
  if (!enrollment) return null;
  const refs = enrollment.samples.flatMap((s) => {
    try { return [{ id: s.id, pose: s.pose, createdAt: s.createdAt, embedding: JSON.parse(s.embedding) as number[] }]; } catch { return []; }
  });
  return refs.length ? { enrollmentId: enrollment.id, refs } : null;
}

/** The profile photo's embedding, from the cache or computed (and cached) now. */
async function profileEmbedding(employeeId: number): Promise<number[] | null> {
  const emp = await prisma.employee.findUnique({
    where: { id: employeeId },
    select: { profilePhoto: true, profilePhotoPath: true, faceTemplate: { select: { embedding: true, source: true } } },
  });
  if (!emp?.profilePhoto) return null;
  const source = emp.profilePhotoPath ?? 'db';
  if (emp.faceTemplate && emp.faceTemplate.source === source) {
    try { return JSON.parse(emp.faceTemplate.embedding) as number[]; } catch { /* recompute */ }
  }
  const read = await readFace(Buffer.from(emp.profilePhoto));
  if (!read.embedding || read.faces !== 1) return null;
  const embedding = JSON.stringify(roundEmbedding(read.embedding));
  await prisma.employeeFaceTemplate.upsert({
    where: { employeeId },
    create: { employeeId, embedding, source },
    update: { embedding, source },
  });
  return read.embedding;
}

export interface PunchCompare {
  check: PhotoCheck;
  score: number | null;
  /** Which reference matched best: an enrolled pose, "auto", or "profile". */
  matched: string | null;
}

/** Compare one punch selfie (base64 data URL) with the employee's face photos. */
async function comparePunch(employeeId: number, photoDataUrl: string): Promise<PunchCompare & { learn?: { enrollmentId: number; embedding: number[]; autoCount: number; oldestAutoIds: number[] } }> {
  try {
    const punch = await readFace(dataUrlBuffer(photoDataUrl));
    if (punch.faces === 0 || !punch.embedding) return { check: 'noface', score: null, matched: null };
    if (punch.faces > 1) return { check: 'multiple', score: null, matched: null };
    if (punch.real !== null && punch.real < SPOOF_THRESHOLD) return { check: 'spoof', score: null, matched: null };
    if (punch.widthShare !== null && punch.widthShare < MIN_PUNCH_FACE_WIDTH) return { check: 'small', score: null, matched: null };
    const human = await loadHuman();
    const sim = (a: number[], b: number[]) => human.match.similarity(a, b);

    const gallery = await activeGallery(employeeId);
    if (gallery) {
      // Identity is decided on the straight photo and learned punches, not side views (identityMatch).
      const best = identityMatch(punch.embedding, gallery.refs, sim)!;
      const check: PhotoCheck = best.score >= matchThreshold() ? 'match' : 'mismatch';
      const autos = gallery.refs.filter((r) => r.pose === 'auto').sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
      const learn = check === 'match' && shouldLearn({ matchedPose: best.pose, score: best.score, learnThreshold: learnThreshold() })
        ? { enrollmentId: gallery.enrollmentId, embedding: roundEmbedding(punch.embedding), autoCount: autos.length, oldestAutoIds: autos.map((a) => a.id) }
        : undefined;
      return { check, score: best.score, matched: best.pose, learn };
    }

    const profile = await profileEmbedding(employeeId);
    if (!profile) return { check: 'noprofile', score: null, matched: null };
    const score = Math.round(sim(punch.embedding, profile) * 100) / 100;
    return { check: score >= matchThreshold() ? 'match' : 'mismatch', score, matched: 'profile' };
  } catch (err) {
    console.error('[face-check] could not compare punch photo', err instanceof Error ? err.message : err);
    return { check: 'error', score: null, matched: null };
  }
}

/** Compare one punch selfie (base64 data URL) with the employee's face photos. */
export async function comparePunchPhoto(employeeId: number, photoDataUrl: string): Promise<PunchCompare> {
  const { check, score, matched } = await comparePunch(employeeId, photoDataUrl);
  return { check, score, matched };
}

/**
 * Check a stored punch photo and record the result on its AttendanceSourceDay
 * row. Called after the punch response is sent, so it never slows or blocks a
 * punch. A very strong match against enrolled photos is added to them
 * (learn = false when re-checking old punches, so history isn't learned twice).
 */
export async function checkStoredPunchPhoto(employeeId: number, date: Date, which: 'in' | 'out', opts: { learn?: boolean } = {}): Promise<void> {
  const row = await prisma.attendanceSourceDay.findUnique({
    where: { employeeId_date_source: { employeeId, date, source: 'hrms' } },
    select: { inPhoto: true, outPhoto: true },
  });
  const photo = which === 'in' ? row?.inPhoto : row?.outPhoto;
  if (!photo) return;
  const { check, score, matched, learn } = await comparePunch(employeeId, photo);
  await prisma.attendanceSourceDay.update({
    where: { employeeId_date_source: { employeeId, date, source: 'hrms' } },
    data: which === 'in'
      ? { inPhotoCheck: check, inPhotoScore: score, inPhotoMatch: matched }
      : { outPhotoCheck: check, outPhotoScore: score, outPhotoMatch: matched },
  });
  if (learn && opts.learn !== false) {
    await prisma.employeeFaceSample.create({
      data: { employeeId, enrollmentId: learn.enrollmentId, pose: 'auto', embedding: JSON.stringify(learn.embedding) },
    });
    const surplus = learn.autoCount + 1 - MAX_AUTO_SAMPLES;
    if (surplus > 0) await prisma.employeeFaceSample.deleteMany({ where: { id: { in: learn.oldestAutoIds.slice(0, surplus) } } });
  }
}

/** Results HR should look at (shown with a warning icon). */
export const PHOTO_WARNING_CHECKS: readonly string[] = ['mismatch', 'noface', 'multiple', 'spoof', 'small'];

export const PHOTO_CHECK_LABEL: Record<string, string> = {
  match: "Matches the employee's face photos",
  mismatch: "Doesn't match the employee's face photos",
  noface: 'No face found in the photo',
  multiple: 'More than one face in the photo',
  spoof: 'Looks like a photo of a photo or a screen',
  small: 'Face too small in the photo to check',
  noprofile: 'No face photos or usable profile photo to compare with',
  error: 'Photo could not be checked',
  fingerprint: 'Verified by fingerprint on the registered phone (no photo)',
};

/** Punches are refused on a failed face check unless FACE_PUNCH_ENFORCE=off (then HR only sees a warning). */
export function punchEnforced(): boolean {
  return (process.env.FACE_PUNCH_ENFORCE ?? '').trim().toLowerCase() !== 'off';
}

/**
 * Checked BEFORE a punch is saved: the message to refuse it with, or null to
 * accept it. Only the account holder may punch — see punchRejection for what
 * is refused and what is let through.
 */
export async function punchPhotoRejection(employeeId: number, photoDataUrl: string): Promise<string | null> {
  if (!punchEnforced()) return null;
  const { check, score, matched } = await comparePunch(employeeId, photoDataUrl);
  const refusal = punchRejection({ check, matched });
  if (refusal) console.warn(`[face-check] punch refused for employee ${employeeId}: ${check}${score != null ? ` (score ${score}, closest ${matched})` : ''}`);
  return refusal;
}
