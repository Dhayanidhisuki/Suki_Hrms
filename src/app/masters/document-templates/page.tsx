'use client';

/**
 * Masters → Communication → Document Templates.
 *
 * Every generated document in one place, laid out like Mail Templates:
 *   - left:   every document type, grouped (Recruitment, Employment, Exit and
 *             certificates, Payroll, Passes), with what prints it today;
 *   - right:  the selected document —
 *       letters: Content (sections, placeholders, locked blocks, per-designation
 *                wording) beside a live PDF preview, Variants (who gets which
 *                wording, check for a person), Used in mails, History, and
 *                Own designed PDF (an uploaded layout, until a template is published);
 *       forms:   Settings, Own designed PDF (the layout the values are printed
 *                into), Used in mails (payslip), History.
 * "Branding" switches to the letterhead every document prints.
 *
 * Editing saves a draft; nothing prints differently until it is published.
 * Replaces Admin → Document Templates (that address now opens this page).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, FileText, History, Palette, RotateCcw, Search, Upload } from 'lucide-react';
import { Alert, Button, PageHeader, Spinner, StatusBadge, Tabs, useConfirm, useToast, type BadgeTone } from '@/components/ui';
import DocumentBrandingPanel from '@/components/masters/doc-templates/DocumentBrandingPanel';
import DocContentEditor, { type Lookups } from '@/components/masters/doc-templates/DocContentEditor';
import DocVariantsTab, { PersonSearch, type Person } from '@/components/masters/doc-templates/DocVariantsTab';
import MailUsageTab from '@/components/masters/doc-templates/MailUsageTab';
import UploadDocumentDialog from '@/components/masters/doc-templates/UploadDocumentDialog';
import UploadedPdfPanel from '@/components/masters/doc-templates/UploadedPdfPanel';
import FormSettingsPanel from '@/components/masters/doc-templates/FormSettingsPanel';
import { Kpi, decodeHeaderList, fmtDate, inputCls, inputStyle, postForPdf } from '@/components/masters/doc-templates/shared';
import type { DocContent, LetterContent, MatchContext } from '@/lib/doc-templates/content';

/* ------------------------------------------------------------------ types */

type Summary = {
  docType: string; label: string; group: string; kind: 'LETTER' | 'FORM'; source: 'TEMPLATE' | 'UPLOAD' | 'BUILT_IN';
  publishedVersion: number | null; publishedAt: string | null; hasDraft: boolean; variantCount: number; uploadFileName: string | null; mailTriggers: string[];
};
type Detail = {
  docType: string; label: string; kind: 'LETTER' | 'FORM'; content: DocContent; editing: 'DRAFT' | 'PUBLISHED' | 'DEFAULT';
  draft: { versionNo: number; updatedAt: string; sourceFileName: string | null } | null;
  published: { versionNo: number; publishedAt: string | null } | null;
  history: { versionNo: number; status: string; publishedAt: string | null; effectiveTo: string | null; sourceFileName: string | null }[];
  upload: { id: number; fileName: string; versionNo: number } | null;
  uploadSupported: boolean;
  lookups: Lookups;
};
type TabKey = 'content' | 'variants' | 'mail' | 'history' | 'pdf';

const SOURCE_TAG: Record<Summary['source'], { tone: BadgeTone; label: string }> = {
  TEMPLATE: { tone: 'success', label: 'Your template' },
  UPLOAD: { tone: 'info', label: 'Uploaded PDF' },
  BUILT_IN: { tone: 'neutral', label: 'Ready-made' },
};

/** A sample person who matches a variant: that variant's first value of each rule. */
function matchForVariant(content: DocContent | null, variantId: string): MatchContext {
  if (!variantId || content?.kind !== 'LETTER') return {};
  for (const s of content.sections) {
    const v = s.variants.find((x) => x.id === variantId);
    if (v) {
      const r = v.rules;
      return {
        designationId: r.designationIds[0] ?? null, gradeId: r.gradeIds[0] ?? null, departmentId: r.departmentIds[0] ?? null,
        employeeTypeId: r.employeeTypeIds[0] ?? null, employmentType: r.employmentTypes[0] ?? null, unitId: r.unitIds[0] ?? null,
      };
    }
  }
  return {};
}

/* ------------------------------------------------------------------ page */

