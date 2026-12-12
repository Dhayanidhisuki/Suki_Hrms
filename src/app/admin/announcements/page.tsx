/**
 * Administration — Announcements & Circulars authoring.
 *
 * Drafts are editable; published items are frozen and can only be archived
 * (or cloned into a fresh draft), because staff have already been told what
 * they said. The read count next to a published item is what makes a policy
 * circular auditable — the "Reads" action drills into who has/hasn't.
 *
 * Acknowledgement (2026-12-12): an announcement can ask employees to agree
 * (Requested / Required), with an agreement line, due date, Tamil / Hindi
 * text and voice notes; the "Agreed" count opens the acknowledgement tracker.
 */

'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { usePersistedState } from '@/hooks/usePersistedState';
import { usePageSize } from '@/hooks/usePageSize';
import {
  Button,
  DataTable,
  MultiSelect,
  OverlayModal,
  PageHeader,
  PreviewButton,
  SearchableSelect,
  SectionCard,
  StatusBadge,
  StatusPillTabs,
  useConfirm,
  useToast,
  type BadgeTone,
  type Column, RowIconButton } from '@/components/ui';
import { Paperclip, X } from 'lucide-react';
import { Pin } from 'lucide-react';
import { AnnouncementBadge, CategoryIcon } from '@/components/ess/AnnouncementBadge';
import { ANNOUNCEMENT_CATEGORIES } from '@/lib/validations/platform-announcement';
import FilePicker from '@/components/ui/FilePicker';
import { empId } from '@/lib/employeeId';
import ResetFiltersButton from '@/components/ui/ResetFiltersButton';
import DateInput from '@/components/ui/DateInput';
import { AckSettings, EMPTY_ACK, ackFormFrom, ackPayload, defaultAckLine, parseVoiceNotes, type AckFormState, type AckLang, type VoiceNoteInfo } from '@/components/announcements/AckSettings';
import { AckTracker } from '@/components/announcements/AckTracker';
import { AcknowledgementLetter, type AckLanguageView } from '@/components/ess/AcknowledgementLetter';

interface Announcement {
  id: number;
  title: string;
  body: string;
  category: string;
  priority: string;
  status: string;
  publishedAt: string | null;
  expiresAt: string | null;
  scheduledAt: string | null;
  createdAt: string;
  readCount: number;
  audienceSize: number;
  audienceScopeType: string | null;
  audienceScopeValues: string | null;
  attachmentFileName: string | null;
  attachmentPath: string | null;
  attachmentMimeType: string | null;
  ackMode: string;
  ackText: string | null;
  ackDueAt: string | null;
  translationsJson: string | null;
  voiceNotesJson: string | null;
  ackCount: number;
}

const ACK_MODE_LABEL: Record<string, string> = { REQUIRED: 'Must agree', REQUESTED: 'Agree requested' };

