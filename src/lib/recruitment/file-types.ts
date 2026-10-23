/**
 * What a stored recruitment file is, by name — shared by the file-serving
 * routes (Content-Type) and the Preview button (which formats the browser can
 * show inline). Client-safe: no server imports.
 */

const MIME: Record<string, string> = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  txt: 'text/plain; charset=utf-8',
  csv: 'text/csv',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

const extOf = (name: string | null | undefined) => (name ?? '').split('?')[0].split('.').pop()?.toLowerCase() ?? '';

export function mimeForFileName(name: string | null | undefined): string {
  return MIME[extOf(name)] ?? 'application/octet-stream';
}

/** How the Preview button should show the file; null → download only (Word, Excel, …). */
export function previewKind(name: string | null | undefined): 'pdf' | 'image' | 'text' | null {
  const ext = extOf(name);
  if (ext === 'pdf') return 'pdf';
  if (['jpg', 'jpeg', 'png', 'webp', 'gif'].includes(ext)) return 'image';
  if (ext === 'txt') return 'text';
  return null;
}
