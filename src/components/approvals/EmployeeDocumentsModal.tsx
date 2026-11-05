/**
 * Approvals › Document Verification — one employee's uploaded documents in a
 * single popup: their record to compare against, every document they sent
 * (Preview, Download, and Verify / Reject / Ask re-upload on the pending ones,
 * one at a time or several together), and a way into the full review drawer.
 *
 * Verdicts post to /api/approvals/documents/decide — the same service calls
 * the queue's bulk actions and the Documents module use, so status, audit
 * trail and the employee's email + in-app notification are unchanged.
 */

'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { CheckCircle2, Download, FileImage, FileText, PanelRightOpen, RotateCcw, XCircle } from 'lucide-react';
import { Button, Checkbox, OverlayModal, PreviewButton, StatusBadge, useToast } from '@/components/ui';
import { REJECTION_REASONS, STATUS_LABEL, STATUS_TONE, type PlatformDocument } from '@/components/documents/types';
import { downloadFile } from '@/lib/downloadUrl';
import { formatDate } from '@/lib/format-date';
import { empId } from '@/lib/employeeId';

/** What the reviewer compares the document against — the employee's own record. */
export type EmployeeOnRecord = {
  id: number;
  employeeCode: string;
  oldEmployeeCode: string | null;
  name: string;
  fatherName: string | null;
  dateOfBirth: string | null;
  gender: string | null;
  department: string | null;
  designation: string | null;
  mobile: string | null;
  email: string | null;
  panMasked: string | null;
  aadhaarMasked: string | null;
  uanNumber: string | null;
  drivingLicenceNumber: string | null;
};

export type QueueDocument = PlatformDocument & { employee: EmployeeOnRecord | null };

export type Decision = 'verify' | 'reject' | 'reupload';

const PENDING = ['Uploaded', 'UnderVerification'];
const isPending = (d: PlatformDocument) => PENDING.includes(d.verificationStatus);

type Filter = 'all' | 'pending' | 'Verified' | 'Rejected' | 'ReuploadRequired';
const FILTERS: Array<{ key: Filter; label: string; match: (d: PlatformDocument) => boolean }> = [
  { key: 'all', label: 'All', match: () => true },
  { key: 'pending', label: 'Pending', match: isPending },
  { key: 'Verified', label: 'Verified', match: (d) => d.verificationStatus === 'Verified' },
  { key: 'Rejected', label: 'Rejected', match: (d) => d.verificationStatus === 'Rejected' },
  { key: 'ReuploadRequired', label: 'Re-upload', match: (d) => d.verificationStatus === 'ReuploadRequired' },
];

const fieldClass = 'w-full rounded-lg border px-3 py-2 text-sm';
const fieldStyle = { backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-main)', color: 'var(--text-primary)' };

function formatSize(bytes: number) {
  if (!bytes) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('') || '?';
}

function RecordItem({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div className="min-w-0">
      <p className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>{label}</p>
      <p className="mt-0.5 truncate text-sm" style={{ color: value ? 'var(--text-primary)' : 'var(--text-muted)' }} title={value ?? undefined}>
        {value || '—'}
      </p>
    </div>
  );
}

/** The employee's own record — name, DOB and ID numbers to check each document against. */
export function EmployeeRecordPanel({ employee }: { employee: EmployeeOnRecord | null }) {
  if (!employee) return null;
  return (
    <div className="rounded-xl border p-4" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
      <p className="mb-3 text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--primary)' }}>Verify against employee record</p>
      <div className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
        <RecordItem label="Name" value={employee.name} />
        <RecordItem label="Father's Name" value={employee.fatherName} />
        <RecordItem label="Date of Birth" value={employee.dateOfBirth ? formatDate(employee.dateOfBirth) : null} />
        <RecordItem label="Gender" value={employee.gender} />
        <RecordItem label="Mobile" value={employee.mobile} />
        <RecordItem label="Email" value={employee.email} />
        <RecordItem label="PAN on file" value={employee.panMasked} />
        <RecordItem label="Aadhaar on file" value={employee.aadhaarMasked} />
        <RecordItem label="UAN" value={employee.uanNumber} />
        {employee.drivingLicenceNumber && <RecordItem label="Driving Licence" value={employee.drivingLicenceNumber} />}
      </div>
    </div>
  );
}

