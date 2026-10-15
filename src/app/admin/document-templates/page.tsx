/**
 * Administration — Document Templates.
 *
 * Per-company PDF skeletons for generated documents (payslip, HR letters,
 * passes, ...). One row per doc type, always visible — a company can see at a
 * glance which documents run on its own uploaded layout vs the built-in
 * default. Uploads are versioned: a new upload is vN+1, never an overwrite,
 * so a re-issued document can reproduce the template it was generated on.
 * Preview streams the stored PDF into a modal. Fields lists what was read
 * from an upload ({{placeholders}}, marked sample text, the logo) and where
 * each value comes from; HR letters are filled from it.
 */

'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Button,
  DataTable,
  KPICard,
  KPIGrid,
  OverlayModal,
  PageHeader,
  StatusBadge,
  StatusPillTabs,
  useConfirm,
  useToast,
  type BadgeTone,
  type Column,
} from '@/components/ui';
import FilePicker from '@/components/ui/FilePicker';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import TemplateLayoutEditor from '@/components/admin/TemplateLayoutEditor';
import TemplateFieldsEditor from '@/components/admin/TemplateFieldsEditor';
import CompanyLogoCard from '@/components/admin/CompanyLogoCard';
import { LAYOUT_FIELDS } from '@/lib/document-template-layout';
import { Eye, Upload } from 'lucide-react';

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
  /** The upload's fields have been read / set (Fields screen) — the document is filled from them. */
  hasFields?: boolean;
}

interface TemplateItem {
  /** Unused — DataTable's row type requires an optional id; rows key on code. */
  id?: string | number;
  code: string;
  label: string;
  group: 'PAYROLL' | 'LETTERS' | 'PASSES_REPORTS';
  guide: string;
  active: TemplateVersion | null;
  versions: TemplateVersion[];
}

const GROUP_TABS = [
  { value: 'ALL', label: 'All' },
  { value: 'PAYROLL', label: 'Payroll' },
  { value: 'LETTERS', label: 'Letters' },
  { value: 'PASSES_REPORTS', label: 'Passes & Reports' },
];

// Template state, mirrors statusOf() below: an active uploaded version, only inactive uploads, or nothing uploaded.
const TEMPLATE_STATUSES = ['custom', 'uploaded_inactive', 'built_in'];
const TEMPLATE_LABELS = { custom: 'Custom', uploaded_inactive: 'Uploaded · inactive', built_in: 'Built-in' };
const TEMPLATE_TONES = { custom: 'success', uploaded_inactive: 'warning', built_in: 'neutral' } as const;
const getTemplateState = (row: TemplateItem) => (row.active ? 'custom' : row.versions.length ? 'uploaded_inactive' : 'built_in');

