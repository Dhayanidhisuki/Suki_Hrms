/**
 * "Your own designed PDF" for one document type — the company's uploaded PDF
 * layouts (DocumentTemplateFile), moved here from the old Admin → Document
 * Templates page. Payslips, passes and other forms are drawn on top of the
 * uploaded design; letters can use one until an editable template is
 * published. Uploads are versioned: a new upload is vN+1, never an overwrite.
 * Fields lists what was read from an upload ({{placeholders}}, sample text,
 * the logo); Set layout places value boxes on a flat PDF.
 */

'use client';

import { useCallback, useEffect, useState } from 'react';
import { Eye, Upload } from 'lucide-react';
import { Alert, Button, OverlayModal, Spinner, StatusBadge, useConfirm, useToast, RowIconButton } from '@/components/ui';
import FilePicker from '@/components/ui/FilePicker';
import TemplateLayoutEditor from '@/components/admin/TemplateLayoutEditor';
import TemplateFieldsEditor from '@/components/admin/TemplateFieldsEditor';
import { LAYOUT_FIELDS } from '@/lib/document-template-layout';
import { fmtDate } from './shared';

interface TemplateVersion {
  id: number;
  docType: string;
  versionNo: number;
  fileName: string;
  fileSizeBytes: number;
  hasFormFields: boolean;
  effectiveFrom: string;
  effectiveTo: string | null;
  isActive: boolean;
  description: string | null;
  createdAt: string;
  hasLayout: boolean;
  hasFields?: boolean;
}

interface TemplateItem {
  code: string;
  label: string;
  group: 'PAYROLL' | 'LETTERS' | 'PASSES_REPORTS';
  guide: string;
  active: TemplateVersion | null;
  versions: TemplateVersion[];
}

const kb = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

