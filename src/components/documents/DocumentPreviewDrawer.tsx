'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, Download, ExternalLink, FileImage, FileText, FileWarning, History, RotateCcw, X, XCircle } from 'lucide-react';
import { Button, StatusBadge } from '@/components/ui';
import { formatDate } from '@/lib/format-date';
import { downloadFile } from '@/lib/downloadUrl';
import { empId } from '@/lib/employeeId';
import { HR_MANAGER_ROLE_CODES } from '@/lib/platform/document/rules';
import { BUSINESS_CATEGORY_LABELS, type DocumentBusinessCategory } from '@/lib/platform/document/categories';
import { REJECTION_REASONS, STATUS_LABEL, STATUS_TONE, readApiError, type PlatformDocument } from './types';

interface Props {
  doc: PlatformDocument | null;
  onClose: () => void;
  onChanged: () => void;
  onViewHistory: (doc: PlatformDocument) => void;
  /** Extra panel above the file details — e.g. the employee on record that Approvals › Document Verification compares against. */
  aside?: ReactNode;
}

const fieldClass = 'w-full rounded-lg border px-3 py-2 text-sm';
const fieldStyle = { backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-main)', color: 'var(--text-primary)' };

function formatSize(bytes: number) {
  if (!bytes) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="text-[11px] font-medium uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>{label}</p>
      <p className="mt-0.5 truncate text-sm" style={{ color: 'var(--text-primary)' }}>{children}</p>
    </div>
  );
}

/** Reject / resubmission / revoke form — a tinted panel above the footer. */
function ActionPanel({ tone, title, hint, children }: { tone: 'danger' | 'warning'; title: string; hint?: string; children: ReactNode }) {
  const color = tone === 'danger' ? 'var(--color-danger)' : 'var(--color-warning)';
  return (
    <div className="space-y-2 rounded-xl border p-4" style={{ borderColor: color, backgroundColor: `color-mix(in srgb, ${color} 6%, var(--bg-card))` }}>
      <p className="text-sm font-semibold" style={{ color }}>{title}</p>
      {hint && <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{hint}</p>}
      {children}
    </div>
  );
}