function shortDate(iso: string | null) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function kb(bytes: number) {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export default function DocumentTemplatesPage() {
  const { confirm } = useConfirm();
  const toast = useToast();
  const [items, setItems] = useState<TemplateItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [group, setGroup] = useState('ALL');
  const [uploadFor, setUploadFor] = useState<TemplateItem | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [description, setDescription] = useState('');
  const [uploading, setUploading] = useState(false);
  const [previewId, setPreviewId] = useState<number | null>(null);
  const [layoutFor, setLayoutFor] = useState<TemplateVersion | null>(null);
  const [fieldsFor, setFieldsFor] = useState<TemplateVersion | null>(null);

  // No setLoading(true) before the first await — a synchronous setState inside
  // an effect-traced call trips react-hooks/set-state-in-effect, and the
  // initial loading=true already covers the first paint.
  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/document-templates');
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `Load failed (${res.status})`);
      const data = (await res.json()) as { items: TemplateItem[] };
      setItems(data.items);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load templates');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    // Fetch-then-set is the point of this effect — same pattern as every other
    // list page; the rule can't tell the setStates are behind an await.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const inGroup = useMemo(
    () => items.filter((i) => group === 'ALL' || i.group === group),
    [items, group],
  );
  // Counts follow the selected group, so the status pills describe what that group holds.
  const tabs = useStatusTabs(inGroup, getTemplateState, { statuses: TEMPLATE_STATUSES, labels: TEMPLATE_LABELS, tones: TEMPLATE_TONES, includeUnknown: false });
  const rows = tabs.filtered;

  // Headline counts across every document type (all groups).
  const kpi = useMemo(() => {
    const by = (state: string) => items.filter((i) => getTemplateState(i) === state).length;
    const inGroup = (g: TemplateItem['group']) => items.filter((i) => i.group === g).length;
    return {
      total: items.length,
      custom: by('custom'),
      builtIn: by('built_in'),
      inactive: by('uploaded_inactive'),
      groups: `Payroll ${inGroup('PAYROLL')} · Letters ${inGroup('LETTERS')} · Passes & reports ${inGroup('PASSES_REPORTS')}`,
    };
  }, [items]);
  const showState = (state: string) => {
    setGroup('ALL');
    tabs.setValue(state);
  };

  const upload = async () => {
    if (!uploadFor || !file) return;
    setUploading(true);
    try {
      const body = new FormData();
      body.set('docType', uploadFor.code);
      body.set('file', file);
      if (description.trim()) body.set('description', description.trim());
      const res = await fetch('/api/admin/document-templates', { method: 'POST', body });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `Upload failed (${res.status})`);
      const created = (await res.json().catch(() => null)) as TemplateVersion | null;
      toast.success(`${uploadFor.label}: uploaded as version ${uploadFor.versions.length + 1}`);
      // A flat/image PDF has no fields to fill — go straight to placing the value boxes.
      if (created?.id && LAYOUT_FIELDS[uploadFor.code] && !created.hasFormFields) setLayoutFor({ ...created, hasLayout: false });
      // Letters are filled from their fields — show what was read from the upload.
      else if (created?.id) setFieldsFor({ ...created, hasLayout: false });
      setUploadFor(null);
      setFile(null);
      setDescription('');
      void load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const setActive = async (v: TemplateVersion, isActive: boolean) => {
    try {
      const res = await fetch(`/api/admin/document-templates/${v.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `Update failed (${res.status})`);
      void load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Update failed');
    }
  };

  const remove = async (v: TemplateVersion) => {
    const ok = await confirm({
      title: 'Delete template version',
      message: `Delete v${v.versionNo} (${v.fileName})? Documents already generated keep their copy — only the stored template is removed.`,
      confirmLabel: 'Delete',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      const res = await fetch(`/api/admin/document-templates/${v.id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `Delete failed (${res.status})`);
      toast.success(`Deleted v${v.versionNo}`);
      void load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const statusOf = (row: TemplateItem): { tone: BadgeTone; label: string } => {
    if (row.active) return { tone: 'success', label: `Custom v${row.active.versionNo}` };
    if (row.versions.length) return { tone: 'warning', label: 'Uploaded · inactive' };
    return { tone: 'neutral', label: 'Built-in' };
  };

  const columns: Column<TemplateItem>[] = [
    {
      key: 'label',
      label: 'Document',
      sortable: true,
      render: (row) => (
        <div>
          <div className="font-semibold text-[var(--text-primary)]">{row.label}</div>
          <div className="text-[10px] uppercase tracking-wide text-[var(--text-muted)]">{row.code}</div>
        </div>
      ),
    },
    {
      key: 'status',
      label: 'Status',
      render: (row) => {
        const s = statusOf(row);
        return <StatusBadge tone={s.tone}>{s.label}</StatusBadge>;
      },
    },
    {
      key: 'file',
      label: 'Active template',
      render: (row) =>
        row.active ? (
          <div>
            <div className="text-xs font-medium text-[var(--text-primary)]">{row.active.fileName}</div>
            <div className="text-[10px] text-[var(--text-muted)]">
              {kb(row.active.fileSizeBytes)} · from {shortDate(row.active.effectiveFrom)}
              {row.active.hasFormFields ? ' · fillable form' : ''}
            </div>
          </div>
        ) : (
          <span className="text-xs text-[var(--text-muted)]">Default layout</span>
        ),
    },
    {
      key: 'versions',
      label: 'Versions',
      className: 'text-center',
      render: (row) => <span className="text-xs font-semibold text-[var(--text-secondary)]">{row.versions.length || '—'}</span>,
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Administration"
        title="Document Templates"
        description="Upload your company's PDF layout for each generated document. Payslips, letters and passes are drawn on top of the uploaded skeleton; types with no upload keep the built-in layout."
      />

      <KPIGrid columns={4}>
        <KPICard label="Document types" value={String(kpi.total)} subtitle={kpi.groups} tone="info" />
        <KPICard
          label="Using your design"
          value={String(kpi.custom)}
          subtitle="An uploaded template is active"
          tone="success"
          action={{ label: 'Show', onClick: () => showState('custom') }}
        />
        <KPICard
          label="Built-in layout"
          value={String(kpi.builtIn)}
          subtitle="Nothing uploaded yet"
          tone="accent"
          action={{ label: 'Show', onClick: () => showState('built_in') }}
        />
        <KPICard
          label="Uploaded · inactive"
          value={String(kpi.inactive)}
          subtitle="Versions on file, none active"
          tone="warning"
          action={{ label: 'Show', onClick: () => showState('uploaded_inactive') }}
        />
      </KPIGrid>

      <CompanyLogoCard />

      <DataTable<TemplateItem>
        variant="card"
        columns={columns}
        data={rows}
        loading={loading}
        rowKey={(row) => row.code}
        clientPaging
        clientPageSize={25}
        searchPlaceholder="Search document types…"
        filtersLead
        filters={
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <StatusPillTabs items={GROUP_TABS} value={group} onChange={setGroup} idPrefix="doc-template-group" />
            <StatusPillTabs items={tabs.items} value={tabs.value} onChange={tabs.setValue} idPrefix="doc-template-status" />
          </div>
        }
        emptyMessage="No document types match these filters."
        renderRowActions={(row) => (
          <>
            {(row.active ?? row.versions[0]) && (
              <button
                type="button"
                title="Preview template"
                onClick={() => setPreviewId((row.active ?? row.versions[0])!.id)}
                className="rounded-lg p-1.5 text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--primary)]"
              >
                <Eye className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              title={row.versions.length ? 'Upload new version' : 'Upload template'}
              onClick={() => {
                setUploadFor(row);
                setFile(null);
                setDescription('');
              }}
              className="rounded-lg p-1.5 text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--primary)]"
            >
              <Upload className="h-4 w-4" />
            </button>
          </>
        )}
        renderExpandedRow={(row) =>
          row.versions.length ? (
            <div className="space-y-1 px-2 py-1">
              {row.versions.map((v) => (
                <div
                  key={v.id}
                  className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs"
                >
                  <span className="font-bold text-[var(--text-primary)]">v{v.versionNo}</span>
                  <span className="min-w-0 flex-1 truncate text-[var(--text-secondary)]">{v.fileName}</span>
                  <span className="text-[var(--text-muted)]">{kb(v.fileSizeBytes)}</span>
                  <span className="text-[var(--text-muted)]">
                    {shortDate(v.effectiveFrom)} → {v.effectiveTo ? shortDate(v.effectiveTo) : 'now'}
                  </span>
                  {v.isActive ? (
                    <StatusBadge tone="success">Active</StatusBadge>
                  ) : (
                    <StatusBadge tone="neutral">Inactive</StatusBadge>
                  )}
                  {LAYOUT_FIELDS[v.docType] && !v.hasFormFields && !v.hasFields && (
                    <StatusBadge tone={v.hasLayout ? 'success' : 'warning'}>{v.hasLayout ? 'Layout set' : 'No layout'}</StatusBadge>
                  )}
                  <div className="flex items-center gap-1">
                    {(row.group === 'LETTERS' || v.hasFields) && (
                      <Button size="xs" variant="ghost" onClick={() => setFieldsFor(v)}>
                        Fields
                      </Button>
                    )}
                    {LAYOUT_FIELDS[v.docType] && !v.hasFormFields && !v.hasFields && (
                      <Button size="xs" variant="ghost" onClick={() => setLayoutFor(v)}>
                        Set layout
                      </Button>
                    )}
                    <Button size="xs" variant="ghost" onClick={() => setPreviewId(v.id)}>
                      Preview
                    </Button>
                    {v.isActive ? (
                      <Button size="xs" variant="ghost" onClick={() => setActive(v, false)}>
                        Deactivate
                      </Button>
                    ) : (
                      <>
                        <Button size="xs" variant="ghost" onClick={() => setActive(v, true)}>
                          Activate
                        </Button>
                        <Button size="xs" variant="ghost" onClick={() => remove(v)}>
                          Delete
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : null
        }
      />

      {/* Upload modal — per doc type, always a NEW version */}
      <OverlayModal
        open={uploadFor != null}
        onClose={() => setUploadFor(null)}
        title={uploadFor ? `Upload template — ${uploadFor.label}` : ''}
        size="lg"
      >
        {uploadFor && (
          <div className="space-y-4">
            <p className="rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 py-2 text-xs leading-5 text-[var(--text-secondary)]">
              {uploadFor.guide}
            </p>
            <FilePicker
              accept=".pdf,application/pdf"
              fileName={file?.name ?? null}
              hint="PDF only, up to 5 MB — uploaded as a new version"
              onChange={setFile}
            />
            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">Description (optional)</label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                maxLength={500}
                placeholder="e.g. 2026 letterhead with new logo"
                className="h-9 w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-3 text-sm text-[var(--text-primary)] outline-none transition focus:border-[var(--primary)] focus:ring-1 focus:ring-[var(--primary)]"
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setUploadFor(null)}>
                Cancel
              </Button>
              <Button variant="primary" onClick={upload} disabled={!file || uploading}>
                {uploading ? 'Uploading…' : `Upload as v${uploadFor.versions.length + 1}`}
              </Button>
            </div>
          </div>
        )}
      </OverlayModal>

      <TemplateLayoutEditor
        key={layoutFor?.id ?? 'closed'}
        versionId={layoutFor?.id ?? null}
        fileName={layoutFor?.fileName ?? ''}
        isActive={layoutFor?.isActive ?? false}
        onClose={() => setLayoutFor(null)}
        onSaved={() => void load()}
      />

      <TemplateFieldsEditor
        key={fieldsFor?.id ?? 'closed-fields'}
        versionId={fieldsFor?.id ?? null}
        fileName={fieldsFor?.fileName ?? ''}
        onClose={() => setFieldsFor(null)}
      />

      {/* PDF preview modal */}
      <OverlayModal open={previewId != null} onClose={() => setPreviewId(null)} title="Template preview" size="5xl">
        {previewId != null && (
          <iframe
            src={`/api/admin/document-templates/${previewId}/file`}
            title="Template PDF preview"
            className="h-[70vh] w-full rounded-lg border border-[var(--border-main)] bg-white"
          />
        )}
      </OverlayModal>
    </div>
  );
}
