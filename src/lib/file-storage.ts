/**
 * Local filesystem storage for employee uploads (profile photo, signature,
 * and — in later phases — education/passport/KYC documents).
 *
 * Files live under a project-root `uploads/` directory (outside `public/`,
 * so they are never served directly by Next's static file handler — access
 * goes through the permission-gated /api/uploads/[...path] route instead).
 */

import { mkdir, writeFile, readFile, unlink } from 'fs/promises';
import { existsSync } from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';

const UPLOADS_ROOT = path.join(process.cwd(), 'uploads');

const ALLOWED_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.pdf', '.webp', '.doc', '.docx', '.ppt', '.pptx', '.xls', '.xlsx', '.csv', '.txt', '.mp4', '.mov', '.webm', '.zip']);

const MAX_FILE_BYTES = 25 * 1024 * 1024;
const MAX_VIDEO_BYTES = 200 * 1024 * 1024;
const VIDEO_EXTENSIONS = new Set(['.mp4', '.mov', '.webm']);

const startsWith = (b: Buffer, sig: number[], offset = 0) => sig.every((v, i) => b[offset + i] === v);

/**
 * Magic-byte check: the bytes must look like the type the name claims, so
 * an HTML/script file renamed to .pdf or .png is refused. Text types (csv,
 * txt) just must not be binary.
 */
export function contentMatchesExtension(b: Buffer, ext: string): boolean {
  if (b.length === 0) return false;
  switch (ext) {
    case '.jpg':
    case '.jpeg': return startsWith(b, [0xff, 0xd8, 0xff]);
    case '.png': return startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case '.webp': return startsWith(b, [0x52, 0x49, 0x46, 0x46]) && startsWith(b, [0x57, 0x45, 0x42, 0x50], 8);
    case '.pdf': return b.subarray(0, 1024).includes('%PDF-');
    case '.docx':
    case '.xlsx':
    case '.pptx':
    case '.zip': return startsWith(b, [0x50, 0x4b, 0x03, 0x04]) || startsWith(b, [0x50, 0x4b, 0x05, 0x06]);
    case '.doc':
    case '.xls':
    case '.ppt': return startsWith(b, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    case '.mp4':
    case '.mov': return startsWith(b, [0x66, 0x74, 0x79, 0x70], 4) || startsWith(b, [0x6d, 0x6f, 0x6f, 0x76], 4) || startsWith(b, [0x77, 0x69, 0x64, 0x65], 4);
    case '.webm': return startsWith(b, [0x1a, 0x45, 0xdf, 0xa3]);
    case '.csv':
    case '.txt': return !b.subarray(0, 8192).includes(0);
    default: return false;
  }
}

/**
 * Used both for the subdir passed to saveUploadedFile (no dots expected)
 * and for the full relative path passed to readStoredFile (which DOES
 * include a file extension, e.g. "employees/12/<uuid>.jpg") — the allowed
 * character set must include '.' or every stored file's extension gets
 * silently stripped, breaking every read. '..' is still rejected explicitly
 * to block path traversal.
 */
function sanitizeSubdir(subdir: string): string {
  const cleaned = subdir.replace(/[^a-zA-Z0-9/_.-]/g, '');
  if (cleaned.includes('..')) throw new Error('Invalid subdirectory path.');
  return cleaned;
}

/**
 * Save an uploaded file under uploads/<subdir>/. Returns the relative path
 * to store in the DB (e.g. "employees/12/photo-<uuid>.jpg").
 */
export async function saveUploadedFile(
  buffer: Buffer,
  subdir: string,
  originalFilename: string
): Promise<string> {
  const ext = path.extname(originalFilename).toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    throw new Error(`File type ${ext || '(none)'} is not allowed.`);
  }
  // Security audit 2026-11-07 (L6): check size and real content, not just the name.
  const limit = VIDEO_EXTENSIONS.has(ext) ? MAX_VIDEO_BYTES : MAX_FILE_BYTES;
  if (buffer.length > limit) {
    throw new Error(`File is too large (max ${Math.round(limit / (1024 * 1024))} MB).`);
  }
  if (!contentMatchesExtension(buffer, ext)) {
    throw new Error(`The file's content does not match its ${ext} extension.`);
  }

  const safeSubdir = sanitizeSubdir(subdir);
  const dir = path.join(UPLOADS_ROOT, safeSubdir);
  await mkdir(dir, { recursive: true });

  const filename = `${randomUUID()}${ext}`;
  const fullPath = path.join(dir, filename);
  await writeFile(fullPath, buffer);

  return path.join(safeSubdir, filename).replace(/\\/g, '/');
}

/** Remove a previously stored file — silent if already gone. */
export async function deleteStoredFile(relativePath: string): Promise<void> {
  try {
    const safe = sanitizeSubdir(relativePath);
    await unlink(path.join(UPLOADS_ROOT, safe));
  } catch {
    /* file already absent or path rejected — nothing left to remove */
  }
}

/** Read a previously stored file by its relative path. */
export async function readStoredFile(relativePath: string): Promise<Buffer> {
  const safe = sanitizeSubdir(relativePath);
  const fullPath = path.join(UPLOADS_ROOT, safe);
  if (!existsSync(fullPath)) {
    throw new Error('File not found.');
  }
  return readFile(fullPath);
}