export default function DocumentPreviewDrawer({ doc, onClose, onChanged, onViewHistory, aside }: Props) {
  const [isHr, setIsHr] = useState(false);
  const [userId, setUserId] = useState<number | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [resubmitOpen, setResubmitOpen] = useState(false);
  const [reasonCode, setReasonCode] = useState('ILLEGIBLE');
  const [remark, setRemark] = useState('');
  const [revokeOpen, setRevokeOpen] = useState(false);
  const [revokeReason, setRevokeReason] = useState('');
  const [employeeId, setEmployeeId] = useState<number | null>(null);
  const [mayVerify, setMayVerify] = useState(false);

  useEffect(() => {
    fetch('/api/auth/me')
      .then((r) => r.json())
      .then((me) => {
        setIsHr(!!me.roleCode && HR_MANAGER_ROLE_CODES.includes(me.roleCode));
        setUserId(typeof me.userId === 'number' ? me.userId : null);
        setEmployeeId(typeof me.employeeId === 'number' ? me.employeeId : null);
      })
      .catch(() => undefined);
  }, []);

  // The server decides who may verify: the verify permission, plus the approvers set on Masters > Approval Chain.
  const docId = doc?.id ?? null;
  useEffect(() => {
    setMayVerify(false);
    setRejectOpen(false);
    setResubmitOpen(false);
    setRevokeOpen(false);
    setActionError(null);
    if (!docId) return;
    fetch(`/api/platform/document/${docId}/can-verify`)
      .then((r) => (r.ok ? r.json() : { canVerify: false }))
      .then((j) => setMayVerify(!!j.canVerify))
      .catch(() => setMayVerify(false));
  }, [docId]);

  useEffect(() => {
    if (!doc) {
      setPreviewUrl(null);
      return;
    }
    let objectUrl: string | null = null;
    setPreviewUrl(null);
    setPreviewError(null);
    fetch(`/api/platform/document/${doc.id}/download`)
      .then(async (res) => {
        if (!res.ok) throw new Error(await readApiError(res));
        const blob = await res.blob();
        objectUrl = URL.createObjectURL(blob);
        setPreviewUrl(objectUrl);
      })
      .catch((err) => {
        setPreviewUrl(null);
        setPreviewError(err instanceof Error ? err.message : 'Could not load file');
      });
    return () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [doc]);

  useEffect(() => {
    if (!doc) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [doc, onClose]);

  if (!doc) return null;

  const canVerify = mayVerify && userId !== doc.uploadedByUserId;
  const canWithdraw =
    doc.verificationStatus === 'Uploaded' &&
    (employeeId != null && doc.ownerEntityType === 'EMPLOYEE' && employeeId === doc.ownerEntityId);
  const canRevoke = isHr && doc.verificationStatus === 'Verified';
  const cat = doc.businessCategory as DocumentBusinessCategory;
  const reviewable = canVerify && (doc.verificationStatus === 'Uploaded' || doc.verificationStatus === 'UnderVerification');
  const isImage = doc.mimeType.startsWith('image/');
  const isPdf = doc.mimeType === 'application/pdf';
  const formOpen = rejectOpen || resubmitOpen || revokeOpen;

  /** Verify, reject or ask for a resubmission in one click: a document still "Uploaded" is claimed first. */
  async function actOnReview(path: string, body?: unknown) {
    if (doc && doc.verificationStatus === 'Uploaded') {
      setBusy(true);
      setActionError(null);
      const claim = await fetch(`/api/platform/document/${doc.id}/claim`, { method: 'POST' }).catch(() => null);
      setBusy(false);
      if (!claim?.ok) {
        setActionError(claim ? await readApiError(claim) : 'Could not start the review');
        return;
      }
    }
    await postAction(path, body);
  }

  async function postAction(path: string, body?: unknown) {
    setBusy(true);
    setActionError(null);
    try {
      const res = await fetch(path, {
        method: 'POST',
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      if (!res.ok) throw new Error(await readApiError(res));
      setRejectOpen(false);
      setResubmitOpen(false);
      onChanged();
      onClose();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setBusy(false);
    }
  }

  const download = () => {
    setActionError(null);
    // downloadFile, not a navigation: a 403/404 must show as a message here, not replace the page with raw JSON.
    downloadFile(`/api/platform/document/${doc.id}/download`, doc.originalFileName).catch((err) =>
      setActionError(err instanceof Error ? err.message : 'Download failed')
    );
  };

  const remarkLong = remark.trim().length >= 10;

  // Rendered on <body> (like OverlayModal) so the top bar and the assistant can't sit on top of it.
  return createPortal(
    <div className="fixed inset-0 z-[60] flex justify-end backdrop-blur-[2px]" style={{ backgroundColor: 'rgba(15,23,42,0.4)' }} onClick={onClose}>
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={doc.documentTypeName}
        className="flex h-full w-full max-w-2xl flex-col shadow-2xl"
        style={{ backgroundColor: 'var(--bg-main, var(--bg-card))', borderLeft: '1px solid var(--border-main)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex items-start gap-3 border-b px-5 py-4" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl" style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}>
            {isImage ? <FileImage className="h-5 w-5" /> : <FileText className="h-5 w-5" />}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--primary)' }}>
              {BUSINESS_CATEGORY_LABELS[cat] ?? doc.businessCategory}
            </p>
            <h2 className="truncate text-lg font-semibold leading-tight" style={{ color: 'var(--text-primary)' }}>{doc.documentTypeName}</h2>
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <StatusBadge tone={STATUS_TONE[doc.verificationStatus] ?? 'neutral'} dot>
                {STATUS_LABEL[doc.verificationStatus] ?? doc.verificationStatus}
              </StatusBadge>
              {doc.ownerEmployee && (
                <span className="rounded-full px-2 py-0.5 text-xs font-medium" style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-primary)' }}>
                  {empId(doc.ownerEmployee)} · {doc.ownerEmployee.name}
                </span>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            title="Close (Esc)"
            className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full transition hover:opacity-80"
            style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' }}
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {aside}
          <div className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-xl border p-4 sm:grid-cols-3" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
            <Detail label="Reference">{doc.documentRef}</Detail>
            <Detail label="Version">v{doc.versionNo}</Detail>
            <Detail label="Uploaded">{formatDate(doc.uploadedAt)}</Detail>
            <Detail label="File">
              <span title={doc.originalFileName}>{doc.originalFileName}</span>
            </Detail>
            <Detail label="Size">{formatSize(doc.fileSizeBytes)}</Detail>
            <Detail label="Expires">{doc.expiryDate ? formatDate(doc.expiryDate) : '—'}</Detail>
            {doc.identifierMasked && <Detail label="Number">{doc.identifierMasked}</Detail>}
          </div>

          {doc.verificationRemark && (
            <div className="rounded-xl border px-4 py-3 text-sm" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)', color: 'var(--text-primary)' }}>
              <span className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>Remark · </span>
              {doc.verificationRemark}
            </div>
          )}

          <div className="overflow-hidden rounded-xl border" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
            <div className="flex items-center gap-2 border-b px-3 py-2" style={{ borderColor: 'var(--border-main)' }}>
              <span className="min-w-0 flex-1 truncate text-xs font-medium" style={{ color: 'var(--text-muted)' }}>Preview</span>
              {previewUrl && (
                <a href={previewUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-medium hover:underline" style={{ color: 'var(--primary)' }}>
                  <ExternalLink className="h-3.5 w-3.5" /> Open in new tab
                </a>
              )}
            </div>
            <div className="flex min-h-[320px] items-center justify-center" style={{ backgroundColor: 'var(--bg-subtle)' }}>
              {previewError && (
                <div className="flex max-w-xs flex-col items-center gap-2 p-6 text-center">
                  <FileWarning className="h-8 w-8" style={{ color: 'var(--color-danger)' }} />
                  <p className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Preview unavailable</p>
                  <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                    {previewError}. The file may not be stored on this server — try Download, or ask the owner to upload it again.
                  </p>
                </div>
              )}
              {!previewError && !previewUrl && (
                <div className="flex flex-col items-center gap-2 p-6">
                  <span className="h-6 w-6 animate-spin rounded-full border-2 border-t-transparent" style={{ borderColor: 'var(--primary)', borderTopColor: 'transparent' }} />
                  <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Loading preview…</p>
                </div>
              )}
              {previewUrl && isImage && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={previewUrl} alt={doc.originalFileName} className="max-h-[520px] w-full object-contain" />
              )}
              {previewUrl && isPdf && <iframe title={doc.originalFileName} src={previewUrl} className="h-[520px] w-full" />}
              {previewUrl && !isImage && !isPdf && (
                <div className="flex flex-col items-center gap-2 p-6 text-center">
                  <FileText className="h-8 w-8" style={{ color: 'var(--text-muted)' }} />
                  <p className="text-sm" style={{ color: 'var(--text-muted)' }}>No preview for this file type — download it to view.</p>
                </div>
              )}
            </div>
          </div>
        </div>

        {(formOpen || actionError) && (
          <div className="space-y-3 border-t px-5 py-3" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
            {actionError && <p className="text-sm" style={{ color: 'var(--color-danger)' }}>{actionError}</p>}

            {rejectOpen && (
              <ActionPanel tone="danger" title="Reject document" hint="Records a rejection reason against this file. To ask for a better copy without rejecting it, use Request resubmission instead.">
                <select value={reasonCode} onChange={(e) => setReasonCode(e.target.value)} className={fieldClass} style={fieldStyle}>
                  {REJECTION_REASONS.map((r) => (
                    <option key={r.value} value={r.value}>{r.label}</option>
                  ))}
                </select>
                <textarea value={remark} onChange={(e) => setRemark(e.target.value)} placeholder="Remark (at least 10 characters)" rows={3} className={fieldClass} style={fieldStyle} />
                <div className="flex justify-end gap-2">
                  <Button size="sm" variant="secondary" onClick={() => setRejectOpen(false)}>Cancel</Button>
                  <Button size="sm" variant="danger" loading={busy} disabled={!remarkLong} onClick={() => actOnReview(`/api/platform/document/${doc.id}/reject`, { reasonCode, remark })}>
                    Reject document
                  </Button>
                </div>
              </ActionPanel>
            )}

            {resubmitOpen && (
              <ActionPanel tone="warning" title="Request resubmission" hint="No rejection reason is recorded — the owner is simply asked to upload a fresh copy.">
                <textarea value={remark} onChange={(e) => setRemark(e.target.value)} placeholder="What should the owner send instead? (at least 10 characters)" rows={3} className={fieldClass} style={fieldStyle} />
                <div className="flex justify-end gap-2">
                  <Button size="sm" variant="secondary" onClick={() => setResubmitOpen(false)}>Cancel</Button>
                  <Button size="sm" variant="primary" loading={busy} disabled={!remarkLong} onClick={() => actOnReview(`/api/platform/document/${doc.id}/request-resubmission`, { remark })}>
                    Send request
                  </Button>
                </div>
              </ActionPanel>
            )}

            {revokeOpen && (
              <ActionPanel tone="danger" title="Revoke verification">
                <textarea value={revokeReason} onChange={(e) => setRevokeReason(e.target.value)} placeholder="Reason (required)" rows={3} className={fieldClass} style={fieldStyle} />
                <div className="flex justify-end gap-2">
                  <Button size="sm" variant="secondary" onClick={() => setRevokeOpen(false)}>Cancel</Button>
                  <Button size="sm" variant="danger" loading={busy} disabled={!revokeReason.trim()} onClick={() => postAction(`/api/platform/document/${doc.id}/revoke`, { reason: revokeReason })}>
                    Revoke
                  </Button>
                </div>
              </ActionPanel>
            )}
          </div>
        )}

        <footer className="flex flex-wrap items-center gap-2 border-t px-5 py-3" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
          <Button size="sm" variant="secondary" leftIcon={<Download className="h-4 w-4" />} onClick={download}>Download</Button>
          <Button size="sm" variant="secondary" leftIcon={<History className="h-4 w-4" />} onClick={() => onViewHistory(doc)}>History</Button>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {reviewable && (
              <>
                <Button size="sm" variant="secondary" leftIcon={<RotateCcw className="h-4 w-4" />} onClick={() => { setRejectOpen(false); setResubmitOpen(true); }}>
                  Resubmission
                </Button>
                <Button size="sm" variant="danger" leftIcon={<XCircle className="h-4 w-4" />} onClick={() => { setResubmitOpen(false); setRejectOpen(true); }}>
                  Reject
                </Button>
                <Button size="md" variant="success" leftIcon={<CheckCircle2 className="h-4 w-4" />} loading={busy} onClick={() => actOnReview(`/api/platform/document/${doc.id}/verify`, { remark: 'Verified' })}>
                  Verify
                </Button>
              </>
            )}
            {canVerify && doc.verificationStatus === 'Rejected' && (
              <Button size="sm" variant="secondary" leftIcon={<RotateCcw className="h-4 w-4" />} onClick={() => setResubmitOpen(true)}>Request resubmission</Button>
            )}
            {canWithdraw && (
              <Button size="sm" variant="secondary" loading={busy} onClick={() => postAction(`/api/platform/document/${doc.id}/withdraw`)}>Withdraw</Button>
            )}
            {canRevoke && (
              <Button size="sm" variant="danger" onClick={() => setRevokeOpen(true)}>Revoke</Button>
            )}
          </div>
        </footer>
      </aside>
    </div>,
    document.body,
  );
}