export default function DocumentTemplatesPage() {
  const toast = useToast();
  const { confirm } = useConfirm();
  const [view, setView] = useState<'documents' | 'branding'>('documents');
  const [list, setList] = useState<Summary[]>([]);
  const [groups, setGroups] = useState<string[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [openGroups, setOpenGroups] = useState<Set<string>>(new Set(['Recruitment']));
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [draft, setDraft] = useState<DocContent | null>(null);
  const [savedJson, setSavedJson] = useState('');
  const [sourceFileName, setSourceFileName] = useState<string | null | undefined>(undefined);
  const [detailLoading, setDetailLoading] = useState(false);
  const [tab, setTab] = useState<TabKey>('content');
  const [saving, setSaving] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  // Preview: a sample person + which variant to show, or a real person.
  const [previewAs, setPreviewAs] = useState<string>('');
  const [previewPerson, setPreviewPerson] = useState<Person | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [previewMissing, setPreviewMissing] = useState<string[]>([]);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const previewUrl = useRef<string | null>(null);
  const previewSeq = useRef(0);

  const loadList = useCallback(async () => {
    try {
      const res = await fetch('/api/masters/document-templates');
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? 'Could not load document templates');
      setList(j.types);
      setGroups(j.groups);
      setLoadError(null);
      return j.types as Summary[];
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'Could not load document templates');
      return [];
    }
  }, []);

  const loadDetail = useCallback(async (docType: string) => {
    setDetailLoading(true);
    try {
      const res = await fetch(`/api/masters/document-templates/${docType}`);
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? 'Could not load the template');
      setDetail(j);
      setDraft(j.content);
      setSavedJson(JSON.stringify(j.content));
      setSourceFileName(undefined);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not load the template');
    } finally {
      setDetailLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadList().then((types) => {
      const params = new URLSearchParams(window.location.search);
      const want = params.get('doc');
      const first = types.find((t) => t.docType === want) ?? types.find((t) => t.kind === 'LETTER');
      if (first) {
        setSelected(first.docType);
        setOpenGroups((g) => new Set(g).add(first.group));
        void loadDetail(first.docType);
      }
    });
  }, [loadList, loadDetail]);

  const dirty = draft != null && JSON.stringify(draft) !== savedJson;
  // The editor is showing the ready-made wording and nothing is saved yet: it can be
  // saved or published as it is, without having to change a word first.
  const startingFresh = detail?.editing === 'DEFAULT' && !detail.draft && !detail.published;
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);

  const isLetter = detail?.kind === 'LETTER';
  const letter = isLetter && draft?.kind === 'LETTER' ? draft : null;

  // Variant to preview as → a match context; a string so the preview effect only reruns when it changes.
  const previewMatchJson = JSON.stringify(matchForVariant(draft, previewAs));

  // What the preview draws: the letter being edited, or a form's settings.
  const previewContent = letter ?? (draft?.kind === 'FORM' ? draft : null);

  // Live PDF preview of the editor's content (debounced).
  useEffect(() => {
    if (!previewContent || !selected || tab !== 'content') return;
    const docType = selected;
    // Only the latest request may show: a slow preview for the previous document or
    // draft must not land after a newer one.
    const id = ++previewSeq.current;
    const t = setTimeout(async () => {
      const isForm = previewContent.kind === 'FORM';
      const r = await postForPdf(`/api/masters/document-templates/${docType}/preview`, {
        content: previewContent,
        ...(isForm ? {} : previewPerson ? (previewPerson.kind === 'employee' ? { employeeId: previewPerson.id } : { candidateId: previewPerson.id }) : { match: JSON.parse(previewMatchJson) }),
      });
      if (id !== previewSeq.current) {
        if (!('error' in r)) URL.revokeObjectURL(r.url);
        return;
      }
      if ('error' in r) { setPreviewError(r.error); return; }
      setPreviewError(null);
      setPreviewMissing(decodeHeaderList<string>(r.headers, 'X-Missing-Placeholders'));
      if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
      previewUrl.current = r.url;
      setPreview(r.url);
    }, 600);
    return () => clearTimeout(t);
  }, [previewContent, selected, tab, previewMatchJson, previewPerson]);

  /* -------------------------------------------------- actions */

  const select = async (docType: string) => {
    if (docType === selected) return;
    if (dirty) {
      const ok = await confirm({ title: 'Discard unsaved changes?', message: 'Your changes to this document have not been saved.', confirmLabel: 'Discard', tone: 'danger' });
      if (!ok) return;
    }
    setSelected(docType);
    setTab('content');
    setPreview(null);
    setPreviewAs('');
    setPreviewPerson(null);
    window.history.replaceState(null, '', `?doc=${docType}`);
    await loadDetail(docType);
  };

  const saveDraft = async (): Promise<boolean> => {
    if (!selected || !draft) return false;
    setSaving(true);
    try {
      const res = await fetch(`/api/masters/document-templates/${selected}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content: draft, ...(sourceFileName !== undefined ? { sourceFileName } : {}) }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) { toast.error(j.error ?? 'Could not save'); return false; }
      toast.success(`Draft v${j.versionNo} saved — publish it to start using it`);
      await Promise.all([loadList(), loadDetail(selected)]);
      return true;
    } finally {
      setSaving(false);
    }
  };

  const publish = async () => {
    if (!selected || !detail) return;
    if ((dirty || startingFresh) && !(await saveDraft())) return;
    const ok = await confirm({
      title: `Publish ${detail.label.toLowerCase()}?`,
      message: 'Every new document of this type uses it from now on. Documents already issued keep the version they were made with.',
      confirmLabel: 'Publish',
    });
    if (!ok) return;
    const res = await fetch(`/api/masters/document-templates/${selected}/publish`, { method: 'POST' });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) return toast.error(j.error ?? 'Could not publish');
    toast.success(`${isLetter ? 'Version' : 'Settings version'} ${j.versionNo} is live`);
    await Promise.all([loadList(), loadDetail(selected)]);
  };

  const remove = async (what: 'draft' | 'published') => {
    if (!selected || !detail) return;
    const ok = await confirm(what === 'draft'
      ? { title: 'Discard the draft?', message: 'Your unpublished changes are deleted. The published version keeps printing.', confirmLabel: 'Discard', tone: 'danger' }
      : { title: 'Stop using your template?', message: detail.upload ? `The uploaded PDF (${detail.upload.fileName}) prints this document again.` : 'The ready-made layout prints this document again. Your versions stay in History.', confirmLabel: 'Stop using', tone: 'danger' });
    if (!ok) return;
    const res = await fetch(`/api/masters/document-templates/${selected}?what=${what}`, { method: 'DELETE' });
    if (!res.ok) return toast.error('Could not do that');
    toast.success(what === 'draft' ? 'Draft discarded' : 'Template no longer used');
    await Promise.all([loadList(), loadDetail(selected)]);
  };

  /** The old Appointment Templates master as editable wording (a draft until saved and published). */
  const importLegacy = async () => {
    const res = await fetch('/api/masters/document-templates/APPOINTMENT_LETTER/legacy');
    const j = await res.json().catch(() => ({}));
    if (!res.ok) return toast.error(j.error ?? 'Could not read the old templates');
    if (!j.count) return toast.info('There are no old Appointment Templates to import');
    if (dirty && !(await confirm({ title: 'Replace your unsaved changes?', message: 'The imported wording replaces what is in the editor.', confirmLabel: 'Replace', tone: 'danger' }))) return;
    setDraft(j.content);
    setSourceFileName('Appointment Templates master');
    setTab('content');
    toast.success(`${j.count} old template${j.count === 1 ? '' : 's'} imported — review the wording, then save the draft`);
  };

  const restore = async (versionNo: number) => {
    if (!selected) return;
    const res = await fetch(`/api/masters/document-templates/${selected}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ restoreVersion: versionNo }),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) return toast.error(j.error ?? 'Could not restore');
    toast.success(`Version ${versionNo} copied into the draft`);
    setTab('content');
    await Promise.all([loadList(), loadDetail(selected)]);
  };

  /* -------------------------------------------------- derived */

  const stats = useMemo(() => ({
    total: list.length,
    template: list.filter((t) => t.source === 'TEMPLATE').length,
    upload: list.filter((t) => t.source === 'UPLOAD').length,
    builtIn: list.filter((t) => t.source === 'BUILT_IN').length,
    drafts: list.filter((t) => t.hasDraft).length,
    variants: list.reduce((n, t) => n + t.variantCount, 0),
  }), [list]);

  const grouped = useMemo(() => {
    const q = search.trim().toLowerCase();
    return groups
      .map((g) => [g, list.filter((t) => t.group === g && (!q || t.label.toLowerCase().includes(q) || t.docType.toLowerCase().includes(q)))] as const)
      .filter(([, items]) => items.length > 0);
  }, [groups, list, search]);

  const summary = list.find((t) => t.docType === selected) ?? null;
  const variantOptions = letter ? letter.sections.flatMap((s) => s.variants.map((v) => ({ id: v.id, label: `${v.label} (${s.heading})` }))) : [];

  const tabs: { key: TabKey; label: string; count?: number }[] = detail
    ? isLetter
      ? [
          { key: 'content', label: 'Content' },
          { key: 'variants', label: 'Variants', count: summary?.variantCount || undefined },
          { key: 'mail', label: 'Used in mails', count: summary?.mailTriggers.length || undefined },
          { key: 'history', label: 'History' },
          ...(detail.uploadSupported ? [{ key: 'pdf' as const, label: 'Own designed PDF' }] : []),
        ]
      : [
          { key: 'content', label: 'Settings' },
          ...(detail.uploadSupported ? [{ key: 'pdf' as const, label: 'Own designed PDF' }] : []),
          ...(detail.docType === 'PAYSLIP' ? [{ key: 'mail' as const, label: 'Used in mails', count: summary?.mailTriggers.length || undefined }] : []),
          { key: 'history', label: 'History' },
        ]
    : [];

  /* -------------------------------------------------- render */

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Masters · Communication"
        title="Document Templates"
        description="Every letter, certificate and form the system issues, in one place. Upload your own wording or start from the ready-made text, set different wording for a designation, preview it with real people, then publish."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant={view === 'documents' ? 'primary' : 'secondary'} size="sm" onClick={() => setView('documents')}>
              <FileText className="mr-1 h-3.5 w-3.5" /> Documents
            </Button>
            <Button variant={view === 'branding' ? 'primary' : 'secondary'} size="sm" onClick={() => setView('branding')}>
              <Palette className="mr-1 h-3.5 w-3.5" /> Branding
            </Button>
          </div>
        }
      />

      {loadError && <Alert tone="danger">{loadError}</Alert>}

      {view === 'branding' ? (
        <DocumentBrandingPanel />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
            <Kpi label="Document types" value={stats.total} sub="letters, certificates and forms" />
            <Kpi label="Your template" value={stats.template} sub="edited on this page" tone="var(--primary)" />
            <Kpi label="Uploaded PDF" value={stats.upload} sub="your own designed layout" />
            <Kpi label="Ready-made" value={stats.builtIn} sub="system wording and layout" />
            <Kpi label="Drafts open" value={stats.drafts} sub={`${stats.variants} designation variant${stats.variants === 1 ? '' : 's'} live`} tone={stats.drafts ? 'var(--color-warning)' : undefined} />
          </div>

          <div className="grid items-start gap-4 xl:grid-cols-[260px_minmax(0,1fr)]">
            {/* ---------------- list ---------------- */}
            <div className="overflow-hidden rounded-xl border" style={{ borderColor: 'var(--border-main)', background: 'var(--bg-card)' }}>
              <div className="border-b p-3" style={{ borderColor: 'var(--border-main)' }}>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4" style={{ color: 'var(--text-muted)' }} />
                  <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={`Search ${list.length} documents…`} className={`${inputCls} pl-8`} style={inputStyle} />
                </div>
              </div>
              <div className="max-h-[75vh] overflow-y-auto">
                {grouped.length === 0 && <div className="p-4 text-sm" style={{ color: 'var(--text-muted)' }}>No document matches.</div>}
                {grouped.map(([group, items]) => {
                  const open = openGroups.has(group) || Boolean(search.trim());
                  return (
                    <div key={group} className="border-b last:border-b-0" style={{ borderColor: 'var(--border-main)' }}>
                      <button
                        type="button"
                        onClick={() => setOpenGroups((g) => { const n = new Set(g); if (n.has(group)) n.delete(group); else n.add(group); return n; })}
                        className="flex w-full items-center justify-between px-3 py-2.5 text-left text-sm font-medium" style={{ color: 'var(--text-primary)' }}
                      >
                        <span className="flex items-center gap-1.5">{open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}{group}</span>
                        <span className="text-xs font-normal" style={{ color: 'var(--text-muted)' }}>{items.length}</span>
                      </button>
                      {open && items.map((t) => {
                        const isSel = t.docType === selected;
                        const tag = SOURCE_TAG[t.source];
                        return (
                          <button
                            key={t.docType} type="button" onClick={() => void select(t.docType)}
                            className="flex w-full items-center gap-2 py-1.5 pl-8 pr-3 text-left text-xs"
                            style={isSel
                              ? { background: 'var(--primary-light, #e8f3ff)', color: 'var(--primary)', fontWeight: 600, boxShadow: 'inset 3px 0 0 var(--primary)' }
                              : { color: 'var(--text-secondary, var(--text-primary))' }}
                          >
                            <span className="min-w-0 flex-1 truncate" title={t.label}>{t.label}</span>
                            {t.hasDraft && <StatusBadge tone="warning" size="xs">Draft</StatusBadge>}
                            {t.variantCount > 0 && <StatusBadge tone="info" size="xs">{t.variantCount}</StatusBadge>}
                            <StatusBadge tone={tag.tone} size="xs">{tag.label}</StatusBadge>
                          </button>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* ---------------- detail ---------------- */}
            <div className="min-w-0 rounded-xl border" style={{ borderColor: 'var(--border-main)', background: 'var(--bg-card)' }}>
              {!detail || !draft || detailLoading ? (
                <div className="flex h-96 items-center justify-center">{detailLoading ? <Spinner /> : <span className="text-sm" style={{ color: 'var(--text-muted)' }}>Pick a document on the left.</span>}</div>
              ) : (
                <>
                  <div className="border-b px-5 py-4" style={{ borderColor: 'var(--border-main)' }}>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>{detail.label}</h2>
                          {summary && <StatusBadge tone={SOURCE_TAG[summary.source].tone} size="xs" dot>{SOURCE_TAG[summary.source].label}</StatusBadge>}
                          {detail.draft && <StatusBadge tone="warning" size="xs">{isLetter ? 'Draft' : 'Settings draft'} v{detail.draft.versionNo}</StatusBadge>}
                          {dirty && <StatusBadge tone="warning" size="xs">Unsaved changes</StatusBadge>}
                        </div>
                        <div className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                          {!isLetter && summary?.source === 'UPLOAD'
                            ? `Printing from your uploaded PDF (${summary.uploadFileName}) — its versions are under Own designed PDF${detail.published ? `. Settings v${detail.published.versionNo} apply only to the built-in layout` : ''}`
                            : detail.published
                              ? `Live: ${isLetter ? 'version' : 'settings'} ${detail.published.versionNo}, published ${fmtDate(detail.published.publishedAt)}`
                              : summary?.source === 'UPLOAD'
                                ? `Printing from your uploaded PDF (${summary.uploadFileName})`
                                : 'Printing with the ready-made wording and layout'}
                          {detail.editing === 'DEFAULT' && isLetter ? ' · the editor shows the ready-made wording to start from' : ''}
                          {detail.draft?.sourceFileName ? ` · draft imported from ${detail.draft.sourceFileName}` : ''}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {isLetter && (
                          <Button size="sm" variant="secondary" onClick={() => setUploadOpen(true)}><Upload className="mr-1 h-3.5 w-3.5" />Upload document</Button>
                        )}
                        {detail.docType === 'APPOINTMENT_LETTER' && (
                          <Button size="sm" variant="secondary" onClick={() => void importLegacy()}>Import old Appointment Templates</Button>
                        )}
                        {detail.draft && <Button size="sm" variant="ghost" onClick={() => void remove('draft')}>Discard draft</Button>}
                        {detail.published && <Button size="sm" variant="ghost" onClick={() => void remove('published')}><RotateCcw className="mr-1 h-3.5 w-3.5" />Stop using</Button>}
                        <Button size="sm" variant="secondary" disabled={(!dirty && !startingFresh) || saving} onClick={() => void saveDraft()}>{saving ? 'Saving…' : 'Save draft'}</Button>
                        <Button size="sm" variant="primary" disabled={(!dirty && !startingFresh && !detail.draft) || saving} onClick={() => void publish()}>
                          Publish{isLetter ? '' : ' settings'}{detail.draft ? ` v${detail.draft.versionNo}` : ''}
                        </Button>
                      </div>
                    </div>
                  </div>

                  <div className="px-5 pt-2">
                    <Tabs tabs={tabs} active={tab} onChange={(k) => setTab(k)} />
                  </div>

                  <div className="p-5">
                    {tab === 'content' && letter && (
                      <div className="grid items-start gap-4 2xl:grid-cols-[minmax(0,1fr)_440px]">
                        <DocContentEditor content={letter} onChange={(c: LetterContent) => setDraft(c)} lookups={detail.lookups} />
                        <div className="rounded-xl border p-3 2xl:sticky 2xl:top-4" style={{ borderColor: 'var(--border-main)', background: 'var(--bg-subtle)' }}>
                          <div className="mb-2 flex flex-wrap items-center gap-2">
                            <span className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>Live preview as</span>
                            <select
                              value={previewPerson ? '__person' : previewAs}
                              onChange={(e) => { if (e.target.value !== '__person') { setPreviewPerson(null); setPreviewAs(e.target.value); } }}
                              className="min-w-0 flex-1 rounded-lg border px-2 py-1 text-xs" style={inputStyle}
                            >
                              <option value="">Sample person — everyone else</option>
                              {variantOptions.map((o) => <option key={o.id} value={o.id}>Sample person — {o.label}</option>)}
                              {previewPerson && <option value="__person">{previewPerson.name} ({previewPerson.code})</option>}
                            </select>
                          </div>
                          <PersonSearch placeholder="…or preview with a real employee / candidate" onPick={(p) => setPreviewPerson(p)} />
                          {previewError && <div className="mt-2"><Alert tone="warning">{previewError}</Alert></div>}
                          {previewMissing.length > 0 && (
                            <div className="mt-2 flex flex-wrap items-center gap-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                              No value:{previewMissing.map((m) => <StatusBadge key={m} tone="warning" size="xs">{`{{${m}}}`}</StatusBadge>)}
                            </div>
                          )}
                          <div className="mt-2">
                            {preview ? (
                              <iframe src={`${preview}#toolbar=0&navpanes=0&view=FitH`} title="Document preview" className="h-[720px] w-full rounded border bg-white" style={{ borderColor: 'var(--border-main)' }} />
                            ) : (
                              <div className="flex h-[720px] items-center justify-center"><Spinner /></div>
                            )}
                          </div>
                        </div>
                      </div>
                    )}

                    {tab === 'content' && !isLetter && draft.kind === 'FORM' && (
                      <FormSettingsPanel
                        docType={detail.docType}
                        content={draft}
                        onChange={(c) => setDraft(c)}
                        onOpenPdf={() => setTab('pdf')}
                        uploadSupported={detail.uploadSupported}
                        uploadActive={Boolean(detail.upload)}
                        preview={preview}
                        previewError={previewError}
                      />
                    )}

                    {tab === 'variants' && letter && (
                      <DocVariantsTab
                        docType={detail.docType} content={letter} lookups={detail.lookups}
                        onPreviewPerson={(p) => { setPreviewPerson(p); setTab('content'); }}
                      />
                    )}

                    {tab === 'mail' && <MailUsageTab docType={detail.docType} label={detail.label} onSaved={() => void loadList()} />}

                    {tab === 'history' && (
                      <div className="space-y-2">
                        {detail.history.length === 0 ? (
                          <div className="rounded-lg border px-3 py-6 text-center text-sm" style={{ borderColor: 'var(--border-main)', color: 'var(--text-muted)' }}>Nothing published yet.</div>
                        ) : detail.history.map((h) => (
                          <div key={h.versionNo} className="flex flex-wrap items-center gap-3 rounded-lg border px-3 py-2 text-xs" style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}>
                            <History className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
                            <span className="font-semibold">v{h.versionNo}</span>
                            <StatusBadge tone={h.status === 'Published' ? 'success' : 'neutral'} size="xs">{h.status === 'Published' ? 'Live' : 'Earlier'}</StatusBadge>
                            <span style={{ color: 'var(--text-muted)' }}>{fmtDate(h.publishedAt)} → {h.effectiveTo ? fmtDate(h.effectiveTo) : 'now'}</span>
                            {h.sourceFileName && <span className="truncate" style={{ color: 'var(--text-muted)' }}>from {h.sourceFileName}</span>}
                            <span className="ml-auto" />
                            {h.status !== 'Published' && <Button size="xs" variant="ghost" onClick={() => void restore(h.versionNo)}>Copy into draft</Button>}
                          </div>
                        ))}
                        <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Issued documents keep the version they were made with — see the person’s Documents.</p>
                      </div>
                    )}

                    {tab === 'pdf' && (
                      <UploadedPdfPanel
                        docType={detail.docType}
                        isLetter={Boolean(isLetter)}
                        templatePublished={Boolean(detail.published)}
                        onChanged={() => void loadList()}
                      />
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </>
      )}

      {detail && isLetter && (
        <UploadDocumentDialog
          open={uploadOpen}
          docType={detail.docType}
          label={detail.label}
          onClose={() => setUploadOpen(false)}
          onImported={(content, fileName) => {
            setDraft(content);
            setSourceFileName(fileName);
            setTab('content');
            toast.success('Imported — review the wording, then save the draft');
          }}
        />
      )}
    </div>
  );
}