/** Reason / remark form for Reject and Ask re-upload — shown under the document (or the selection) it applies to. */
function VerdictForm({
  decision,
  count,
  busy,
  onSubmit,
  onCancel,
}: {
  decision: 'reject' | 'reupload';
  count: number;
  busy: boolean;
  onSubmit: (values: { reasonCode?: string; remark: string }) => void;
  onCancel: () => void;
}) {
  const [reasonCode, setReasonCode] = useState('ILLEGIBLE');
  const [remark, setRemark] = useState('');
  const reject = decision === 'reject';
  const color = reject ? 'var(--color-danger)' : 'var(--color-warning)';
  const ok = remark.trim().length >= 10;
  return (
    <div className="space-y-2 rounded-xl border p-3" style={{ borderColor: color, backgroundColor: `color-mix(in srgb, ${color} 6%, var(--bg-card))` }}>
      <p className="text-sm font-semibold" style={{ color }}>
        {reject ? 'Reject' : 'Ask for a re-upload of'} {count === 1 ? 'this document' : `${count} documents`}
      </p>
      {reject && (
        <select value={reasonCode} onChange={(e) => setReasonCode(e.target.value)} className={fieldClass} style={fieldStyle}>
          {REJECTION_REASONS.map((r) => (
            <option key={r.value} value={r.value}>{r.label}</option>
          ))}
        </select>
      )}
      <textarea
        value={remark}
        onChange={(e) => setRemark(e.target.value)}
        rows={2}
        placeholder={reject ? 'What is wrong with the document (at least 10 characters)' : 'What the employee should send instead (at least 10 characters)'}
        className={fieldClass}
        style={fieldStyle}
      />
      <div className="flex justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={onCancel} disabled={busy}>Cancel</Button>
        <Button
          variant={reject ? 'danger' : 'primary'}
          size="sm"
          loading={busy}
          disabled={!ok}
          onClick={() => onSubmit(reject ? { reasonCode, remark: remark.trim() } : { remark: remark.trim() })}
        >
          {reject ? 'Reject' : 'Send request'}
        </Button>
      </div>
    </div>
  );
}