export default function UploadedPdfPanel({ docType, isLetter, templatePublished, onChanged }: {
  docType: string;
  isLetter: boolean;
  /** A published editable template prints this letter instead of the upload. */
  templatePublished: boolean;
  onChanged?: () => void;
}) {
  const { confirm } = useConfirm();
  const toast = useToast();
  const [item, setItem] = useState<TemplateItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [description, setDescription] = useState('');
  const [uploading, setUploading] = useState(false);
  const [previewId, setPreviewId] = useState<number | null>(null);
  const [layoutFor, setLayoutFor] = useState<TemplateVersion | null>(null);
  const [fieldsFor, setFieldsFor] = useState<TemplateVersion | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/document-templates');
      if (res.status === 403) throw new Error('You need the Organisation masters permission to manage uploaded PDFs.');
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `Load failed (${res.status})`);
      const data = (await res.json()) as { items: TemplateItem[] };
      setItem(data.items.find((i) => i.code === docType) ?? null);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load uploads');
    } finally {
      setLoading(false);
    }
  }, [docType]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const refresh = () => {
    void load();
    onChanged?.();
  };

  const upload = async () => {
    if (!item || !file) return;
    setUploading(true);
    try {
      const body = new FormData();
      body.set('docType', item.code);
      body.set('file', file);
      if (description.trim()) body.set('description', description.trim());
      const res = await fetch('/api/admin/document-templates', { method: 'POST', body });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `Upload failed (${res.status})`);
      const created = (await res.json().catch(() => null)) as TemplateVersion | null;
      toast.success(`${item.label}: uploaded as version ${item.versions.length + 1}`);
      if (created?.id && LAYOUT_FIELDS[item.code] && !created.hasFormFields) setLayoutFor({ ...created, hasLayout: false });
      else if (created?.id) setFieldsFor({ ...created, hasLayout: false });
      setUploadOpen(false);
      setFile(null);
      setDescription('');
      refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const setActive = async (v: TemplateVersion, isActive: boolean) => {
    const res = await fetch(`/api/admin/document-templates/${v.id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ isActive }),
    });
    if (!res.ok) return toast.error((await res.json().catch(() => ({}))).error || 'Update failed');
    refresh();
  };

  const remove = async (v: TemplateVersion) => {
    const ok = await confirm({
      title: 'Delete this uploaded version?',
      message: `Delete v${v.versionNo} (${v.fileName})? Documents already issued keep their copy — only the stored PDF is removed.`,
      confirmLabel: 'Delete', tone: 'danger',
    });
    if (!ok) return;
    const res = await fetch(`/api/admin/document-templates/${v.id}`, { method: 'DELETE' });
    if (!res.ok) return toast.error((await res.json().catch(() => ({}))).error || 'Delete failed');
    toast.success(`Deleted v${v.versionNo}`);
    refresh();
  };

  if (loading) return <div className="flex h-40 items-center justify-center"><Spinner /></div>;
  if (error) return <Alert tone="warning">{error}</Alert>;
  if (!item) return <Alert tone="info">This document can’t use an uploaded PDF.</Alert>;

  return (
    <div className="space-y-3">
      {isLetter && (
        <Alert tone={templatePublished ? 'warning' : 'info'}>
          {templatePublished
            ? 'Your editable template is published, so it prints this letter — an uploaded PDF here is not used. Stop using the template to go back to the upload.'
            : 'An uploaded PDF prints this letter until you publish an editable template. Prefer the editor: wording, designation variants and branding are then managed on this page.'}
        </Alert>
      )}
      <p className="rounded-lg border px-3 py-2 text-xs leading-5" style={{ borderColor: 'var(--border-main)', background: 'var(--bg-subtle)', color: 'var(--text-secondary, var(--text-primary))' }}>
        {item.guide}
      </p>
      <div className="flex items-center justify-between">
        <div className="text-sm" style={{ color: 'var(--text-primary)' }}>
          {item.active ? <>Active: <span className="font-medium">{item.active.fileName}</span> (v{item.active.versionNo})</> : 'No uploaded PDF is active — the system layout prints.'}
        </div>
        <Button size="sm" variant="secondary" onClick={() => { setUploadOpen(true); setFile(null); setDescription(''); }}>
          <Upload className="mr-1 h-3.5 w-3.5" /> {item.versions.length ? 'Upload new version' : 'Upload PDF'}
        </Button>
      </div>

      {item.versions.length === 0 ? (
        <div className="rounded-lg border px-3 py-6 text-center text-sm" style={{ borderColor: 'var(--border-main)', color: 'var(--text-muted)' }}>Nothing uploaded.</div>
      ) : (
        <div className="space-y-1">
          {item.versions.map((v) => (
            <div key={v.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border px-3 py-2 text-xs" style={{ borderColor: 'var(--border-main)', background: 'var(--bg-subtle)' }}>
              <span className="font-bold" style={{ color: 'var(--text-primary)' }}>v{v.versionNo}</span>
              <span className="min-w-0 flex-1 truncate" style={{ color: 'var(--text-secondary, var(--text-primary))' }}>{v.fileName}</span>
              <span style={{ color: 'var(--text-muted)' }}>{kb(v.fileSizeBytes)}</span>
              <span style={{ color: 'var(--text-muted)' }}>{fmtDate(v.effectiveFrom)} → {v.effectiveTo ? fmtDate(v.effectiveTo) : 'now'}</span>
              {v.isActive ? <StatusBadge tone="success">Active</StatusBadge> : <StatusBadge tone="neutral">Inactive</StatusBadge>}
              {LAYOUT_FIELDS[v.docType] && !v.hasFormFields && !v.hasFields && (
                <StatusBadge tone={v.hasLayout ? 'success' : 'warning'}>{v.hasLayout ? 'Layout set' : 'No layout'}</StatusBadge>
              )}
              <div className="flex items-center gap-1">
                {(item.group === 'LETTERS' || v.hasFields) && <Button size="xs" variant="ghost" onClick={() => setFieldsFor(v)}>Fields</Button>}
                {LAYOUT_FIELDS[v.docType] && !v.hasFormFields && !v.hasFields && <Button size="xs" variant="ghost" onClick={() => setLayoutFor(v)}>Set layout</Button>}
                <Button size="xs" variant="ghost" onClick={() => setPreviewId(v.id)}><Eye className="mr-1 h-3 w-3" />Preview</Button>
                {v.isActive ? (
                  <Button size="xs" variant="ghost" onClick={() => void setActive(v, false)}>Deactivate</Button>
                ) : (
                  <>
                    <Button size="xs" variant="ghost" onClick={() => void setActive(v, true)}>Activate</Button>
                    <RowIconButton kind="delete" label="Delete version" onClick={() => void remove(v)} />
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <OverlayModal open={uploadOpen} onClose={() => setUploadOpen(false)} title={`Upload your designed PDF — ${item.label}`} size="lg">
        <div className="space-y-4">
          <FilePicker accept=".pdf,application/pdf" fileName={file?.name ?? null} hint="PDF only, up to 5 MB — uploaded as a new version" onChange={setFile} />
          <div>
            <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-secondary, var(--text-primary))' }}>Description (optional)</label>
            <input
              type="text" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500}
              placeholder="2026 design with new logo"
              className="h-9 w-full rounded-lg border px-3 text-sm outline-none transition focus:ring-1"
              style={{ borderColor: 'var(--border-main)', background: 'var(--bg-card)', color: 'var(--text-primary)' }}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setUploadOpen(false)}>Cancel</Button>
            <Button variant="primary" onClick={() => void upload()} disabled={!file || uploading}>
              {uploading ? 'Uploading…' : `Upload as v${item.versions.length + 1}`}
            </Button>
          </div>
        </div>
      </OverlayModal>

      <TemplateLayoutEditor
        key={layoutFor?.id ?? 'closed'}
        versionId={layoutFor?.id ?? null}
        fileName={layoutFor?.fileName ?? ''}
        isActive={layoutFor?.isActive ?? false}
        onClose={() => setLayoutFor(null)}
        onSaved={refresh}
      />
      <TemplateFieldsEditor
        key={fieldsFor?.id ?? 'closed-fields'}
        versionId={fieldsFor?.id ?? null}
        fileName={fieldsFor?.fileName ?? ''}
        onClose={() => setFieldsFor(null)}
      />
      <OverlayModal open={previewId != null} onClose={() => setPreviewId(null)} title="Uploaded PDF" size="5xl">
        {previewId != null && (
          <iframe src={`/api/admin/document-templates/${previewId}/file`} title="Uploaded PDF preview" className="h-[70vh] w-full rounded-lg border bg-white" style={{ borderColor: 'var(--border-main)' }} />
        )}
      </OverlayModal>
    </div>
  );
}
