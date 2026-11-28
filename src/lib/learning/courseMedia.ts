/**
 * Uploaded lesson files for online courses (Online Learning BRD FR-2, decided
 * 27 Nov: videos up to 500 MB, MP4 / WebM; documents PDF, PPT/PPTX, DOC/DOCX).
 *
 *   The request proxy buffers at most 10 MB of a body (Next proxyClientMaxBodySize),
 *   so a file goes up in pieces of at most CHUNK_BYTES:
 *     start    → an upload id and a session file next to the growing .part file
 *     chunk    → appended in order (the offset must match what is already there,
 *                so a retried piece is not written twice)
 *     complete → size and real content checked (magic bytes), the file moved to
 *                uploads/courses/<companyId>/<courseId>/<uuid>.<ext>
 *   The lesson stores the serving URL /api/uploads/courses/…, opened by HR /
 *   admin or an employee enrolled in that course (see the uploads route).
 */

import { createReadStream } from 'fs';
import { mkdir, open, readFile, rename, rm, stat, writeFile, readdir } from 'fs/promises';
import path from 'path';
import { randomUUID } from 'crypto';
import { Readable } from 'stream';
import { contentMatchesExtension } from '@/lib/file-storage';

export const CHUNK_BYTES = 8 * 1024 * 1024;
export const LIMITS = {
  VIDEO: { bytes: 500 * 1024 * 1024, exts: ['.mp4', '.webm'], label: 'MP4 or WebM, up to 500 MB' },
  DOCUMENT: { bytes: 50 * 1024 * 1024, exts: ['.pdf', '.ppt', '.pptx', '.doc', '.docx'], label: 'PDF, PowerPoint or Word, up to 50 MB' },
} as const;
export type MediaKind = keyof typeof LIMITS;

export const MEDIA_CONTENT_TYPES: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.pdf': 'application/pdf',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

const ROOT = path.join(process.cwd(), 'uploads');
const TMP = path.join(ROOT, 'tmp-course-media');
const STALE_MS = 24 * 3600 * 1000;

interface Session { companyId: number; courseId: number; kind: MediaKind; ext: string; size: number; name: string; userId: number | null; createdAt: number }

const sessionPath = (id: string) => path.join(TMP, `${id}.json`);
const partPath = (id: string) => path.join(TMP, `${id}.part`);
const validId = (id: string) => /^[0-9a-f-]{36}$/.test(id);

/** Checks the file before any byte is sent. */
export function checkMedia(kind: string, name: string, size: number): { error: string } | { kind: MediaKind; ext: string } {
  if (kind !== 'VIDEO' && kind !== 'DOCUMENT') return { error: 'Upload a video or a document' };
  const ext = path.extname(name).toLowerCase();
  const lim = LIMITS[kind];
  if (!(lim.exts as readonly string[]).includes(ext)) return { error: `This lesson takes ${lim.label}` };
  if (!Number.isInteger(size) || size <= 0) return { error: 'The file is empty' };
  if (size > lim.bytes) return { error: `The file is larger than ${Math.round(lim.bytes / 1024 / 1024)} MB — ${lim.label}` };
  return { kind, ext };
}

async function cleanStale() {
  try {
    const now = Date.now();
    for (const f of await readdir(TMP)) {
      const s = await stat(path.join(TMP, f)).catch(() => null);
      if (s && now - s.mtimeMs > STALE_MS) await rm(path.join(TMP, f), { force: true });
    }
  } catch { /* nothing to clean */ }
}

export async function startUpload(input: Omit<Session, 'createdAt' | 'ext' | 'kind'> & { kind: string }): Promise<{ error: string } | { uploadId: string; chunkBytes: number }> {
  const ok = checkMedia(input.kind, input.name, input.size);
  if ('error' in ok) return ok;
  await mkdir(TMP, { recursive: true });
  void cleanStale();
  const id = randomUUID();
  const s: Session = { ...input, kind: ok.kind, ext: ok.ext, name: input.name.slice(0, 200), createdAt: Date.now() };
  await writeFile(sessionPath(id), JSON.stringify(s));
  await writeFile(partPath(id), Buffer.alloc(0));
  return { uploadId: id, chunkBytes: CHUNK_BYTES };
}

async function loadSession(id: string, companyId: number, courseId: number): Promise<Session | null> {
  if (!validId(id)) return null;
  try {
    const s = JSON.parse(await readFile(sessionPath(id), 'utf8')) as Session;
    return s.companyId === companyId && s.courseId === courseId ? s : null;
  } catch {
    return null;
  }
}

