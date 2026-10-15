/**
 * The company logo printed on document templates (Admin > Document
 * Templates). Every template with a logo field picks up a new upload
 * automatically. SVG logos are turned into PNG in the browser first — PDFs
 * can only carry PNG / JPG images.
 */

'use client';

import { useRef, useState } from 'react';
import { Button, SectionCard, useConfirm, useToast } from '@/components/ui';
import { ImageUp } from 'lucide-react';

async function svgToPng(file: File): Promise<File> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const w = img.naturalWidth || 600;
    const h = img.naturalHeight || 200;
    const scale = Math.min(4, 1600 / Math.max(w, h)); // sharp enough for print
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

  const upload = async (picked: File) => {
    setBusy(true);
    try {
      const file = /svg/i.test(picked.type) || /\.svg$/i.test(picked.name) ? await svgToPng(picked) : picked;
      const body = new FormData();
      body.set('file', file);
      const res = await fetch('/api/admin/company-logo', { method: 'POST', body });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? `Upload failed (${res.status})`);
      setHasLogo(true);
      setStamp(Date.now());
      toast.success('Logo updated — every template with a logo field now prints it');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Upload failed');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    const ok = await confirm({ title: 'Remove company logo', message: 'Templates will print without a logo until a new one is uploaded.', confirmLabel: 'Remove', tone: 'danger' });
    if (!ok) return;
    const res = await fetch('/api/admin/company-logo', { method: 'DELETE' });
    if (!res.ok) return toast.error('Could not remove the logo');
    setHasLogo(false);
    setStamp(Date.now());
  };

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
      <div className="flex h-20 items-center">
        {hasLogo ? (
          // eslint-disable-next-line @next/next/no-img-element -- streamed from the API, cache-busted on change
          <img
            src={`/api/admin/company-logo?t=${stamp}`}
            alt="Company logo"
            className="max-h-20 max-w-[260px] object-contain"
            onError={() => setHasLogo(false)}
          />
        ) : (
          <span className="text-xs text-[var(--text-muted)]">No logo uploaded — PNG, JPG or SVG, up to 2 MB.</span>
        )}
      </div>
    </SectionCard>
  );
}