function DocumentCard({
  doc,
  selectable,
  selected,
  onToggle,
  busy,
  form,
  onVerify,
  onReject,
  onReupload,
  onOpenDetails,
}: {
  doc: QueueDocument;
  selectable: boolean;
  selected: boolean;
  onToggle: () => void;
  busy: boolean;
  form: ReactNode;
  onVerify: () => void;
  onReject: () => void;
  onReupload: () => void;
  onOpenDetails: () => void;
}) {
  const toast = useToast();
  const isImage = doc.mimeType.startsWith('image/');
  const fileUrl = `/api/platform/document/${doc.id}/download`;
  const meta = [
    formatSize(doc.fileSizeBytes),
    `Uploaded ${formatDate(doc.uploadedAt)}`,
    doc.identifierMasked ? `No. ${doc.identifierMasked}` : null,
    doc.expiryDate ? `Expires ${formatDate(doc.expiryDate)}` : null,
  ].filter(Boolean);

  return (
    <div
      className="rounded-xl border p-3 transition"
      style={{ borderColor: selected ? 'var(--primary)' : 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}
    >
      <div className="flex flex-wrap items-start gap-3">
        {selectable && (
          <span className="pt-2.5">
            <Checkbox checked={selected} onChange={onToggle} aria-label={`Select ${doc.documentTypeName}`} />
          </span>
        )}
        <span
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg"
          style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}
        >
          {isImage ? <FileImage className="h-5 w-5" /> : <FileText className="h-5 w-5" />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="truncate text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{doc.documentTypeName}</p>
            <StatusBadge tone={STATUS_TONE[doc.verificationStatus] ?? 'neutral'} dot>
              {STATUS_LABEL[doc.verificationStatus] ?? doc.verificationStatus}
            </StatusBadge>
          </div>
          <p className="mt-0.5 truncate text-xs" style={{ color: 'var(--text-secondary)' }} title={doc.originalFileName}>{doc.originalFileName}</p>
          <p className="mt-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>{meta.join(' · ')}</p>
          {doc.verificationRemark && !isPending(doc) && (
            <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
              <span className="font-semibold">Remark:</span> {doc.verificationRemark}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          <PreviewButton variant="chip" source={fileUrl} title={`${doc.documentTypeName} — ${doc.ownerEmployee?.name ?? ''}`} fileName={doc.originalFileName} />
          <button
            type="button"
            onClick={() => downloadFile(fileUrl, doc.originalFileName).catch((err) => toast.error(err instanceof Error ? err.message : 'Download failed'))}
            className="inline-flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-lg border border-[var(--border-main)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-hover)]"
          >
            <Download size={13} /> Download
          </button>
          <button
            type="button"
            onClick={onOpenDetails}
            title="Full review — details, history and every action"
            aria-label="Open full review"
            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-[var(--text-muted)] transition hover:bg-[var(--primary-light)] hover:text-[var(--primary)]"
          >
            <PanelRightOpen size={15} />
          </button>
        </div>
      </div>
      {isPending(doc) && (
        <div className="mt-3 flex flex-wrap items-center justify-end gap-2 border-t pt-3" style={{ borderColor: 'var(--border-main)' }}>
          <Button variant="secondary" size="xs" disabled={busy} onClick={onReupload} leftIcon={<RotateCcw size={13} />}>Ask re-upload</Button>
          <Button variant="danger" size="xs" disabled={busy} onClick={onReject} leftIcon={<XCircle size={13} />}>Reject</Button>
          <Button variant="success" size="xs" loading={busy} onClick={onVerify} leftIcon={<CheckCircle2 size={13} />}>Verify</Button>
        </div>
      )}
      {form && <div className="mt-3">{form}</div>}
    </div>
  );
}

export default function EmployeeDocumentsModal({
  employeeId,
  fallback,
  hidden,
  onClose,
  onChanged,
  onOpenDetails,
  reloadKey,
}: {
  /** The employee whose documents to show; null closes the popup. */
  employeeId: number | null;
  /** The list row's data, shown while the full set loads. */
  fallback: { employee: EmployeeOnRecord | null; documents: QueueDocument[] } | null;
  /** True while the full review drawer is open on top — the popup steps aside and comes back after. */
  hidden: boolean;
  onClose: () => void;
  /** A verdict was recorded — refresh the queue behind the popup. */
  onChanged: () => void;
  onOpenDetails: (doc: QueueDocument) => void;
  /** Bump to refetch (e.g. after the drawer decided a document). */
  reloadKey: number;
}) {
  const toast = useToast();
  const [data, setData] = useState<{ employee: EmployeeOnRecord | null; documents: QueueDocument[] } | null>(null);
  const [filter, setFilter] = useState<Filter>('pending');
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [busyIds, setBusyIds] = useState<Set<number>>(new Set());
  // Which form is open: a document id, or 'selection' for the selected set.
  const [formFor, setFormFor] = useState<{ target: number | 'selection'; decision: 'reject' | 'reupload' } | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (employeeId == null) return;
    let cancelled = false;
    fetch(`/api/approvals/documents?employeeId=${employeeId}`)
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json.error ?? 'Failed to load documents');
        if (!cancelled) setData(json);
      })
      .catch((err) => {
        if (!cancelled) toast.error(err instanceof Error ? err.message : 'Failed to load documents');
      });
    return () => {
      cancelled = true;
    };
  }, [employeeId, tick, reloadKey, toast]);

  // A different employee starts clean: their own data, pending first, nothing selected.
  const [shownFor, setShownFor] = useState<number | null>(null);
  if (shownFor !== employeeId) {
    setShownFor(employeeId);
    setData(null);
    setFilter('pending');
    setSelected(new Set());
    setFormFor(null);
  }

  const view = data ?? fallback;
  const documents = useMemo(() => view?.documents ?? [], [view]);
  const employee = view?.employee ?? null;
  const counts = Object.fromEntries(FILTERS.map((f) => [f.key, documents.filter(f.match).length])) as Record<Filter, number>;
  // Pending opens by default; with nothing pending, show everything instead of an empty list.
  const activeFilter: Filter = filter === 'pending' && counts.pending === 0 ? 'all' : filter;
  const shown = documents.filter(FILTERS.find((f) => f.key === activeFilter)!.match);
  const pendingShown = shown.filter(isPending);
  const selectedIds = pendingShown.filter((d) => selected.has(d.id)).map((d) => d.id);
  const allSelected = pendingShown.length > 0 && selectedIds.length === pendingShown.length;

  const decide = async (ids: number[], decision: Decision, values: { reasonCode?: string; remark?: string } = {}) => {
    if (ids.length === 0) return;
    setBusyIds((prev) => new Set([...prev, ...ids]));
    try {
      const res = await fetch('/api/approvals/documents/decide', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids, action: decision, ...values }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Update failed');
      const verb = decision === 'verify' ? 'Verified' : decision === 'reject' ? 'Rejected' : 'Asked for a re-upload of';
      if (json.failed > 0) {
        const firstError = (json.results as Array<{ ok: boolean; error?: string }>).find((r) => !r.ok)?.error;
        toast.error(`${verb} ${json.done} of ${json.total}. ${json.failed} could not be updated${firstError ? `: ${firstError}` : ''}.`);
      } else {
        toast.success(`${verb} ${json.done} document${json.done === 1 ? '' : 's'}. The employee has been notified.`);
      }
      setSelected(new Set());
      setFormFor(null);
      setTick((t) => t + 1);
      onChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Update failed');
    } finally {
      setBusyIds((prev) => {
        const next = new Set(prev);
        ids.forEach((id) => next.delete(id));
        return next;
      });
    }
  };

  const toggle = (id: number) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const selectionBusy = selectedIds.some((id) => busyIds.has(id));

  return (
    <OverlayModal
      open={employeeId != null && !hidden}
      onClose={onClose}
      size="5xl"
      title={employee?.name ?? 'Employee documents'}
      subtitle={employee ? [empId(employee), employee.department, employee.designation].filter(Boolean).join(' · ') : undefined}
      footer={
        <div className="flex w-full flex-wrap items-center gap-2">
          <p className="mr-auto text-xs" style={{ color: 'var(--text-muted)' }}>
            {counts.pending > 0 ? `${counts.pending} document${counts.pending === 1 ? '' : 's'} waiting for verification` : 'Nothing waiting for verification'}
          </p>
          {counts.pending > 0 && (
            <Button
              variant="success"
              size="sm"
              leftIcon={<CheckCircle2 size={14} />}
              loading={documents.filter(isPending).some((d) => busyIds.has(d.id))}
              onClick={() => void decide(documents.filter(isPending).map((d) => d.id), 'verify')}
            >
              Verify all pending ({counts.pending})
            </Button>
          )}
          <Button variant="secondary" size="sm" onClick={onClose}>Close</Button>
        </div>
      }
    >
      <div className="space-y-4">
        <EmployeeRecordPanel employee={employee} />

        <div className="flex flex-wrap items-center gap-2">
          {FILTERS.map((f) => {
            const active = f.key === activeFilter;
            return (
              <button
                key={f.key}
                type="button"
                onClick={() => {
                  setFilter(f.key);
                  setFormFor(null);
                }}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition"
                style={{
                  borderColor: active ? 'var(--primary)' : 'var(--border-main)',
                  backgroundColor: active ? 'var(--primary-light)' : 'var(--bg-card)',
                  color: active ? 'var(--primary)' : 'var(--text-secondary)',
                }}
              >
                {f.label}
                <span className="tabular-nums opacity-80">{counts[f.key]}</span>
              </button>
            );
          })}
          {pendingShown.length > 0 && (
            <label className="ml-auto flex cursor-pointer items-center gap-1.5 text-xs" style={{ color: 'var(--text-muted)' }}>
              <Checkbox checked={allSelected} onChange={() => setSelected(allSelected ? new Set() : new Set(pendingShown.map((d) => d.id)))} />
              Select all pending
            </label>
          )}
        </div>

        {selectedIds.length > 0 && (
          <div className="space-y-2 rounded-xl border p-3" style={{ borderColor: 'var(--primary)', backgroundColor: 'var(--primary-light)' }}>
            <div className="flex flex-wrap items-center gap-2">
              <span className="mr-auto text-sm font-semibold" style={{ color: 'var(--primary)' }}>{selectedIds.length} selected</span>
              <Button variant="secondary" size="xs" disabled={selectionBusy} onClick={() => setFormFor({ target: 'selection', decision: 'reupload' })} leftIcon={<RotateCcw size={13} />}>
                Ask re-upload
              </Button>
              <Button variant="danger" size="xs" disabled={selectionBusy} onClick={() => setFormFor({ target: 'selection', decision: 'reject' })} leftIcon={<XCircle size={13} />}>
                Reject
              </Button>
              <Button variant="success" size="xs" loading={selectionBusy} onClick={() => void decide(selectedIds, 'verify')} leftIcon={<CheckCircle2 size={13} />}>
                Verify selected
              </Button>
            </div>
            {formFor?.target === 'selection' && (
              <VerdictForm
                decision={formFor.decision}
                count={selectedIds.length}
                busy={selectionBusy}
                onCancel={() => setFormFor(null)}
                onSubmit={(values) => void decide(selectedIds, formFor.decision, values)}
              />
            )}
          </div>
        )}

        {!view ? (
          <div className="flex min-h-[160px] items-center justify-center">
            <span className="h-6 w-6 animate-spin rounded-full border-2 border-t-transparent" style={{ borderColor: 'var(--primary)', borderTopColor: 'transparent' }} />
          </div>
        ) : shown.length === 0 ? (
          <p className="py-10 text-center text-sm" style={{ color: 'var(--text-muted)' }}>No documents here.</p>
        ) : (
          <div className="space-y-2">
            {shown.map((doc) => (
              <DocumentCard
                key={doc.id}
                doc={doc}
                selectable={isPending(doc)}
                selected={selected.has(doc.id)}
                onToggle={() => toggle(doc.id)}
                busy={busyIds.has(doc.id)}
                onVerify={() => void decide([doc.id], 'verify')}
                onReject={() => setFormFor({ target: doc.id, decision: 'reject' })}
                onReupload={() => setFormFor({ target: doc.id, decision: 'reupload' })}
                onOpenDetails={() => onOpenDetails(doc)}
                form={
                  formFor?.target === doc.id ? (
                    <VerdictForm
                      decision={formFor.decision}
                      count={1}
                      busy={busyIds.has(doc.id)}
                      onCancel={() => setFormFor(null)}
                      onSubmit={(values) => void decide([doc.id], formFor.decision, values)}
                    />
                  ) : null
                }
              />
            ))}
          </div>
        )}
      </div>
    </OverlayModal>
  );
}