/** Appends one piece at `offset`. A piece already received (retry) is acknowledged, not written again. */
export async function appendChunk(id: string, companyId: number, courseId: number, offset: number, chunk: Uint8Array): Promise<{ error: string; status: number } | { received: number }> {
  const s = await loadSession(id, companyId, courseId);
  if (!s) return { error: 'Upload not found — start again', status: 404 };
  if (chunk.byteLength > CHUNK_BYTES) return { error: 'Piece too large', status: 413 };
  const have = (await stat(partPath(id))).size;
  if (offset < have && offset + chunk.byteLength <= have) return { received: have };
  if (offset !== have) return { error: `Expected the piece at ${have}`, status: 409 };
  if (have + chunk.byteLength > s.size) return { error: 'More data than the file size', status: 400 };
  const fh = await open(partPath(id), 'a');
  try { await fh.write(chunk); } finally { await fh.close(); }
  return { received: have + chunk.byteLength };
}

/** Checks the finished file and moves it into place. Returns the URL to store on the lesson. */
export async function completeUpload(id: string, companyId: number, courseId: number): Promise<{ error: string; status: number } | { url: string; name: string; size: number }> {
  const s = await loadSession(id, companyId, courseId);
  if (!s) return { error: 'Upload not found — start again', status: 404 };
  const size = (await stat(partPath(id))).size;
  if (size !== s.size) return { error: `Only ${size} of ${s.size} bytes arrived — try again`, status: 409 };
  const head = Buffer.alloc(1024);
  const fh = await open(partPath(id), 'r');
  try { await fh.read(head, 0, 1024, 0); } finally { await fh.close(); }
  if (!contentMatchesExtension(head, s.ext)) {
    await rm(partPath(id), { force: true }); await rm(sessionPath(id), { force: true });
    return { error: `The file's content is not a real ${s.ext} file`, status: 400 };
  }
  const rel = `courses/${companyId}/${courseId}/${randomUUID()}${s.ext}`;
  await mkdir(path.join(ROOT, path.dirname(rel)), { recursive: true });
  await rename(partPath(id), path.join(ROOT, rel));
  await rm(sessionPath(id), { force: true });
  return { url: `/api/uploads/${rel}`, name: s.name, size };
}

/** Stream a stored course file, honouring a Range header (video seeking). */
export async function streamCourseFile(relativePath: string, rangeHeader: string | null): Promise<Response | null> {
  if (!/^courses\/\d+\/\d+\/[0-9a-f-]{36}\.[a-z0-9]+$/.test(relativePath)) return null;
  const ext = path.extname(relativePath).toLowerCase();
  const type = MEDIA_CONTENT_TYPES[ext];
  if (!type) return null;
  const full = path.join(ROOT, relativePath);
  const info = await stat(full).catch(() => null);
  if (!info?.isFile()) return null;
  const total = info.size;
  const headers: Record<string, string> = {
    'Content-Type': type,
    'Accept-Ranges': 'bytes',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'private, max-age=31536000, immutable',
    ...(ext === '.ppt' || ext === '.pptx' || ext === '.doc' || ext === '.docx' ? { 'Content-Disposition': 'attachment' } : {}),
  };
  const m = rangeHeader?.match(/^bytes=(\d*)-(\d*)$/);
  if (m && (m[1] || m[2])) {
    let start = m[1] ? Number(m[1]) : total - Number(m[2]);
    let end = m[1] && m[2] ? Number(m[2]) : total - 1;
    start = Math.max(0, start);
    end = Math.min(total - 1, end);
    if (start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${total}` } });
    const stream = createReadStream(full, { start, end });
    return new Response(nodeToWeb(stream), {
      status: 206,
      headers: { ...headers, 'Content-Range': `bytes ${start}-${end}/${total}`, 'Content-Length': String(end - start + 1) },
    });
  }
  return new Response(nodeToWeb(createReadStream(full)), { status: 200, headers: { ...headers, 'Content-Length': String(total) } });
}

/** Node read stream → web stream, with back-pressure (a slow phone does not pile the video up in memory). */
function nodeToWeb(stream: ReturnType<typeof createReadStream>): ReadableStream<Uint8Array> {
  return Readable.toWeb(stream) as unknown as ReadableStream<Uint8Array>;
}