interface ApiResponse {
  data: Announcement[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

interface ReadReceipt { employeeId: number; employeeCode: string; oldEmployeeCode?: string | null; name: string; readAt?: string }
interface AnnouncementDetail { reads: ReadReceipt[]; notRead: ReadReceipt[] }

const CATEGORIES = ANNOUNCEMENT_CATEGORIES;
const PRIORITIES = ['NORMAL', 'IMPORTANT'] as const;

const AUDIENCE_SCOPES: Array<{ value: string; label: string; endpoint: string }> = [
  { value: 'DEPARTMENT', label: 'Department', endpoint: '/api/masters/departments' },
  { value: 'SUB_DEPARTMENT', label: 'Sub-department', endpoint: '/api/masters/sub-departments' },
  { value: 'DESIGNATION', label: 'Designation', endpoint: '/api/masters/designations' },
  { value: 'EMPLOYEE_TYPE', label: 'Employee type', endpoint: '/api/masters/employee-types' },
  { value: 'UNIT', label: 'Unit', endpoint: '/api/masters/units' },
];
const AUDIENCE_LABEL: Record<string, string> = Object.fromEntries(AUDIENCE_SCOPES.map((s) => [s.value, s.label]));

const STATUS_TONE: Record<string, BadgeTone> = {
  DRAFT: 'neutral',
  PUBLISHED: 'success',
  ARCHIVED: 'danger',
};

const EMPTY_FORM = {
  title: '',
  body: '',
  category: 'GENERAL',
  priority: 'NORMAL',
  expiresAt: '',
  scheduledAt: '',
  audienceScopeType: '',
  audienceScopeValues: [] as string[],
};

function fullDate(iso: string | null) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function fullDateTime(iso: string | null) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/** ISO (UTC) -> the local "YYYY-MM-DDTHH:mm" a <input type="datetime-local"> needs. */
function toDateTimeLocalValue(iso: string | null) {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function AdminAnnouncementsPage() {
  const { confirm } = useConfirm();
  const toast = useToast();
  const [items, setItems] = useState<Announcement[]>([]);
  const pager = usePageSize(20);
  const [pagination, setPagination] = useState({ page: 1, limit: pager.limit, total: 0, totalPages: 0 });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState({ ...EMPTY_FORM });

  const [search, setSearch] = usePersistedState('search', '');
  const [status, setStatus] = usePersistedState('status', '');
  const [category, setCategory] = usePersistedState('category', '');
  const [page, setPage] = useState(1);

  // Options for whichever audience scope type is currently selected in the form.
  const [audienceOptions, setAudienceOptions] = useState<Array<{ code: string; name: string }>>([]);
  const [audienceOptionsLoading, setAudienceOptionsLoading] = useState(false);

  // The draft currently being edited's attachment — null means none.
  const [attachment, setAttachment] = useState<{ fileName: string; mimeType: string; path: string } | null>(null);
  const [attachmentBusy, setAttachmentBusy] = useState(false);
  // Chosen on a brand-new (unsaved) draft, before there's an id to upload against —
  // uploaded right after the draft is created in save().
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const pendingFileUrl = useMemo(() => (pendingFile ? URL.createObjectURL(pendingFile) : null), [pendingFile]);
  useEffect(() => {
    return () => {
      if (pendingFileUrl) URL.revokeObjectURL(pendingFileUrl);
    };
  }, [pendingFileUrl]);

  // Acknowledgement settings of the form being edited, its voice notes, the employee preview and the tracker.
  const [ack, setAck] = useState<AckFormState>(EMPTY_ACK);
  const [voiceNotes, setVoiceNotes] = useState<Partial<Record<AckLang, VoiceNoteInfo>>>({});
  const [previewing, setPreviewing] = useState(false);
  const [trackerFor, setTrackerFor] = useState<Announcement | null>(null);

  const [readsFor, setReadsFor] = useState<Announcement | null>(null);
  const [readsDetail, setReadsDetail] = useState<AnnouncementDetail | null>(null);
  const [readsLoading, setReadsLoading] = useState(false);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: String(pager.limit),
        ...(search ? { search } : {}),
        ...(status ? { status } : {}),
        ...(category ? { category } : {}),
      });
      const res = await fetch(`/api/platform/announcement?${params}`);
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? 'Failed to load announcements');
      }
      const json: ApiResponse = await res.json();
      setItems(json.data ?? []);
      setPagination(json.pagination);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load announcements');
    } finally {
      setLoading(false);
    }
  }, [page, pager.limit, search, status, category, toast]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  const loadAudienceOptions = async (scopeType: string) => {
    if (!scopeType) {
      setAudienceOptions([]);
      return;
    }
    const scope = AUDIENCE_SCOPES.find((s) => s.value === scopeType);
    if (!scope) return;
    setAudienceOptionsLoading(true);
    try {
      const res = await fetch(`${scope.endpoint}?status=active&limit=200`);
      const json = await res.json().catch(() => ({}));
      setAudienceOptions((json.data ?? []).map((r: { code: string; name: string }) => ({ code: r.code, name: r.name })));
    } catch {
      setAudienceOptions([]);
    } finally {
      setAudienceOptionsLoading(false);
    }
  };

  const resetForm = () => {
    setForm({ ...EMPTY_FORM });
    setAck(EMPTY_ACK);
    setVoiceNotes({});
    setAudienceOptions([]);
    setAttachment(null);
    setPendingFile(null);
    setEditingId(null);
    setShowForm(false);
  };

  const uploadAttachment = async (file: File | null, id: number | null = editingId) => {
    if (!file || !id) return;
    setAttachmentBusy(true);
    try {
      const body = new FormData();
      body.append('file', file);
      const res = await fetch(`/api/platform/announcement/${id}/attachment`, { method: 'POST', body });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? 'Attachment upload failed');
      }
      const updated: Announcement = await res.json();
      setAttachment(
        updated.attachmentFileName && updated.attachmentPath
          ? { fileName: updated.attachmentFileName, mimeType: updated.attachmentMimeType ?? '', path: updated.attachmentPath }
          : null
      );
      await fetchData();
      toast.success('Attachment uploaded.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Attachment upload failed');
    } finally {
      setAttachmentBusy(false);
    }
  };

  const removeAttachment = async () => {
    if (!editingId) return;
    setAttachmentBusy(true);
    try {
      const res = await fetch(`/api/platform/announcement/${editingId}/attachment`, { method: 'DELETE' });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? 'Failed to remove attachment');
      }
      setAttachment(null);
      await fetchData();
      toast.success('Attachment removed.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to remove attachment');
    } finally {
      setAttachmentBusy(false);
    }
  };

  const save = async () => {
    setBusy(true);
    try {
      const payload = {
        title: form.title,
        body: form.body,
        category: form.category,
        priority: form.priority,
        // A blank date field means "no expiry", which the API models as null.
        expiresAt: form.expiresAt ? new Date(form.expiresAt).toISOString() : null,
        // A blank field means "publish manually" — no auto-publish scheduled.
        scheduledAt: form.scheduledAt ? new Date(form.scheduledAt).toISOString() : null,
        audienceScopeType: form.audienceScopeType || null,
        audienceScopeValues: form.audienceScopeType ? form.audienceScopeValues : [],
        ...ackPayload(ack),
      };
      const res = await fetch(
        editingId ? `/api/platform/announcement/${editingId}` : '/api/platform/announcement',
        {
          method: editingId ? 'PUT' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }
      );
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? 'Save failed');
      }
      if (!editingId && pendingFile) {
        const created: Announcement = await res.json();
        await uploadAttachment(pendingFile, created.id);
      }
      resetForm();
      await fetchData();
      toast.success(editingId ? 'Announcement updated successfully.' : 'Draft created successfully.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  };

  const publish = async (a: Announcement) => {
    if (
      !(await confirm({
        title: 'Publish announcement?',
        message: `"${a.title}" goes out to ${a.audienceScopeType ? `${a.audienceSize} employees in the selected ${AUDIENCE_LABEL[a.audienceScopeType]?.toLowerCase()}` : `all ${a.audienceSize} employees`}. It cannot be edited afterwards.`,
        confirmLabel: 'Publish',
      }))
    )
      return;
    setBusy(true);
    try {
      const res = await fetch(`/api/platform/announcement/${a.id}/publish`, { method: 'POST' });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? 'Publish failed');
      }
      await fetchData();
      toast.success('Announcement published successfully.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Publish failed');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (a: Announcement) => {
    const isDraft = a.status === 'DRAFT';
    if (
      !(await confirm({
        title: isDraft ? 'Delete draft?' : 'Archive announcement?',
        message: isDraft
          ? `"${a.title}" will be deleted.`
          : `"${a.title}" will be archived and employees will stop seeing it.`,
        confirmLabel: isDraft ? 'Delete' : 'Archive',
        tone: 'danger',
      }))
    )
      return;
    setBusy(true);
    try {
      const res = await fetch(`/api/platform/announcement/${a.id}`, { method: 'DELETE' });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? 'Failed');
      }
      await fetchData();
      toast.success(isDraft ? 'Draft deleted successfully.' : 'Announcement archived successfully.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed');
    } finally {
      setBusy(false);
    }
  };

  const clone = async (a: Announcement) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/platform/announcement/${a.id}/clone`, { method: 'POST' });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? 'Clone failed');
      }
      const created: Announcement = await res.json();
      await fetchData();
      await startEdit(created);
      toast.success('Announcement cloned as a new draft.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Clone failed');
    } finally {
      setBusy(false);
    }
  };

  const openReads = async (a: Announcement) => {
    setReadsFor(a);
    setReadsDetail(null);
    setReadsLoading(true);
    try {
      const res = await fetch(`/api/platform/announcement/${a.id}`);
      if (!res.ok) throw new Error('Failed to load read receipts');
      const json = await res.json();
      setReadsDetail({ reads: json.reads ?? [], notRead: json.notRead ?? [] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load read receipts');
      setReadsFor(null);
    } finally {
      setReadsLoading(false);
    }
  };

  const startEdit = async (a: Announcement) => {
    setEditingId(a.id);
    setForm({
      title: a.title,
      body: a.body,
      category: a.category,
      priority: a.priority,
      expiresAt: a.expiresAt ? a.expiresAt.slice(0, 10) : '',
      scheduledAt: toDateTimeLocalValue(a.scheduledAt),
      audienceScopeType: a.audienceScopeType ?? '',
      audienceScopeValues: a.audienceScopeValues ? a.audienceScopeValues.split(',').filter(Boolean) : [],
    });
    setAck(ackFormFrom(a));
    setVoiceNotes(parseVoiceNotes(a.voiceNotesJson));
    setAttachment(
      a.attachmentFileName && a.attachmentPath
        ? { fileName: a.attachmentFileName, mimeType: a.attachmentMimeType ?? '', path: a.attachmentPath }
        : null
    );
    setShowForm(true);
    if (a.audienceScopeType) await loadAudienceOptions(a.audienceScopeType);
  };

  const labelClass = 'mb-1 block text-xs font-medium';

  const columns: Column<Announcement>[] = [
    {
      key: 'title',
      label: 'Title',
      render: (a) => (
        <span className="inline-flex items-center gap-2 font-medium">
          {a.title}
          {a.attachmentFileName && <Paperclip size={12} style={{ color: 'var(--text-muted)' }} />}
          {a.ackMode && a.ackMode !== 'NONE' && (
            <StatusBadge tone={a.ackMode === 'REQUIRED' ? 'warning' : 'info'}>{ACK_MODE_LABEL[a.ackMode]}</StatusBadge>
          )}
          {a.priority === 'IMPORTANT' && (
            <AnnouncementBadge strong icon={<Pin size={11} strokeWidth={2.5} />}>
              IMPORTANT
            </AnnouncementBadge>
          )}
        </span>
      ),
    },
    {
      key: 'category',
      label: 'Category',
      render: (a) => <AnnouncementBadge icon={<CategoryIcon category={a.category} />}>{a.category}</AnnouncementBadge>,
    },
    {
      key: 'audience',
      label: 'Audience',
      render: (a) => (a.audienceScopeType ? `${AUDIENCE_LABEL[a.audienceScopeType] ?? a.audienceScopeType} (${a.audienceSize})` : 'All employees'),
    },
    {
      key: 'status',
      label: 'Status',
      render: (a) => {
        const isScheduled = a.status === 'DRAFT' && !!a.scheduledAt;
        return (
          <StatusBadge tone={STATUS_TONE[a.status] ?? 'neutral'}>
            {isScheduled ? 'SCHEDULED' : a.status}
          </StatusBadge>
        );
      },
    },
    {
      key: 'publishedAt',
      label: 'Published',
      render: (a) =>
        a.status === 'DRAFT' && a.scheduledAt ? `Scheduled: ${fullDateTime(a.scheduledAt)}` : fullDate(a.publishedAt),
    },
    {
      key: 'read',
      label: 'Read',
      render: (a) =>
        a.status === 'DRAFT' ? (
          '—'
        ) : (
          <Button size="xs" variant="ghost" onClick={() => void openReads(a)} className="hover:underline" style={{ color: 'var(--primary)' }}>
            {a.readCount} of {a.audienceSize}
          </Button>
        ),
    },
    {
      key: 'agreed',
      label: 'Agreed',
      render: (a) =>
        a.status === 'DRAFT' || !a.ackMode || a.ackMode === 'NONE' ? (
          '—'
        ) : (
          <Button size="xs" variant="ghost" onClick={() => setTrackerFor(a)} className="hover:underline" style={{ color: a.ackCount >= a.audienceSize ? 'var(--color-success)' : 'var(--primary)' }}>
            {a.ackCount} of {a.audienceSize}
          </Button>
        ),
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Admin"
        title="Announcements & Circulars"
        description="Drafts stay editable until published — publishing freezes the text employees already saw."
        actions={
          <Button variant="primary" onClick={() => (showForm ? resetForm() : setShowForm(true))}>
            {showForm ? 'Cancel' : '+ New Announcement'}
          </Button>
        }
      />

      {showForm && (
        <SectionCard title={editingId ? 'Edit Draft' : 'New Announcement'}>
          <div className="space-y-3">
            <input
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="Title"
              className="form-control"
            />
            <textarea
              value={form.body}
              onChange={(e) => setForm({ ...form, body: e.target.value })}
              placeholder="Announcement text…"
              rows={6}
              className="form-control"
            />
            <div className="flex flex-wrap gap-4">
              <div>
                <span className={labelClass} style={{ color: 'var(--text-secondary)' }}>
                  Category
                </span>
                <SearchableSelect
                  value={form.category}
                  options={CATEGORIES.map((c) => ({ label: c, value: c }))}
                  onChange={(v) => {
                    if (v === '') return;
                    setForm({ ...form, category: String(v) });
                    // A new policy asks for agreement by default; HR can turn it off.
                    if (v === 'POLICY' && !editingId && ack.ackMode === 'NONE') setAck({ ...ack, ackMode: 'REQUIRED' });
                  }}
                />
              </div>
              <div>
                <span className={labelClass} style={{ color: 'var(--text-secondary)' }}>
                  Priority
                </span>
                <SearchableSelect
                  value={form.priority}
                  options={PRIORITIES.map((c) => ({ label: c, value: c }))}
                  onChange={(v) => {
                    if (v !== '') setForm({ ...form, priority: String(v) });
                  }}
                />
              </div>
              <div>
                <span className={labelClass} style={{ color: 'var(--text-secondary)' }}>
                  Valid until (optional)
                </span>
                <DateInput
                  value={form.expiresAt}
                  onChange={(e) => setForm({ ...form, expiresAt: e.target.value })}
                  className="form-control"
                />
              </div>
            </div>

            <AckSettings
              value={ack}
              onChange={setAck}
              title={form.title}
              draftId={editingId}
              voiceNotes={voiceNotes}
              onVoiceNotesChange={(next) => { setVoiceNotes(next); void fetchData(); }}
              onPreview={() => setPreviewing(true)}
            />

            <div className="rounded-lg border p-3" style={{ borderColor: 'var(--border-main)' }}>
              <span className={labelClass} style={{ color: 'var(--text-secondary)' }}>
                Schedule
              </span>
              <div className="flex flex-wrap items-center gap-3">
                <input
                  type="datetime-local"
                  value={form.scheduledAt}
                  min={toDateTimeLocalValue(new Date().toISOString())}
                  onChange={(e) => setForm({ ...form, scheduledAt: e.target.value })}
                  className="form-control max-w-[240px]"
                />
                {form.scheduledAt && (
                  <Button size="xs" variant="ghost" onClick={() => setForm({ ...form, scheduledAt: '' })} style={{ color: 'var(--text-muted)' }}>
                    <X size={14} />
                  </Button>
                )}
              </div>
              <p className="mt-1.5 text-xs" style={{ color: 'var(--text-muted)' }}>
                {form.scheduledAt
                  ? `Publishes automatically at ${fullDateTime(new Date(form.scheduledAt).toISOString())} — no need to click Publish.`
                  : 'Leave blank to save as a draft you publish yourself, whenever you\'re ready.'}
              </p>
            </div>

            <div className="rounded-lg border p-3" style={{ borderColor: 'var(--border-main)' }}>
              <span className={labelClass} style={{ color: 'var(--text-secondary)' }}>
                Send to
              </span>
              <SearchableSelect
                value={form.audienceScopeType}
                options={[
                  { label: 'All employees', value: '' },
                  ...AUDIENCE_SCOPES.map((s) => ({ label: s.label, value: s.value })),
                ]}
                placeholder="All employees"
                onChange={(v) => {
                  const scopeType = String(v);
                  setForm({ ...form, audienceScopeType: scopeType, audienceScopeValues: [] });
                  void loadAudienceOptions(scopeType);
                }}
              />

              {form.audienceScopeType && (
                <div className="mt-2">
                  <p className="mb-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                    {audienceOptionsLoading ? 'Loading options…' : `Select one or more ${AUDIENCE_LABEL[form.audienceScopeType]?.toLowerCase()}(s)`}
                  </p>
                  <MultiSelect
                    values={form.audienceScopeValues}
                    options={audienceOptions.map((o) => ({ value: o.code, label: o.name }))}
                    onChange={(v) => setForm({ ...form, audienceScopeValues: v })}
                    loading={audienceOptionsLoading}
                    placeholder={`Choose ${AUDIENCE_LABEL[form.audienceScopeType]?.toLowerCase()}(s)…`}
                  />
                </div>
              )}
            </div>

            <div className="rounded-lg border p-3" style={{ borderColor: 'var(--border-main)' }}>
              <span className={labelClass} style={{ color: 'var(--text-secondary)' }}>
                Attachment
              </span>
              {attachment ? (
                <div className="flex items-center gap-2 rounded-lg px-3 py-2" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                  <Paperclip size={14} style={{ color: 'var(--text-muted)' }} />
                  <a
                    href={`/api/uploads/${attachment.path}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 truncate text-sm underline"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {attachment.fileName}
                  </a>
                  <PreviewButton variant="chip" source={`/api/uploads/${attachment.path}`} title={attachment.fileName} fileName={attachment.fileName} />
                  <Button size="xs" variant="ghost" disabled={attachmentBusy} onClick={() => void removeAttachment()} style={{ color: 'var(--color-danger)' }}>
                    <X size={14} />
                  </Button>
                </div>
              ) : pendingFile ? (
                <div className="flex items-center gap-2 rounded-lg px-3 py-2" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                  <Paperclip size={14} style={{ color: 'var(--text-muted)' }} />
                  <a
                    href={pendingFileUrl ?? '#'}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 truncate text-sm underline"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {pendingFile.name}
                  </a>
                  <PreviewButton variant="chip" source={() => Promise.resolve(pendingFile)} title={pendingFile.name} fileName={pendingFile.name} />
                  <Button size="xs" variant="ghost" onClick={() => setPendingFile(null)} style={{ color: 'var(--color-danger)' }}>
                    <X size={14} />
                  </Button>
                </div>
              ) : (
                <FilePicker
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  hint="JPG, PNG, WEBP or PDF, up to 5MB"
                  onChange={(f) => (editingId ? void uploadAttachment(f) : setPendingFile(f))}
                />
              )}
            </div>

            <Button
              variant="primary"
              disabled={
                busy ||
                form.title.trim().length < 3 ||
                !form.body.trim() ||
                (Boolean(form.audienceScopeType) && form.audienceScopeValues.length === 0)
              }
              onClick={() => void save()}
            >
              {editingId ? 'Save Draft' : 'Create Draft'}
            </Button>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Saved as a draft. Nothing reaches employees until you publish it.
            </p>
          </div>
        </SectionCard>
      )}

      <DataTable
        variant="card"
        columns={columns}
        data={items}
        pagination={pagination}
        loading={loading}
        filtersLead
        filters={
          <>
            <StatusPillTabs
              items={[
                { value: '', label: 'All' },
                { value: 'DRAFT', label: 'Draft', tone: 'neutral' },
                { value: 'PUBLISHED', label: 'Published', tone: 'success' },
                { value: 'ARCHIVED', label: 'Archived', tone: 'danger' },
              ]}
              value={status}
              onChange={(v) => { setStatus(v); setPage(1); }}
              idPrefix="announcements-status"
            />
            <SearchableSelect
              value={category}
              options={[
                { label: 'All categories', value: '' },
                ...CATEGORIES.map((c) => ({ label: c, value: c })),
              ]}
              placeholder="All categories"
              onChange={(v) => { setCategory(String(v)); setPage(1); }}
            />
            {(search !== '' || status !== '' || category !== '') && (
              <ResetFiltersButton count={[(search !== ''), (status !== ''), (category !== '')].filter(Boolean).length} onClick={() => { setSearch(''); setStatus(''); setCategory(''); setPage(1); }} />
            )}
          </>
        }
        searchValue={search}
        searchPlaceholder="Search by title…"
        onSearchChange={(v) => { setSearch(v); setPage(1); }}
        onPageChange={setPage}
        pageSize={pager.pageSize}
        onPageSizeChange={(n) => { pager.setPageSize(n); setPage(1); }}
        emptyMessage="No announcements yet."
        renderRowActions={(a) => (
          <>
            {a.status === 'DRAFT' && (
              <>
                <RowIconButton kind="edit" onClick={() => void startEdit(a)} disabled={busy} />
                <Button
                  size="xs"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => void publish(a)}
                  className="hover:underline"
                  style={{ color: 'var(--color-success)' }}
                >
                  Publish
                </Button>
              </>
            )}
            <Button
              size="xs"
              variant="ghost"
              disabled={busy}
              onClick={() => void clone(a)}
              className="hover:underline"
              style={{ color: 'var(--text-muted)' }}
            >
              Clone
            </Button>
            {a.status === 'DRAFT' && (
              <RowIconButton kind="delete" disabled={busy} onClick={() => void remove(a)} />
            )}
            {a.status !== 'ARCHIVED' && a.status !== 'DRAFT' && (
              <Button
                size="xs"
                variant="ghost"
                disabled={busy}
                onClick={() => void remove(a)}
                className="hover:underline"
                style={{ color: 'var(--color-danger)' }}
              >
                Archive
              </Button>
            )}
          </>
        )}
      />

      <AckTracker
        item={trackerFor}
        onClose={() => setTrackerFor(null)}
        onChanged={() => void fetchData()}
      />

      {previewing && (
        <AcknowledgementLetter
          item={{
            id: editingId ?? 0,
            title: form.title || 'Untitled announcement',
            body: form.body || '—',
            category: form.category,
            priority: form.priority,
            publishedAt: new Date().toISOString(),
            attachmentUrl: attachment ? `/api/uploads/${attachment.path}` : null,
            attachmentMimeType: attachment?.mimeType ?? null,
            ackMode: ack.ackMode,
            ackDueAt: ackPayload(ack).ackDueAt,
            languages: previewLanguages(form.title, form.body, ack, voiceNotes, editingId),
            acknowledgement: null,
          }}
          sealed
          canAcknowledge={false}
          onAcknowledged={() => {}}
          onClose={() => setPreviewing(false)}
          laterLabel="Close preview"
        />
      )}

      <OverlayModal
        open={readsFor !== null}
        title={`Read receipts — ${readsFor?.title ?? ''}`}
        subtitle={readsDetail ? `${readsDetail.reads.length} read · ${readsDetail.notRead.length} not yet read` : undefined}
        onClose={() => { setReadsFor(null); setReadsDetail(null); }}
        size="md"
      >
        {readsLoading || !readsDetail ? (
          <div className="py-6 text-center text-sm" style={{ color: 'var(--text-muted)' }}>Loading…</div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <h3 className="mb-2 text-xs font-semibold uppercase" style={{ color: 'var(--color-success)' }}>
                Read ({readsDetail.reads.length})
              </h3>
              <ul className="max-h-72 space-y-1 overflow-y-auto text-sm">
                {readsDetail.reads.length === 0 && <li style={{ color: 'var(--text-muted)' }}>No one yet.</li>}
                {readsDetail.reads.map((r) => (
                  <li key={r.employeeId} className="flex justify-between gap-2">
                    <span>{r.name} <span style={{ color: 'var(--text-muted)' }}>({empId(r)})</span></span>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h3 className="mb-2 text-xs font-semibold uppercase" style={{ color: 'var(--color-danger)' }}>
                Not yet read ({readsDetail.notRead.length})
              </h3>
              <ul className="max-h-72 space-y-1 overflow-y-auto text-sm">
                {readsDetail.notRead.length === 0 && <li style={{ color: 'var(--text-muted)' }}>Everyone has read this.</li>}
                {readsDetail.notRead.map((r) => (
                  <li key={r.employeeId} className="flex justify-between gap-2">
                    <span>{r.name} <span style={{ color: 'var(--text-muted)' }}>({empId(r)})</span></span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </OverlayModal>
    </div>
  );
}

/** The letter's languages for HR's "Preview as employee", built from the unsaved form. */
function previewLanguages(
  title: string,
  body: string,
  ack: AckFormState,
  voiceNotes: Partial<Record<AckLang, VoiceNoteInfo>>,
  draftId: number | null,
): AckLanguageView[] {
  const line = ack.ackText.trim() || defaultAckLine(title);
  const voice = (code: AckLang) => (draftId && voiceNotes[code] ? `/api/platform/announcement/${draftId}/voice-note?lang=${code}` : null);
  const out: AckLanguageView[] = [{ code: 'en', title: title || 'Untitled announcement', body: body || '—', ackText: line, translated: true, voiceNoteUrl: voice('en') }];
  for (const code of ['ta', 'hi'] as const) {
    const t = ack.translations[code];
    const has = !!(t.title.trim() || t.body.trim() || t.ackText.trim());
    if (!has && !voiceNotes[code]) continue;
    out.push({ code, title: t.title.trim() || title, body: t.body.trim() || body, ackText: t.ackText.trim() || line, translated: has, voiceNoteUrl: voice(code) });
  }
  return out;
}
