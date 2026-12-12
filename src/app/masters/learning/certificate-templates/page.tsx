'use client';

/**
 * Masters → Learning → Certificates: the templates learning certificates print
 * with (a built-in design with your wording, or your own PDF), the setup
 * (signatory, signature, numbering, validity, logo and seal), and which
 * template each online course and classroom program uses.
 */

import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Checkbox, ConfirmDialog, DataTable, FormModal, PageHeader, PreviewButton, SectionCard, StatusBadge, Tabs, saveError } from '@/components/ui';
import type { Column, FieldDef } from '@/components/ui';
import { CERTIFICATE_PLACEHOLDERS } from '@/lib/learning/certificatePlaceholders';

interface Template {
  id: number; name: string; kind: 'DESIGN' | 'UPLOAD'; style: string | null; title: string | null;
  introText: string | null; completionText: string | null; noteText: string | null;
  isDefault: boolean; fileName: string | null;
}
interface Setting {
  signatoryName: string | null; signatoryTitle: string | null; showLogo: boolean; showSeal: boolean;
  numberFormat: string | null; defaultValidityMonths: number | null; hasSignature: boolean; skillLevelCertificate?: boolean;
}
interface Data {
  templates: Template[];
  setting: Setting | null;
  assignments: Array<{ targetType: 'COURSE' | 'PROGRAM'; targetId: number; templateId: number }>;
  courses: Array<{ id: number; title: string; issueCertificate: boolean }>;
  programs: Array<{ id: number; name: string; certificationRequired: boolean }>;
}
type TabKey = 'templates' | 'setup' | 'courses';

const DESIGN_FIELDS: FieldDef[] = [
  { name: 'name', label: 'Template Name', type: 'text', required: true, placeholder: 'e.g. Safety training certificate' },
  { name: 'style', label: 'Design', type: 'select', required: true, defaultValue: 'CLASSIC', options: [{ value: 'CLASSIC', label: 'Classic (double border)' }, { value: 'MODERN', label: 'Modern (colour band)' }] },
  { name: 'title', label: 'Heading', type: 'text', placeholder: 'Certificate of Completion' },
  { name: 'introText', label: 'Line Before the Name', type: 'text', placeholder: 'This is to certify that' },
  { name: 'completionText', label: 'Line Before the Course', type: 'text', placeholder: 'has successfully completed' },
  { name: 'noteText', label: 'Closing Note (optional)', type: 'textarea', info: `You may use ${CERTIFICATE_PLACEHOLDERS.map((p) => `{{${p.label}}}`).join(', ')}.` },
  { name: 'isDefault', label: 'Use as the default template', type: 'checkbox' },
];

const NUMBER_EXAMPLE = (format: string) => format.replaceAll('{YYYY}', String(new Date().getFullYear())).replace('{SEQ4}', '0001');

