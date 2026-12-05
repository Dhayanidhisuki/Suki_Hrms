/**
 * Document Branding — the letterhead every generated document prints: logo,
 * company block, accent colour, signatory with signature and seal, footer,
 * reference-number prefix and optional letterhead artwork. Empty fields fall
 * back to Mail Branding, then the Company record (shown as hints). The right
 * side is a sample letter on the branding being edited.
 */

'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ImageUp, Trash2 } from 'lucide-react';
import { Alert, Button, SectionCard, Spinner, useConfirm, useToast } from '@/components/ui';
import { inputCls, inputStyle, labelCls, labelStyle, postForPdf, Toggle } from './shared';

type Form = {
  showLogo: boolean; showFooter: boolean; accentColor: string; headerName: string; headerAddress: string; headerPhone: string;
  headerEmail: string; website: string; cin: string; signatoryName: string; signatoryTitle: string; footerNote: string;
  refPrefix: string; letterheadTopPt: string; letterheadBottomPt: string;
};
type Fallbacks = Record<'headerName' | 'headerAddress' | 'headerPhone' | 'headerEmail' | 'website' | 'cin' | 'accentColor' | 'signatoryTitle' | 'footerNote', string>;
type Assets = { logo: 'document' | 'mail' | 'company' | null; signature: boolean; seal: boolean; letterhead: boolean };

const EMPTY: Form = {
  showLogo: true, showFooter: true, accentColor: '', headerName: '', headerAddress: '', headerPhone: '', headerEmail: '', website: '', cin: '',
  signatoryName: '', signatoryTitle: '', footerNote: '', refPrefix: '', letterheadTopPt: '', letterheadBottomPt: '',
};

const toForm = (d: Record<string, unknown> | null): Form =>
  d
    ? (Object.fromEntries(Object.keys(EMPTY).map((k) => {
        const v = d[k];
        if (k === 'showLogo' || k === 'showFooter') return [k, v !== false];
        return [k, v == null ? '' : String(v)];
      })) as Form)
    : EMPTY;

function Text({ label, value, onChange, placeholder, hint, max, multiline }: {
  label: string; value: string; onChange: (v: string) => void; placeholder?: string; hint?: string; max?: number; multiline?: boolean;
}) {
  return (
    <label className="block">
      <span className={labelCls} style={labelStyle}>{label}</span>
      {multiline ? (
        <textarea value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} maxLength={max} rows={2} className={inputCls} style={inputStyle} />
      ) : (
        <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} maxLength={max} className={inputCls} style={inputStyle} />
      )}
      {hint && <span className="mt-0.5 block text-[11px]" style={{ color: 'var(--text-muted)' }}>{hint}</span>}
    </label>
  );
}

