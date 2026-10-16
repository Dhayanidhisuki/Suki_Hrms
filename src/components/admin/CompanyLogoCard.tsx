/**
 * The company logo printed on document templates (Admin > Document
 * Templates). Every template with a logo field picks up a new upload
 * automatically. The logo must fit the templates' logo box — same shape and a
 * printable size (src/lib/logo-spec.ts); the card shows the requirement, a
 * preview inside a box of that shape, and refuses an image that doesn't fit
 * (the server checks again). SVG logos are turned into PNG in the browser at
 * the recommended size — PDFs can only carry PNG / JPG images.
 */

'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, SectionCard, useConfirm, useToast } from '@/components/ui';
import { logoProblem, ratioLabel, type LogoSpec } from '@/lib/logo-spec';
import { CheckCircle2, ImageUp } from 'lucide-react';

type Size = { width: number; height: number };

async function imageSize(file: File): Promise<Size> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return { width: img.naturalWidth, height: img.naturalHeight };
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function svgToPng(file: File, targetWidth: number): Promise<File> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const w = img.naturalWidth || 600;
    const h = img.naturalHeight || 200;
    const scale = targetWidth / w;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('Could not convert the SVG');
    return new File([blob], file.name.replace(/\.svg$/i, '.png'), { type: 'image/png' });
  } finally {
    URL.revokeObjectURL(url);
  }
}

export default function CompanyLogoCard() {
  const toast = useToast();
  const { confirm } = useConfirm();
  const input = useRef<HTMLInputElement>(null);
  // Cache-buster for the logo URL — fixed on first render (server and browser
  // must agree), bumped after an upload / removal.
  const [stamp, setStamp] = useState(0);
  const [hasLogo, setHasLogo] = useState(true);
  const [busy, setBusy] = useState(false);
  const [spec, setSpec] = useState<LogoSpec | null>(null);
  const [current, setCurrent] = useState<Size | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const loadSpec = useCallback(async () => {
    const res = await fetch('/api/admin/company-logo/spec');
    if (!res.ok) return;
    const j = (await res.json()) as { spec: LogoSpec | null; current: Size | null };
    setSpec(j.spec);
    setCurrent(j.current);
    setHasLogo(!!j.current);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch-then-set on mount
    void loadSpec();
  }, [loadSpec]);

  const upload = async (picked: File) => {
    setProblem(null);
    setBusy(true);
    try {
      const isSvg = /svg/i.test(picked.type) || /\.svg$/i.test(picked.name);
      const file = isSvg ? await svgToPng(picked, spec?.recommended.width ?? 1600) : picked;
      if (spec) {
        const why = logoProblem(await imageSize(file), spec);
        if (why) {
          setProblem(why);
          return;
        }
      }
      const body = new FormData();
      body.set('file', file);
      const res = await fetch('/api/admin/company-logo', { method: 'POST', body });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) {
        setProblem(j.error ?? `Upload failed (${res.status})`);
        return;
      }
      setStamp(Date.now());
      await loadSpec();
      toast.success('Logo updated — every template with a logo field now prints it');
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Upload failed');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    const ok = await confirm({ title: 'Remove company logo', message: 'Templates will print their own design logo until a new one is uploaded.', confirmLabel: 'Remove', tone: 'danger' });
    if (!ok) return;
    const res = await fetch('/api/admin/company-logo', { method: 'DELETE' });
    if (!res.ok) return toast.error('Could not remove the logo');
    setStamp(Date.now());
    await loadSpec();
  };

  const fits = spec && current ? !logoProblem(current, spec) : null;
  // Preview frame in the template logo box's shape.
  const frameW = 280;
  const frameH = spec ? Math.round(frameW / spec.ratio) : 94;

  return (
    <SectionCard
      title="Company logo"
      description="Printed wherever a template has a logo field. Upload a new logo here and every document picks it up."
      actions={
        <div className="flex gap-2">
          {hasLogo && (
            <Button size="sm" variant="ghost" onClick={remove} disabled={busy}>
              Remove
            </Button>
          )}
          <Button size="sm" variant="secondary" onClick={() => input.current?.click()} disabled={busy}>
            <ImageUp className="mr-1 h-3.5 w-3.5" /> {busy ? 'Uploading…' : hasLogo ? 'Replace logo' : 'Upload logo'}
          </Button>
        </div>
      }
    >
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/svg+xml,.svg"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void upload(f);
        }}
      />
      <div className="flex flex-wrap items-start gap-6">
        <div
          className="flex items-center justify-center rounded-md border border-dashed border-[var(--border-main)] bg-white"
          style={{ width: frameW, height: frameH }}
          title={spec ? `Logo box of your templates (${ratioLabel(spec.ratio)})` : undefined}
        >
          {hasLogo ? (
            // eslint-disable-next-line @next/next/no-img-element -- streamed from the API, cache-busted on change
            <img src={`/api/admin/company-logo?t=${stamp}`} alt="Company logo" className="max-h-full max-w-full object-contain" onError={() => setHasLogo(false)} />
          ) : (
            <span className="px-3 text-center text-xs text-[var(--text-muted)]">No logo — templates print their own design logo.</span>
          )}
        </div>
        <div className="min-w-[260px] flex-1 space-y-1.5 text-xs text-[var(--text-secondary)]">
          {spec ? (
            <>
              <div className="font-semibold text-[var(--text-primary)]">Logo requirements</div>
              <div>
                Shape <span className="font-semibold text-[var(--text-primary)]">{ratioLabel(spec.ratio)}</span> (width : height) — the logo box of
                your templates, the dashed frame
              </div>
              <div>
                Best size <span className="font-semibold text-[var(--text-primary)]">{spec.recommended.width} × {spec.recommended.height} px</span>
                {' · '}minimum {spec.minimum.width} × {spec.minimum.height} px
              </div>
              <div>PNG (transparent background works best), JPG or SVG · up to 2 MB</div>
            </>
          ) : (
            <div>PNG, JPG or SVG, up to 2 MB.</div>
          )}
          {current && (
            <div className="flex items-center gap-1.5 pt-1">
              Current logo: {current.width} × {current.height} px
              {fits && <CheckCircle2 className="h-3.5 w-3.5 text-[var(--color-success)]" aria-label="Fits the logo box" />}
            </div>
          )}
          {problem && (
            <p role="alert" className="rounded-md border border-[var(--color-danger)]/40 bg-[var(--color-danger)]/5 px-2.5 py-1.5 text-[var(--color-danger)]">
              {problem}
            </p>
          )}
        </div>
      </div>
    </SectionCard>
  );
}
