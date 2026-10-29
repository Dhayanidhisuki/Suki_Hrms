/**
 * Edit-and-preview for a letter whose company template has fields
 * (Admin > Document Templates). Left: every field, prefilled from HRMS —
 * branding (logo, company name) first; editable unless the admin locked it.
 * Right: the filled PDF, refreshed a moment after each edit. A logo picked
 * here is used for this letter only.
 */

'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Spinner } from '@/components/ui';
import { LOGO_SOURCE, type TemplateField } from '@/lib/document-placeholder-sources';

export type EditorField = TemplateField & { value: string };

export type TemplateEdits = { values: Record<string, string>; logoDataUrl: string | null };

async function fileToPngDataUrl(file: File): Promise<string> {
  const isSvg = /svg/i.test(file.type) || /\.svg$/i.test(file.name);
  if (!isSvg) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = () => reject(new Error('Could not read the image'));
      r.readAsDataURL(file);
    });
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const w = img.naturalWidth || 600;
    const h = img.naturalHeight || 200;
    const scale = Math.min(4, 1600 / Math.max(w, h));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/png');
  } finally {
    URL.revokeObjectURL(url);
  }
}

const BRANDING = new Set(['company.name', 'company.address', 'company.phone', 'company.email']);

export default function LetterTemplateEditor({
  fields,
  baseBody,
  hasCompanyLogo,
  onChange,
}: {
  fields: EditorField[];
  /** Letter type + person + extra inputs — sent with every preview. */
  baseBody: Record<string, unknown>;
  hasCompanyLogo: boolean;
  onChange: (edits: TemplateEdits) => void;
}) {
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(fields.map((f) => [f.key, f.value])));
  const [logoDataUrl, setLogoDataUrl] = useState<string | null>(null);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const logoInput = useRef<HTMLInputElement>(null);
  const hasLogoField = fields.some((f) => f.source === LOGO_SOURCE);

  const groups = useMemo(() => {
    const visible = fields.filter((f) => f.source !== LOGO_SOURCE && f.source !== 'letter.ref' && !f.hidden);
    return [
      { title: 'Branding', items: visible.filter((f) => BRANDING.has(f.source)) },
      { title: 'Letter fields', items: visible.filter((f) => !BRANDING.has(f.source)) },
    ].filter((g) => g.items.length);
  }, [fields]);

  useEffect(() => {
    onChange({ values, logoDataUrl });
  }, [values, logoDataUrl, onChange]);

  // Live preview, a moment after the last edit.
  const bodyKey = JSON.stringify({ baseBody, values, logoDataUrl });
  useEffect(() => {
    const ctl = new AbortController();
    const t = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch('/api/letters/preview', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...baseBody, values, logoDataUrl }),
          signal: ctl.signal,
        });
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Preview failed');
        const blob = await res.blob();
        setPdfUrl((old) => {
          if (old) URL.revokeObjectURL(old);
          return URL.createObjectURL(blob);
        });
        setError(null);
      } catch (e) {
        if (!ctl.signal.aborted) setError(e instanceof Error ? e.message : 'Preview failed');
      } finally {
        if (!ctl.signal.aborted) setLoading(false);
      }
    }, 450);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
    // bodyKey captures every input of the preview
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bodyKey]);

  useEffect(() => () => {
    if (pdfUrl) URL.revokeObjectURL(pdfUrl);
  }, [pdfUrl]);

  const input = 'form-control';

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <div className="space-y-5">
        {hasLogoField && (
          <div className="space-y-3 rounded-xl border border-[var(--border-main)] bg-[var(--bg-subtle)] p-4">
            <div className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">Logo</div>
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex h-12 w-28 items-center justify-center rounded-lg border border-[var(--border-main)] bg-white">
                {logoDataUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element -- logo picked for this letter (data URL)
                  <img src={logoDataUrl} alt="Logo for this letter" className="max-h-10 max-w-24 object-contain" />
                ) : (
                  <span className="px-1 text-center text-[10px] text-[var(--text-muted)]">{hasCompanyLogo ? 'Company logo' : 'No logo uploaded'}</span>
                )}
              </div>
              <div className="flex flex-col gap-1 text-xs">
                <button type="button" className="text-left font-semibold text-[var(--primary)] hover:underline" onClick={() => logoInput.current?.click()}>
                  Use a different logo for this letter
                </button>
                {logoDataUrl && (
                  <button type="button" className="text-left text-[var(--text-secondary)] hover:underline" onClick={() => setLogoDataUrl(null)}>
                    Back to the company logo
                  </button>
                )}
              </div>
              <input
                ref={logoInput}
                type="file"
                accept="image/png,image/jpeg,image/svg+xml,.svg"
                className="hidden"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (!f) return;
                  try {
                    setLogoDataUrl(await fileToPngDataUrl(f));
                  } catch (err) {
                    setError(err instanceof Error ? err.message : 'Could not read the logo');
                  }
                }}
              />
            </div>
          </div>
        )}
        {groups.map((g) => (
          <div key={g.title} className="space-y-3 rounded-xl border border-[var(--border-main)] bg-[var(--bg-subtle)] p-4">
            <div className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">{g.title}</div>
            {g.items.map((f) => (
              <label key={f.key} className="block text-sm">
                <span className="form-label">
                  {f.label}
                  {!f.editable && <span className="ml-1 text-[10px] text-[var(--text-muted)]">(locked)</span>}
                </span>
                {f.area || f.source === 'letter.body' ? (
                  <textarea
                    className={`${input} min-h-[140px] leading-relaxed`}
                    value={values[f.key] ?? ''}
                    disabled={!f.editable}
                    onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                  />
                ) : (
                  <input
                    className={input}
                    value={values[f.key] ?? ''}
                    disabled={!f.editable}
                    onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                  />
                )}
              </label>
            ))}
          </div>
        ))}
        <p className="text-[11px] text-[var(--text-muted)]">The reference number is assigned when the letter is generated. Edits apply to this letter only.</p>
      </div>
      <div className="relative min-h-[520px] overflow-hidden rounded-xl border border-[var(--border-main)] bg-[var(--bg-subtle)] lg:sticky lg:top-4 lg:self-start">
        {!pdfUrl && !error && (
          <div className="flex h-[520px] items-center justify-center text-sm text-[var(--text-muted)]">Preparing preview…</div>
        )}
        {pdfUrl && <iframe src={`${pdfUrl}#toolbar=0&navpanes=0&view=FitH`} title="Letter preview" className="h-[72vh] min-h-[520px] w-full bg-white" />}
        {loading && (
          <div className="absolute right-3 top-3 flex items-center gap-1.5 rounded-full bg-[var(--bg-card)] px-2.5 py-1 text-[11px] text-[var(--text-secondary)] shadow">
            <Spinner size={12} /> Updating preview
          </div>
        )}
        {error && <p className="absolute inset-x-3 bottom-3 rounded-md bg-[var(--bg-card)] px-3 py-2 text-xs text-[var(--color-danger)] shadow">{error}</p>}
      </div>
    </div>
  );
}