function AssetRow({ asset, label, help, has, accept, onChanged }: {
  asset: 'logo' | 'signature' | 'seal' | 'letterhead'; label: string; help: string; has: boolean | string; accept: string; onChanged: () => void;
}) {
  const toast = useToast();
  const { confirm } = useConfirm();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [stamp, setStamp] = useState(0);
  const upload = async (file: File) => {
    setBusy(true);
    try {
      const body = new FormData();
      body.set('file', file);
      const res = await fetch(`/api/masters/document-templates/branding/${asset}`, { method: 'POST', body });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) return toast.error(j.error ?? 'Upload failed');
      toast.success(`${label} saved — every document uses it`);
      setStamp(Date.now());
      onChanged();
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!(await confirm({ title: `Remove the ${label.toLowerCase()}?`, message: 'Documents issued from now on print without it.', confirmLabel: 'Remove', tone: 'danger' }))) return;
    const res = await fetch(`/api/masters/document-templates/branding/${asset}`, { method: 'DELETE' });
    if (!res.ok) return toast.error('Could not remove it');
    setStamp(Date.now());
    onChanged();
  };
  const isOwn = has === true || has === 'document';
  const isImage = asset !== 'letterhead';
  return (
    <div className="flex items-center gap-3 rounded-lg border p-2.5" style={{ borderColor: 'var(--border-main)' }}>
      <div className="flex h-12 w-20 shrink-0 items-center justify-center overflow-hidden rounded border" style={{ borderColor: 'var(--border-main)', background: '#fff' }}>
        {has && isImage ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={`/api/masters/document-templates/branding/${asset}?v=${stamp}`} alt={label} className="max-h-11 max-w-[76px] object-contain"
            // The stored file is missing on this server: say so instead of a broken image.
            onError={(e) => { e.currentTarget.replaceWith(Object.assign(document.createElement('span'), { textContent: 'File missing', className: 'text-[10px]' })); }}
          />
        ) : (
          <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>{has ? 'Uploaded' : 'None'}</span>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{label}</div>
        <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
          {asset === 'logo' && has === 'mail' ? 'Using the mail logo. ' : asset === 'logo' && has === 'company' ? 'Using the company logo. ' : ''}{help}
        </div>
      </div>
      <input ref={input} type="file" accept={accept} className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void upload(f); }} />
      <Button size="xs" variant="secondary" disabled={busy} onClick={() => input.current?.click()}>
        <ImageUp className="mr-1 h-3.5 w-3.5" />{isOwn ? 'Replace' : 'Upload'}
      </Button>
      {isOwn && (
        <button type="button" title="Remove" onClick={() => void remove()} className="rounded p-1" style={{ color: 'var(--color-danger)' }}>
          <Trash2 className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

export default function DocumentBrandingPanel() {
  const toast = useToast();
  const [form, setForm] = useState<Form>(EMPTY);
  const [saved, setSaved] = useState<Form>(EMPTY);
  const [fallbacks, setFallbacks] = useState<Fallbacks | null>(null);
  const [assets, setAssets] = useState<Assets | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [assetStamp, setAssetStamp] = useState(0);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/masters/document-templates/branding');
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? 'Could not load branding');
      const f = toForm(j.data);
      setForm(f);
      setSaved(f);
      setFallbacks(j.fallbacks);
      setAssets(j.assets);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load branding');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  // Sample letter on the branding being edited (debounced).
  useEffect(() => {
    if (loading) return;
    let url: string | null = null;
    const t = setTimeout(async () => {
      const r = await postForPdf('/api/masters/document-templates/branding/preview', form);
      if ('error' in r) { setPreviewError(r.error); return; }
      url = r.url;
      setPreviewError(null);
      setPreview((old) => { if (old) URL.revokeObjectURL(old); return r.url; });
    }, 500);
    return () => { clearTimeout(t); void url; };
  }, [form, loading, assetStamp]);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));
  const dirty = JSON.stringify(form) !== JSON.stringify(saved);

  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch('/api/masters/document-templates/branding', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) return toast.error(j.error ?? 'Could not save');
      toast.success('Branding saved — every document issued from now on uses it');
      setSaved(form);
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="flex h-60 items-center justify-center"><Spinner /></div>;
  if (error) return <Alert tone="danger">{error}</Alert>;
  const fb = fallbacks;
  const assetsChanged = () => { setAssetStamp(Date.now()); void load(); };

  return (
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_420px]">
      <div className="space-y-4">
        <SectionCard title="Logo and letterhead">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-sm" style={{ color: 'var(--text-primary)' }}>{assets?.letterhead ? 'Print the logo and company block on the design' : 'Print the logo'}</span>
              <Toggle on={form.showLogo} onChange={(v) => set('showLogo', v)} />
            </div>
            <AssetRow asset="logo" label="Logo" help="PNG or JPG, up to 2 MB. Printed top-left of every document, with the company block on the right." has={assets?.logo ?? false} accept="image/png,image/jpeg" onChanged={assetsChanged} />
            <AssetRow asset="letterhead" label="Letterhead design (optional)" help="Your printed letterhead as a PDF, PNG or JPG — drawn behind every page. If the design already shows your name and logo, turn off the switch above." has={assets?.letterhead ?? false} accept="application/pdf,image/png,image/jpeg" onChanged={assetsChanged} />
            {assets?.letterhead && (
              <div className="grid grid-cols-2 gap-3">
                <Text label="Keep clear at the top (points)" value={form.letterheadTopPt} onChange={(v) => set('letterheadTopPt', v.replace(/\D/g, ''))} placeholder="140" hint="Height of the design's header band" />
                <Text label="Keep clear at the bottom (points)" value={form.letterheadBottomPt} onChange={(v) => set('letterheadBottomPt', v.replace(/\D/g, ''))} placeholder="90" hint="Height of the design's footer band" />
              </div>
            )}
          </div>
        </SectionCard>

        <SectionCard title="Company block">
          <div className="grid gap-3 md:grid-cols-2">
            <Text label="Company name" value={form.headerName} onChange={(v) => set('headerName', v)} placeholder={fb?.headerName} max={150} />
            <Text label="Accent colour" value={form.accentColor} onChange={(v) => set('accentColor', v)} placeholder={fb?.accentColor} max={9} hint="The header rule, title and headings — like #1F3673" />
            <div className="md:col-span-2">
              <Text label="Address" value={form.headerAddress} onChange={(v) => set('headerAddress', v)} placeholder={fb?.headerAddress} max={500} multiline />
            </div>
            <Text label="Phone" value={form.headerPhone} onChange={(v) => set('headerPhone', v)} placeholder={fb?.headerPhone} max={30} />
            <Text label="Email" value={form.headerEmail} onChange={(v) => set('headerEmail', v)} placeholder={fb?.headerEmail} max={120} />
            <Text label="Website" value={form.website} onChange={(v) => set('website', v)} placeholder={fb?.website || 'www.yourcompany.com'} max={120} />
            <Text label="CIN" value={form.cin} onChange={(v) => set('cin', v)} placeholder={fb?.cin || 'U72200TN2010PTC000000'} max={40} />
          </div>
          <p className="mt-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>Empty fields use Mail Branding, then the company record — the grey text shows what will print.</p>
        </SectionCard>

        <SectionCard title="Signatory">
          <div className="grid gap-3 md:grid-cols-2">
            <Text label="Signatory name" value={form.signatoryName} onChange={(v) => set('signatoryName', v)} placeholder="R. Priya" max={100} />
            <Text label="Signatory title" value={form.signatoryTitle} onChange={(v) => set('signatoryTitle', v)} placeholder={fb?.signatoryTitle} max={100} />
          </div>
          <div className="mt-3 space-y-2.5">
            <AssetRow asset="signature" label="Signature" help="PNG with a transparent background works best, up to 1 MB." has={assets?.signature ?? false} accept="image/png,image/jpeg" onChanged={assetsChanged} />
            <AssetRow asset="seal" label="Company seal" help="Printed beside the signature, up to 1 MB." has={assets?.seal ?? false} accept="image/png,image/jpeg" onChanged={assetsChanged} />
          </div>
        </SectionCard>

        <SectionCard title="Footer and reference numbers">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-sm" style={{ color: 'var(--text-primary)' }}>Print the footer</span>
              <Toggle on={form.showFooter} onChange={(v) => set('showFooter', v)} />
            </div>
            <Text label="Footer note" value={form.footerNote} onChange={(v) => set('footerNote', v)} placeholder={fb?.footerNote} max={300} />
            <Text
              label="Reference number prefix" value={form.refPrefix} onChange={(v) => set('refPrefix', v)} placeholder="SUKI/HR" max={30}
              hint="Replaces the first part of letter numbers: KAPLHR/Appt/2026/0001 becomes SUKI/HR/Appt/2026/0001. Empty keeps today’s numbers."
            />
          </div>
        </SectionCard>

        <div className="sticky bottom-0 flex items-center justify-end gap-2 rounded-xl border px-4 py-3" style={{ borderColor: 'var(--border-main)', background: 'var(--bg-card)' }}>
          {dirty && <span className="mr-auto text-xs" style={{ color: 'var(--color-warning)' }}>Unsaved changes</span>}
          <Button variant="ghost" disabled={!dirty || saving} onClick={() => setForm(saved)}>Undo changes</Button>
          <Button variant="primary" disabled={!dirty || saving} onClick={() => void save()}>{saving ? 'Saving…' : 'Save branding'}</Button>
        </div>
      </div>

      <div className="rounded-xl border p-3 xl:sticky xl:top-4" style={{ borderColor: 'var(--border-main)', background: 'var(--bg-card)' }}>
        <div className="mb-2 text-xs font-medium" style={{ color: 'var(--text-muted)' }}>Sample letter with this branding</div>
        {previewError && <Alert tone="warning">{previewError}</Alert>}
        {preview ? (
          <iframe src={`${preview}#toolbar=0&navpanes=0&view=FitH`} title="Branding preview" className="h-[640px] w-full rounded border bg-white" style={{ borderColor: 'var(--border-main)' }} />
        ) : (
          <div className="flex h-[640px] items-center justify-center"><Spinner /></div>
        )}
      </div>
    </div>
  );
}
