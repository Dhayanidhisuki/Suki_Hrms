'use client';

/**
 * Company Branding view of Masters → Mail Templates — the look of every email
 * the system sends, set by each company: its own logo, colours, signature and
 * footer. Every mail trigger uses it. Nothing about a company is fixed in the
 * code; an empty field falls back to the Company Profile, and a footer line
 * with no value is simply left out.
 *
 * Left: the branding form. Right: a live preview of a real mail layout with
 * the values on screen (saved or not), and "Send test" to check it in an inbox.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { ImageUp, Mail, RotateCcw, Send } from 'lucide-react';
import { Alert, Button, Field, SectionCard, Spinner, useConfirm, useToast, type FieldDef } from '@/components/ui';

type Form = {
  showLogo: boolean;
  accentColor: string;
  headingColor: string;
  signatureName: string;
  replyTo: string;
  footerName: string;
  footerAddress: string;
  footerPhone: string;
  footerEmail: string;
  footerWebsite: string;
  footerCin: string;
  footerNote: string;
  showFooter: boolean;
};

type Fallbacks = { footerName: string; footerAddress: string; footerPhone: string; footerEmail: string; replyTo: string };

const EMPTY: Form = {
  showLogo: true, accentColor: '', headingColor: '', signatureName: '', replyTo: '',
  footerName: '', footerAddress: '', footerPhone: '', footerEmail: '', footerWebsite: '', footerCin: '', footerNote: '',
  showFooter: true,
};

const DEFAULT_ACCENT = '#1D91FF';
const DEFAULT_HEADING = '#0B1A55';

export default function MailBrandingPanel() {
  const toast = useToast();
  const { confirm } = useConfirm();
  const fileInput = useRef<HTMLInputElement>(null);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [form, setForm] = useState<Form>(EMPTY);
  const [saved, setSaved] = useState<Form>(EMPTY);
  const [fallbacks, setFallbacks] = useState<Fallbacks>({ footerName: '', footerAddress: '', footerPhone: '', footerEmail: '', replyTo: '' });
  const [companyName, setCompanyName] = useState('');
  const [logo, setLogo] = useState<{ mail: boolean; company: boolean }>({ mail: false, company: false });
  const [logoStamp, setLogoStamp] = useState(0);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [preview, setPreview] = useState<{ html: string; subject: string } | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [testTo, setTestTo] = useState('');
  const [sendingTest, setSendingTest] = useState(false);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const res = await fetch('/api/masters/mail-templates/branding');
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? `Could not load (${res.status})`);
      const d = j.data as Partial<Record<keyof Form, unknown>> | null;
      const next: Form = {
        ...EMPTY,
        ...(d
          ? Object.fromEntries(
              Object.entries(d)
                .filter(([k]) => k in EMPTY)
                .map(([k, v]) => [k, typeof EMPTY[k as keyof Form] === 'boolean' ? v !== false : (v ?? '')]),
            )
          : {}),
      } as Form;
      setForm(next);
      setSaved(next);
      setFallbacks(j.fallbacks);
      setCompanyName(j.companyName ?? '');
      setLogo(j.logo);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'Could not load the mail branding');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch-then-set on mount
    void load();
  }, [load]);

  // Live preview: re-render a sample mail with what's on screen, shortly after typing stops.
  useEffect(() => {
    if (loading) return;
    const t = setTimeout(async () => {
      try {
        const res = await fetch('/api/masters/mail-templates/branding/preview', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(form),
        });
        const j = await res.json();
        if (!res.ok) {
          setPreviewError(j.error ?? 'Preview failed');
          return;
        }
        setPreviewError(null);
        setPreview({ html: j.html, subject: j.subject });
      } catch {
        setPreviewError('Preview failed');
      }
    }, 350);
    return () => clearTimeout(t);
  }, [form, loading, logoStamp]);

  const dirty = JSON.stringify(form) !== JSON.stringify(saved);
  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((f) => ({ ...f, [key]: value }));

  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch('/api/masters/mail-templates/branding', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(j.error ?? 'Could not save');
        return;
      }
      setSaved(form);
      toast.success('Saved — every mail now goes out with this branding');
    } finally {
      setSaving(false);
    }
  };

  const uploadLogo = async (file: File) => {
    if (!/^image\/(png|jpeg)$/.test(file.type)) return toast.error('Logo must be a PNG or JPG image');
    if (file.size > 1024 * 1024) return toast.error('Logo is too large (max 1 MB)');
    setUploading(true);
    try {
      const body = new FormData();
      body.set('file', file);
      const res = await fetch('/api/masters/mail-templates/branding/logo', { method: 'POST', body });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) return toast.error(j.error ?? 'Upload failed');
      setLogo((l) => ({ ...l, mail: true }));
      set('showLogo', true);
      setSaved((s) => ({ ...s, showLogo: true }));
      setLogoStamp(Date.now());
      toast.success('Logo updated — it now appears on every mail');
    } finally {
      setUploading(false);
    }
  };

  const removeLogo = async () => {
    const ok = await confirm({
      title: 'Remove mail logo',
      message: logo.company
        ? 'Mails will show the company logo from Company Profile instead.'
        : 'Mails will show the company name instead of a logo.',
      confirmLabel: 'Remove',
      tone: 'danger',
    });
    if (!ok) return;
    const res = await fetch('/api/masters/mail-templates/branding/logo', { method: 'DELETE' });
    if (!res.ok) return toast.error('Could not remove the logo');
    setLogo((l) => ({ ...l, mail: false }));
    setLogoStamp(Date.now());
  };

  const sendTest = async () => {
    if (dirty) return toast.error('Save your changes first — the test uses the saved branding');
    setSendingTest(true);
    try {
      const res = await fetch('/api/masters/mail-templates/branding/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: testTo }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) return toast.error(j.error ?? 'Test mail failed');
      toast.success(`Test mail sent to ${testTo}`);
    } finally {
      setSendingTest(false);
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center py-24">
        <Spinner />
      </div>
    );
  }

  const textField = (name: keyof Form, label: string, opts: Partial<FieldDef> = {}) => (
    <Field
      def={{ name, label, type: 'text', ...opts }}
      value={form[name] as string}
      onChange={(v) => set(name, String(v) as Form[typeof name])}
    />
  );

  const hasAnyLogo = logo.mail || logo.company;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3" style={{ borderColor: 'var(--border-main)', background: 'var(--bg-card)' }}>
        <div className="min-w-0">
          <div className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Company branding</div>
          <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
            How every email from {companyName || 'your company'} looks — logo, colours, signature and footer. All mail triggers use it.
          </div>
        </div>
        <div className="flex items-center gap-2">
          {dirty && (
            <Button variant="ghost" size="sm" onClick={() => setForm(saved)} disabled={saving}>
              <RotateCcw className="mr-1 h-3.5 w-3.5" /> Undo changes
            </Button>
          )}
          <Button onClick={save} disabled={!dirty || saving}>
            {saving ? 'Saving…' : 'Save branding'}
          </Button>
        </div>
      </div>

      {loadError && <Alert tone="danger">{loadError}</Alert>}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        {/* ---------------- form ---------------- */}
        <div className="space-y-5">
          <SectionCard
            title="Logo"
            description="Shown at the top-left of every mail. PNG or JPG, up to 1 MB — a wide logo on a white or transparent background looks best."
            actions={
              <div className="flex gap-2">
                {logo.mail && (
                  <Button size="sm" variant="ghost" onClick={removeLogo} disabled={uploading}>
                    Remove
                  </Button>
                )}
                <Button size="sm" variant="secondary" onClick={() => fileInput.current?.click()} disabled={uploading}>
                  <ImageUp className="mr-1 h-3.5 w-3.5" /> {uploading ? 'Uploading…' : logo.mail ? 'Replace logo' : 'Upload logo'}
                </Button>
              </div>
            }
          >
            <input
              ref={fileInput}
              type="file"
              accept="image/png,image/jpeg"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void uploadLogo(f);
              }}
            />
            <div className="flex flex-wrap items-center gap-4">
              <div
                className="flex h-20 w-56 items-center justify-center rounded-lg border px-4"
                style={{ borderColor: 'var(--border-main)', background: 'var(--bg-surface)' }}
              >
                {hasAnyLogo ? (
                  // eslint-disable-next-line @next/next/no-img-element -- authenticated API image, not a static asset
                  <img src={`/api/masters/mail-templates/branding/logo?v=${logoStamp}`} alt="Mail logo" className="max-h-14 max-w-full object-contain" />
                ) : (
                  <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{companyName || 'Company name'}</span>
                )}
              </div>
              <div className="min-w-0 flex-1 space-y-2 text-sm" style={{ color: 'var(--text-muted)' }}>
                <p>
                  {logo.mail
                    ? 'Using the logo uploaded here.'
                    : logo.company
                      ? 'No mail logo uploaded — using the company logo from Company Profile.'
                      : 'No logo yet — mails show the company name instead.'}
                </p>
                <Field
                  def={{ name: 'showLogo', label: 'Show the logo in mails', type: 'checkbox' }}
                  value={form.showLogo}
                  onChange={(v) => set('showLogo', Boolean(v))}
                />
              </div>
            </div>
          </SectionCard>

          <SectionCard title="Colours & signature" description="The accent colours the header line, buttons and links use; the heading colour is used for the mail title and table labels.">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                def={{ name: 'accentColor', label: 'Accent colour', type: 'color', placeholder: DEFAULT_ACCENT, helpText: `Empty = ${DEFAULT_ACCENT}` }}
                value={form.accentColor}
                onChange={(v) => set('accentColor', String(v))}
              />
              <Field
                def={{ name: 'headingColor', label: 'Heading colour', type: 'color', placeholder: DEFAULT_HEADING, helpText: `Empty = ${DEFAULT_HEADING}` }}
                value={form.headingColor}
                onChange={(v) => set('headingColor', String(v))}
              />
              {textField('signatureName', 'Signature (under "Regards,")', { placeholder: 'HR Team', helpText: 'Empty = HR Team' })}
              {textField('replyTo', 'Reply-to email', { type: 'email', placeholder: fallbacks.replyTo || 'hr@yourcompany.com', helpText: fallbacks.replyTo ? `Empty = ${fallbacks.replyTo} (Company Profile)` : 'Where replies to a mail go' })}
            </div>
          </SectionCard>

          <SectionCard
            title="Footer"
            description="Printed at the bottom of every mail. Leave a field empty to use the Company Profile value shown in grey; a line with no value is left out."
            actions={
              <Field
                def={{ name: 'showFooter', label: 'Show footer', type: 'checkbox' }}
                value={form.showFooter}
                onChange={(v) => set('showFooter', Boolean(v))}
              />
            }
          >
            <fieldset disabled={!form.showFooter} className="grid gap-4 sm:grid-cols-2" style={{ opacity: form.showFooter ? 1 : 0.5 }}>
              {textField('footerName', 'Company name', { placeholder: fallbacks.footerName || 'Registered company name' })}
              {textField('footerCin', 'CIN', { placeholder: 'e.g. U72400TN2010PTC000000' })}
              <div className="sm:col-span-2">
                <Field
                  def={{ name: 'footerAddress', label: 'Address', type: 'textarea', placeholder: fallbacks.footerAddress || 'Registered address' }}
                  value={form.footerAddress}
                  onChange={(v) => set('footerAddress', String(v))}
                />
              </div>
              {textField('footerPhone', 'Phone', { placeholder: fallbacks.footerPhone || '+91 …' })}
              {textField('footerEmail', 'Email', { type: 'email', placeholder: fallbacks.footerEmail || 'info@yourcompany.com' })}
              {textField('footerWebsite', 'Website', { placeholder: 'www.yourcompany.com' })}
              {textField('footerNote', 'Note', { placeholder: 'e.g. This is an automated message — please do not reply.' })}
            </fieldset>
          </SectionCard>
        </div>

        {/* ---------------- preview ---------------- */}
        <div className="space-y-5 xl:sticky xl:top-4 xl:self-start">
          <SectionCard
            title="Preview"
            description={dirty ? 'Showing your unsaved changes — save to use them in real mails.' : 'A sample mail exactly as recipients will see it.'}
            flush
          >
            <div className="border-b px-4 py-3" style={{ borderColor: 'var(--border-main)' }}>
              <div className="flex items-center gap-2 text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                <Mail className="h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
                <span className="truncate">{preview?.subject ?? 'Loading preview…'}</span>
              </div>
            </div>
            {previewError ? (
              <div className="p-4"><Alert tone="warning">{previewError}</Alert></div>
            ) : preview ? (
              <iframe
                title="Mail preview"
                srcDoc={preview.html}
                sandbox=""
                className="block h-[640px] w-full rounded-b-xl"
                style={{ background: '#f4f6fa', border: 0 }}
              />
            ) : (
              <div className="flex h-[640px] items-center justify-center"><Spinner /></div>
            )}
          </SectionCard>

          <SectionCard title="Send a test" description="Sends the sample mail with the saved branding, so you can check it in Outlook or Gmail.">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
              <div className="min-w-0 flex-1">
                <Field
                  def={{ name: 'testTo', label: 'Send to', type: 'email', placeholder: 'you@yourcompany.com' }}
                  value={testTo}
                  onChange={(v) => setTestTo(String(v))}
                />
              </div>
              <Button onClick={sendTest} disabled={!testTo.trim() || sendingTest}>
                <Send className="mr-1 h-3.5 w-3.5" /> {sendingTest ? 'Sending…' : 'Send test'}
              </Button>
            </div>
          </SectionCard>
        </div>
      </div>
    </div>
  );
}
