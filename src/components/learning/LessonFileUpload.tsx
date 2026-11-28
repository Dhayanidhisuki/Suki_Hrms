/**
 * Upload button for a lesson file (course builder): a video (MP4 / WebM, up to
 * 500 MB) or a document (PDF, PowerPoint, Word, up to 50 MB). Sends the file in
 * 8 MB pieces with a progress bar, retries a failed piece, and hands back the
 * URL the lesson stores. Limits and checks: src/lib/learning/courseMedia.ts.
 */

'use client';

import { useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import { Button } from '@/components/ui';

const ACCEPT = { VIDEO: '.mp4,.webm,video/mp4,video/webm', DOCUMENT: '.pdf,.ppt,.pptx,.doc,.docx' };
const HINT = { VIDEO: 'MP4 or WebM, up to 500 MB', DOCUMENT: 'PDF, PowerPoint or Word, up to 50 MB' };

interface Props {
  courseId: number;
  kind: 'VIDEO' | 'DOCUMENT';
  onUploaded: (url: string, fileName: string) => void;
  onError: (message: string) => void;
}

export default function LessonFileUpload({ courseId, kind, onUploaded, onError }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [pct, setPct] = useState<number | null>(null);

  const send = async (file: File) => {
    setPct(0);
    try {
      const base = `/api/courses/${courseId}/media`;
      const start = await fetch(base, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind, name: file.name, size: file.size }) });
      const s = await start.json().catch(() => ({}));
      if (!start.ok) throw new Error(s.error ?? 'Could not start the upload');
      const size: number = s.chunkBytes;
      for (let offset = 0; offset < file.size; offset += size) {
        const piece = file.slice(offset, Math.min(file.size, offset + size));
        let ok = false;
        for (let tryNo = 0; tryNo < 3 && !ok; tryNo++) {
          const r = await fetch(`${base}/${s.uploadId}?offset=${offset}`, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: piece }).catch(() => null);
          if (r?.ok) ok = true;
          else if (r && r.status < 500 && r.status !== 409) throw new Error((await r.json().catch(() => ({}))).error ?? 'Upload failed');
        }
        if (!ok) throw new Error('The connection dropped — try the upload again');
        setPct(Math.round(((offset + piece.size) / file.size) * 100));
      }
      const done = await fetch(`${base}/${s.uploadId}`, { method: 'POST' });
      const d = await done.json().catch(() => ({}));
      if (!done.ok) throw new Error(d.error ?? 'Could not finish the upload');
      onUploaded(d.url, d.name);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setPct(null);
      if (input.current) input.current.value = '';
    }
  };

  return (
    <div className="flex flex-col gap-1">
      <input ref={input} type="file" accept={ACCEPT[kind]} className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void send(f); }} />
      <Button type="button" variant="secondary" disabled={pct != null} onClick={() => input.current?.click()} title={HINT[kind]}>
        <Upload className="h-4 w-4" /> {pct != null ? `Uploading ${pct}%` : `Upload ${kind === 'VIDEO' ? 'video' : 'file'}`}
      </Button>
      {pct != null && (
        <div className="h-1.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-subtle)' }} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-full rounded-full transition-[width] duration-200 motion-reduce:transition-none" style={{ width: `${pct}%`, backgroundColor: 'var(--primary)' }} />
        </div>
      )}
    </div>
  );
}
