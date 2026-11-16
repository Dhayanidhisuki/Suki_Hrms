/**
 * The letter screen for a published Document Template (Masters → Communication
 * → Document Templates): each section's wording for the chosen person — their
 * designation's variant already applied — editable for this one letter only,
 * beside the letter as it will be issued. The template itself is not changed.
 */

'use client';

import { useEffect, useRef, useState } from 'react';
import { Alert, Spinner, StatusBadge } from '@/components/ui';

export type EditableLetter = {
  versionNo: number;
  title: string;
  greeting: string;
  sections: { id: string; heading: string; body: string; variant: string | null }[];
};

export type LetterWording = { greeting: string; sections: { id: string; body: string }[] };

export default function EditableLetterPanel({ letter, baseBody, onChange }: {
  letter: EditableLetter;
  /** Letter type + person + extra inputs — sent with every preview. */
  baseBody: Record<string, unknown>;
  onChange: (w: LetterWording) => void;
}) {
  const [wording, setWording] = useState<LetterWording>(() => ({
    greeting: letter.greeting,
    sections: letter.sections.map((s) => ({ id: s.id, body: s.body })),
  }));
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);
  const lastUrl = useRef<string | null>(null);

  useEffect(() => {
    onChange(wording);
  }, [wording, onChange]);

  // The letter as it will be issued, refreshed a moment after each edit.
  useEffect(() => {
    const id = ++seq.current;
    const t = setTimeout(async () => {
      try {
        const res = await fetch('/api/letters/preview', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...baseBody, wording }),
        });
        if (id !== seq.current) return;
        if (!res.ok) {
          const j = await res.json().catch(() => ({}));
          setError((j as { error?: string }).error ?? 'Preview failed');
          return;
        }
        const url = URL.createObjectURL(await res.blob());
        if (id !== seq.current) { URL.revokeObjectURL(url); return; }
        if (lastUrl.current) URL.revokeObjectURL(lastUrl.current);
        lastUrl.current = url;
        setPreview(url);
        setError(null);
      } catch {
        if (id === seq.current) setError('Preview failed');
      }
    }, 500);
    return () => clearTimeout(t);
  }, [baseBody, wording]);

  useEffect(() => () => { if (lastUrl.current) URL.revokeObjectURL(lastUrl.current); }, []);

  const setBody = (id: string, body: string) =>
    setWording((w) => ({ ...w, sections: w.sections.map((s) => (s.id === id ? { ...s, body } : s)) }));
  const changed = (id: string) => letter.sections.find((s) => s.id === id)?.body !== wording.sections.find((s) => s.id === id)?.body;

  return (
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_420px]">
      <div className="space-y-3">
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
          Using your company’s <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>{letter.title}</span> template (version {letter.versionNo}).
          Change the wording for this letter only if you need to — the template stays as it is.
        </p>
        {letter.greeting && (
          <label className="block">
            <span className="form-label">Greeting</span>
            <input className="form-control" value={wording.greeting} onChange={(e) => setWording((w) => ({ ...w, greeting: e.target.value }))} maxLength={200} />
          </label>
        )}
        {letter.sections.map((s) => (
          <div key={s.id}>
            <div className="mb-1 flex flex-wrap items-center gap-2">
              <span className="form-label mb-0">{s.heading}</span>
              {s.variant && <StatusBadge tone="info" size="xs">{s.variant} wording</StatusBadge>}
              {changed(s.id) && <StatusBadge tone="warning" size="xs">Changed for this letter</StatusBadge>}
            </div>
            <textarea
              className="form-control font-mono text-[13px] leading-relaxed"
              rows={Math.min(14, Math.max(3, (wording.sections.find((x) => x.id === s.id)?.body ?? '').split('\n').length + 1))}
              value={wording.sections.find((x) => x.id === s.id)?.body ?? ''}
              onChange={(e) => setBody(s.id, e.target.value)}
            />
          </div>
        ))}
      </div>
      <div className="rounded-xl border p-2 xl:sticky xl:top-4" style={{ borderColor: 'var(--border-main)', background: 'var(--bg-subtle)' }}>
        {error && <Alert tone="warning">{error}</Alert>}
        {preview ? (
          <iframe src={`${preview}#toolbar=0&navpanes=0&view=FitH`} title="Letter preview" className="h-[640px] w-full rounded border bg-white" style={{ borderColor: 'var(--border-main)' }} />
        ) : (
          <div className="flex h-[640px] items-center justify-center"><Spinner /></div>
        )}
      </div>
    </div>
  );
}