export default function CertificateTemplatesPage() {
  const [tab, setTab] = useState<TabKey>('templates');
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [editing, setEditing] = useState<Template | 'new' | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [upload, setUpload] = useState<{ name: string; file: File | null; isDefault: boolean }>({ name: '', file: null, isDefault: false });
  const [uploading, setUploading] = useState(false);
  const [deleting, setDeleting] = useState<Template | null>(null);
  const [setup, setSetup] = useState({ signatoryName: '', signatoryTitle: '', numberFormat: '', defaultValidityMonths: '', showLogo: true, showSeal: true, skillLevelCertificate: false });
  const [signature, setSignature] = useState<File | null>(null);
  const [removeSignature, setRemoveSignature] = useState(false);
  const [savingSetup, setSavingSetup] = useState(false);

  const reload = useCallback(() => setRefresh((n) => n + 1), []);

  useEffect(() => {
    let mounted = true;
    void (async () => {
      const res = await fetch('/api/certificate-templates');
      const body = await res.json().catch(() => ({}));
      if (!mounted) return;
      if (!res.ok) { setError(body.error ?? 'Could not load certificate setup'); return; }
      setData(body);
      const s = body.setting as Setting | null;
      setSetup({
        signatoryName: s?.signatoryName ?? '', signatoryTitle: s?.signatoryTitle ?? '', numberFormat: s?.numberFormat ?? '',
        defaultValidityMonths: s?.defaultValidityMonths ? String(s.defaultValidityMonths) : '', showLogo: s?.showLogo ?? true, showSeal: s?.showSeal ?? true, skillLevelCertificate: s?.skillLevelCertificate ?? false,
      });
    })();
    return () => { mounted = false; };
  }, [refresh]);

  const call = async (url: string, init: RequestInit, done: string) => {
    setError(null);
    setNotice(null);
    const res = await fetch(url, init);
    const body = await res.json().catch(() => ({}));
    if (!res.ok) { setError(body.error ?? 'Could not save'); return false; }
    setNotice(done);
    reload();
    return true;
  };

  const saveDesign = async (values: Record<string, string | number | boolean>) => {
    const isNew = editing === 'new';
    const res = await fetch(isNew ? '/api/certificate-templates' : `/api/certificate-templates/${(editing as Template).id}`, {
      method: isNew ? 'POST' : 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...values, isDefault: !!values.isDefault }),
    });
    if (!res.ok) throw saveError(await res.json().catch(() => null), 'Could not save the template');
    setNotice('Template saved.');
    reload();
  };

  const saveUpload = async () => {
    if (!upload.name.trim() || !upload.file) { setError('Give the template a name and choose a PDF'); return; }
    setUploading(true);
    setError(null);
    try {
      const form = new FormData();
      form.set('name', upload.name);
      form.set('file', upload.file);
      form.set('isDefault', String(upload.isDefault));
      const res = await fetch('/api/certificate-templates', { method: 'POST', body: form });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) { setError(body.error ?? 'Upload failed'); return; }
      const unknown: string[] = body.unknownPlaceholders ?? [];
      setNotice(unknown.length ? `Uploaded. These placeholders are not known and will print empty: ${unknown.join(', ')}.` : 'Uploaded.');
      setUploadOpen(false);
      setUpload({ name: '', file: null, isDefault: false });
      reload();
    } finally {
      setUploading(false);
    }
  };

  const saveSetup = async () => {
    setSavingSetup(true);
    const form = new FormData();
    for (const [k, v] of Object.entries(setup)) form.set(k, String(v));
    if (signature) form.set('signature', signature);
    if (removeSignature) form.set('removeSignature', 'true');
    if (await call('/api/certificate-templates/settings', { method: 'PUT', body: form }, 'Setup saved.')) {
      setSignature(null);
      setRemoveSignature(false);
    }
    setSavingSetup(false);
  };

  const assign = (targetType: 'COURSE' | 'PROGRAM', targetId: number, templateId: number) =>
    void call('/api/certificate-templates/assign', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetType, targetId, templateId: templateId || null }),
    }, 'Template choice saved.');

  const templates = data?.templates ?? [];
  const defaultName = templates.find((t) => t.isDefault)?.name ?? 'Built-in classic';

  const columns: Column<Template>[] = [
    { key: 'name', label: 'Template', render: (t) => <span className="font-medium">{t.name}</span> },
    { key: 'kind', label: 'Type', render: (t) => (t.kind === 'UPLOAD' ? `Your PDF (${t.fileName ?? 'uploaded'})` : t.style === 'MODERN' ? 'Built-in, modern' : 'Built-in, classic') },
    { key: 'isDefault', label: 'Default', render: (t) => (t.isDefault ? <StatusBadge tone="success" dot>Default</StatusBadge> : '—') },
    {
      key: 'actions', label: '',
      render: (t) => (
        <div className="flex flex-wrap justify-end gap-1.5">
          <PreviewButton source={`/api/certificate-templates/${t.id}/preview`} title={`Preview — ${t.name}`} fileName="certificate-preview.pdf" />
          {t.kind === 'DESIGN' && <Button size="xs" variant="secondary" onClick={() => setEditing(t)}>Edit</Button>}
          {!t.isDefault && (
            <Button size="xs" variant="secondary" onClick={() => void call(`/api/certificate-templates/${t.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ isDefault: true }) }, `${t.name} is now the default.`)}>
              Make default
            </Button>
          )}
          <Button size="xs" variant="danger" onClick={() => setDeleting(t)}>Delete</Button>
        </div>
      ),
    },
  ];

  const choice = (targetType: 'COURSE' | 'PROGRAM', id: number, label: string, issues: boolean) => {
    const value = data?.assignments.find((a) => a.targetType === targetType && a.targetId === id)?.templateId ?? 0;
    return (
      <li key={`${targetType}-${id}`} className="flex flex-wrap items-center gap-3 border-b px-4 py-2 last:border-b-0" style={{ borderColor: 'var(--border-main)' }}>
        <span className="min-w-0 flex-1 text-sm">
          {label}
          {!issues && <span className="ml-2 text-xs" style={{ color: 'var(--text-muted)' }}>(does not issue certificates)</span>}
        </span>
        <select className="form-control w-72 max-w-full" aria-label={`Certificate template for ${label}`} value={value} onChange={(e) => assign(targetType, id, Number(e.target.value))}>
          <option value={0}>Default ({defaultName})</option>
          {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </li>
    );
  };

  const field = (key: 'signatoryName' | 'signatoryTitle' | 'numberFormat' | 'defaultValidityMonths', label: string, hint: string, placeholder: string, type = 'text') => (
    <label className="block text-sm">
      <span className="mb-1 block font-medium">{label}</span>
      <input className="form-control" type={type} min={type === 'number' ? 1 : undefined} value={setup[key]} placeholder={placeholder} onChange={(e) => setSetup((s) => ({ ...s, [key]: e.target.value }))} />
      <span className="mt-1 block text-xs" style={{ color: 'var(--text-muted)' }}>{hint}</span>
    </label>
  );

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Masters · Learning"
        title="Certificate Templates"
        description="How learning certificates look and are numbered, for online courses, classroom training and skill levels. A design made active in Masters → Document Templates → Training Certificate prints every certificate except a course or program given its own template here."
        actions={tab === 'templates' ? (
          <>
            <PreviewButton source="/api/certificate-templates/0/preview" title="Built-in classic design" fileName="certificate-preview.pdf" />
            <Button variant="secondary" onClick={() => setUploadOpen((v) => !v)}>Upload your PDF</Button>
            <Button variant="primary" onClick={() => setEditing('new')}>+ New design</Button>
          </>
        ) : undefined}
      />
      <Tabs<TabKey> tabs={[{ key: 'templates', label: 'Templates' }, { key: 'setup', label: 'Setup' }, { key: 'courses', label: 'Courses and programs' }]} active={tab} onChange={setTab} />
      {notice && <Alert tone="success" onDismiss={() => setNotice(null)}>{notice}</Alert>}
      {error && <Alert tone="danger" onDismiss={() => setError(null)}>{error}</Alert>}

      {tab === 'templates' && (
        <>
          {uploadOpen && (
            <SectionCard title="Upload your certificate design" description="A PDF page, usually A4 landscape. Type {{Employee Name}} where the name goes; other placeholders are optional. Put each one on its own line so it stays centred.">
              <div className="grid gap-3 md:grid-cols-2">
                <label className="block text-sm">
                  <span className="mb-1 block font-medium">Template name</span>
                  <input className="form-control" value={upload.name} onChange={(e) => setUpload((u) => ({ ...u, name: e.target.value }))} placeholder="e.g. Company certificate 2026" />
                </label>
                <label className="block text-sm">
                  <span className="mb-1 block font-medium">PDF file (up to 5 MB)</span>
                  <input className="form-control" type="file" accept="application/pdf" onChange={(e) => setUpload((u) => ({ ...u, file: e.target.files?.[0] ?? null }))} />
                </label>
              </div>
              <p className="mt-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                Placeholders: {CERTIFICATE_PLACEHOLDERS.map((p) => `{{${p.label}}}`).join(' · ')}
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <Checkbox checked={upload.isDefault} onChange={(v) => setUpload((u) => ({ ...u, isDefault: v }))} label="Use as the default template" />
                <Button variant="primary" disabled={uploading} onClick={() => void saveUpload()}>{uploading ? 'Uploading…' : 'Upload'}</Button>
              </div>
            </SectionCard>
          )}
          <DataTable columns={columns} data={templates} loading={!data && !error} emptyMessage="No templates yet — certificates print with the built-in classic design." />
        </>
      )}

      {tab === 'setup' && (
        <SectionCard title="Certificate setup" description="Used by every template. Uploaded designs take the signatory through {{Signatory Name}} and {{Signatory Title}}.">
          <div className="grid gap-4 md:grid-cols-2">
            {field('signatoryName', 'Signatory name', 'Blank uses the one in Document Branding.', 'e.g. R. Kumar')}
            {field('signatoryTitle', 'Signatory designation', 'Printed under the name.', 'e.g. Head of HR')}
            {field('numberFormat', 'Certificate number format', `{SEQ4} is the running number, {YYYY} the year. Next looks like ${NUMBER_EXAMPLE(setup.numberFormat || 'CERT{SEQ4}')}.`, 'CERT{SEQ4}')}
            {field('defaultValidityMonths', 'Validity (months)', 'For courses and programs with no validity of their own. Blank = never expires.', 'e.g. 12', 'number')}
            <label className="block text-sm">
              <span className="mb-1 block font-medium">Signature image</span>
              <input className="form-control" type="file" accept="image/png,image/jpeg" onChange={(e) => { setSignature(e.target.files?.[0] ?? null); setRemoveSignature(false); }} />
              <span className="mt-1 block text-xs" style={{ color: 'var(--text-muted)' }}>
                PNG or JPG, up to 1 MB. {data?.setting?.hasSignature ? 'A signature is saved.' : 'None saved: the Document Branding signature is used.'}
              </span>
              {data?.setting?.hasSignature && <Checkbox checked={removeSignature} onChange={setRemoveSignature} label="Remove the saved signature" />}
            </label>
            <div className="space-y-2 text-sm">
              <span className="block font-medium">Print on built-in designs</span>
              <Checkbox checked={setup.showLogo} onChange={(v) => setSetup((s) => ({ ...s, showLogo: v }))} label="Company logo" />
              <Checkbox checked={setup.showSeal} onChange={(v) => setSetup((s) => ({ ...s, showSeal: v }))} label="Company seal" />
              <span className="block text-xs" style={{ color: 'var(--text-muted)' }}>Logo, seal and colour come from Document Branding.</span>
            </div>
            <div className="space-y-2 text-sm md:col-span-2">
              <span className="block font-medium">Skill levels</span>
              <Checkbox checked={setup.skillLevelCertificate} onChange={(v) => setSetup((s) => ({ ...s, skillLevelCertificate: v }))} label="Issue a certificate when an employee reaches a higher skill level" />
              <span className="block text-xs" style={{ color: 'var(--text-muted)' }}>
                One certificate per skill and level (e.g. Welding – L3), valid as long as the level (the skill&apos;s validity, else the validity above). Reaching the same level again does not issue another.
              </span>
            </div>
          </div>
          <div className="mt-4">
            <Button variant="primary" disabled={savingSetup || !data} onClick={() => void saveSetup()}>{savingSetup ? 'Saving…' : 'Save setup'}</Button>
          </div>
        </SectionCard>
      )}

      {tab === 'courses' && (
        <>
          <SectionCard title="Online courses" count={data?.courses.length} flush>
            {data?.courses.length ? <ul>{data.courses.map((c) => choice('COURSE', c.id, c.title, c.issueCertificate))}</ul>
              : <p className="px-4 py-4 text-sm" style={{ color: 'var(--text-muted)' }}>No courses yet.</p>}
          </SectionCard>
          <SectionCard title="Classroom programs" count={data?.programs.length} flush>
            {data?.programs.length ? <ul>{data.programs.map((p) => choice('PROGRAM', p.id, p.name, p.certificationRequired))}</ul>
              : <p className="px-4 py-4 text-sm" style={{ color: 'var(--text-muted)' }}>No programs yet.</p>}
          </SectionCard>
        </>
      )}

      <FormModal
        title={editing === 'new' ? 'New certificate design' : 'Edit certificate design'}
        fields={DESIGN_FIELDS}
        initialValues={editing && editing !== 'new'
          ? { name: editing.name, style: editing.style ?? 'CLASSIC', title: editing.title ?? '', introText: editing.introText ?? '', completionText: editing.completionText ?? '', noteText: editing.noteText ?? '', isDefault: editing.isDefault }
          : {}}
        isOpen={editing !== null}
        onClose={() => setEditing(null)}
        onSubmit={saveDesign}
        submitLabel="Save"
      />
      <ConfirmDialog
        title="Delete template"
        message={`Delete "${deleting?.name ?? ''}"? Courses and programs using it print with the default instead.`}
        isOpen={deleting !== null}
        onConfirm={() => { if (deleting) void call(`/api/certificate-templates/${deleting.id}`, { method: 'DELETE' }, 'Template deleted.'); }}
        onClose={() => setDeleting(null)}
      />
    </div>
  );
}
