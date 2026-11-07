/**
 * Punch photo check: does the selfie taken at punch-in / punch-out show the
 * same person as the employee's profile photo?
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

export type PhotoCheck = 'match' | 'mismatch' | 'noface' | 'multiple' | 'spoof' | 'noprofile' | 'error';

/** Similarity at or above this counts as the same person (0..1). Calibrate with real staff photos. */
export function matchThreshold(): number {
  const v = Number(process.env.FACE_MATCH_THRESHOLD);
  return Number.isFinite(v) && v > 0 && v < 1 ? v : 0.6;
}
/** Anti-spoof "real" score below this flags a photo of a photo / screen. */
const SPOOF_THRESHOLD = 0.3;

/** Minimal view of the parts of Human we use (the library ships its own types we cannot import by path). */
interface HumanFace { embedding?: number[]; real?: number; score?: number }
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

/** Decode a JPEG or PNG into an RGB tensor. Throws on anything else or a damaged file. */
async function toTensor(human: HumanLike, buf: Buffer) {
  const isJpeg = buf.length > 1024 && buf[0] === 0xff && buf[1] === 0xd8;
  const isPng = buf.length > 1024 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (isJpeg) {
    const { decode } = await import('jpeg-js');
    const img = decode(buf, { useTArray: true, formatAsRGBA: false, maxMemoryUsageInMB: 256, maxResolutionInMP: 40 });
    return human.tf.tensor3d(img.data as Uint8Array, [img.height, img.width, 3], 'int32');
  }
  if (isPng) {
    const { PNG } = await import('pngjs');
    const png = PNG.sync.read(buf);
    const rgb = new Uint8Array(png.width * png.height * 3);
    for (let i = 0, j = 0; i < png.data.length; i += 4) { rgb[j++] = png.data[i]!; rgb[j++] = png.data[i + 1]!; rgb[j++] = png.data[i + 2]!; }
    return human.tf.tensor3d(rgb, [png.height, png.width, 3], 'int32');
  }
  throw new Error('unsupported or incomplete image');
}

interface FaceRead { faces: number; embedding: number[] | null; real: number | null }

async function readFace(buf: Buffer): Promise<FaceRead> {
  const human = await loadHuman();
  const tensor = await toTensor(human, buf);
  try {
    const result = await human.detect(tensor);
    const faces = result.face.filter((f) => (f.score ?? 1) >= 0.5);
    const main = faces[0];
    return { faces: faces.length, embedding: main?.embedding?.length ? Array.from(main.embedding) : null, real: main?.real ?? null };
  } finally {
    tensor.dispose();
  }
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
  const embedding = JSON.stringify(read.embedding.map((v) => Math.round(v * 1e5) / 1e5));
  await prisma.employeeFaceTemplate.upsert({
    where: { employeeId },
    create: { employeeId, embedding, source },
    update: { embedding, source },
  });
  return read.embedding;
}

/** Compare one punch selfie (base64 data URL) with the employee's profile photo. */
export async function comparePunchPhoto(employeeId: number, photoDataUrl: string): Promise<{ check: PhotoCheck; score: number | null }> {
  try {
    const b64 = photoDataUrl.split(',')[1] ?? '';
    const punch = await readFace(Buffer.from(b64, 'base64'));
    if (punch.faces === 0 || !punch.embedding) return { check: 'noface', score: null };
    if (punch.faces > 1) return { check: 'multiple', score: null };
    if (punch.real !== null && punch.real < SPOOF_THRESHOLD) return { check: 'spoof', score: null };
    const profile = await profileEmbedding(employeeId);
    if (!profile) return { check: 'noprofile', score: null };
    const human = await loadHuman();
    const score = Math.round(human.match.similarity(punch.embedding, profile) * 100) / 100;
    return { check: score >= matchThreshold() ? 'match' : 'mismatch', score };
  } catch (err) {
    console.error('[face-check] could not compare punch photo', err instanceof Error ? err.message : err);
    return { check: 'error', score: null };
  }
}

/**
 * Check a stored punch photo and record the result on its AttendanceSourceDay
 * row. Called after the punch response is sent, so it never slows or blocks a punch.
 */
export async function checkStoredPunchPhoto(employeeId: number, date: Date, which: 'in' | 'out'): Promise<void> {
  const row = await prisma.attendanceSourceDay.findUnique({
    where: { employeeId_date_source: { employeeId, date, source: 'hrms' } },
    select: { inPhoto: true, outPhoto: true },
  });
  const photo = which === 'in' ? row?.inPhoto : row?.outPhoto;
  if (!photo) return;
  const { check, score } = await comparePunchPhoto(employeeId, photo);
  await prisma.attendanceSourceDay.update({
    where: { employeeId_date_source: { employeeId, date, source: 'hrms' } },
    data: which === 'in' ? { inPhotoCheck: check, inPhotoScore: score } : { outPhotoCheck: check, outPhotoScore: score },
  });
}

/** Results HR should look at (shown with a warning icon). */
export const PHOTO_WARNING_CHECKS: readonly string[] = ['mismatch', 'noface', 'multiple', 'spoof'];

export const PHOTO_CHECK_LABEL: Record<string, string> = {
  match: 'Matches profile photo',
  mismatch: "Doesn't match the profile photo",
  noface: 'No face found in the photo',
  multiple: 'More than one face in the photo',
  spoof: 'Looks like a photo of a photo or a screen',
  noprofile: 'No usable profile photo to compare with',
  error: 'Photo could not be checked',
};
