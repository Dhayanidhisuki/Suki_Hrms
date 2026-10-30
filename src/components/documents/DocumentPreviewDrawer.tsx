'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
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
}

export default function DocumentPreviewDrawer({ doc, onClose, onChanged, onViewHistory }: Props) {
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

  if (!doc) return null;

  const canVerify = mayVerify && userId !== doc.uploadedByUserId;
  const canWithdraw =
    doc.verificationStatus === 'Uploaded' &&
    (employeeId != null && doc.ownerEntityType === 'EMPLOYEE' && employeeId === doc.ownerEntityId);
  const canRevoke = isHr && doc.verificationStatus === 'Verified';
  const cat = doc.businessCategory as DocumentBusinessCategory;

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

  // Rendered on <body> (like OverlayModal) so the top bar and the assistant can't sit on top of it.
  return createPortal(
    <div className="fixed inset-0 z-[60] flex justify-end" style={{ backgroundColor: 'rgba(0,0,0,0.35)' }} onClick={onClose}>
      <aside
        className="flex h-full w-full max-w-xl flex-col shadow-2xl"
        style={{ backgroundColor: 'var(--bg-card)', borderLeft: '1px solid var(--border-main)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex items-start justify-between gap-3 border-b px-5 py-4" style={{ borderColor: 'var(--border-main)' }}>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--primary)' }}>
              {BUSINESS_CATEGORY_LABELS[cat] ?? doc.businessCategory}
            </p>
            <h2 className="mt-1 text-lg font-semibold" style={{ color: 'var(--text-primary)' }}>{doc.documentTypeName}</h2>
            <p className="mt-1 text-sm" style={{ color: 'var(--text-muted)' }}>
              {doc.documentRef} · v{doc.versionNo}
              {doc.ownerEmployee ? ` · ${empId(doc.ownerEmployee)} ${doc.ownerEmployee.name}` : ''}
            </p>
          </div>
          <button type="button" onClick={onClose} className="text-sm" style={{ color: 'var(--text-muted)' }}>Close</button>
        </header>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge tone={STATUS_TONE[doc.verificationStatus] ?? 'neutral'} dot>
              {STATUS_LABEL[doc.verificationStatus] ?? doc.verificationStatus}
            </StatusBadge>
            <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Uploaded {formatDate(doc.uploadedAt)}
              {doc.expiryDate ? ` · Expires ${formatDate(doc.expiryDate)}` : ''}
            </span>
          </div>
          {doc.verificationRemark && (
            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>{doc.verificationRemark}</p>
          )}

          <div className="overflow-hidden rounded-lg border" style={{ borderColor: 'var(--border-main)', minHeight: 280 }}>
            {previewError && <p className="p-4 text-sm" style={{ color: 'var(--color-danger)' }}>{previewError}</p>}
            {!previewError && !previewUrl && <p className="p-4 text-sm" style={{ color: 'var(--text-muted)' }}>Loading preview…</p>}
            {previewUrl && doc.mimeType.startsWith('image/') && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={previewUrl} alt={doc.originalFileName} className="max-h-[420px] w-full object-contain" />
            )}
            {previewUrl && doc.mimeType === 'application/pdf' && (
              <iframe title={doc.originalFileName} src={previewUrl} className="h-[420px] w-full" />
            )}
            {previewUrl && !doc.mimeType.startsWith('image/') && doc.mimeType !== 'application/pdf' && (
              <p className="p-4 text-sm" style={{ color: 'var(--text-muted)' }}>Preview not available for this file type. Download instead.</p>
            )}
          </div>

          {actionError && <p className="text-sm" style={{ color: 'var(--color-danger)' }}>{actionError}</p>}

          {rejectOpen && (
            <div className="space-y-2 rounded-lg border p-3" style={{ borderColor: 'var(--border-main)' }}>
              <p className="text-sm font-medium">Reject document</p>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Records a rejection reason against this file. To ask for a better copy
                without rejecting it, use Request resubmission instead.
              </p>
              <select
                value={reasonCode}
                onChange={(e) => setReasonCode(e.target.value)}
                className="w-full rounded-lg border px-3 py-2 text-sm"
                style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}
              >
                {REJECTION_REASONS.map((r) => (
                  <option key={r.value} value={r.value}>{r.label}</option>
                ))}
              </select>
              <textarea
                value={remark}
                onChange={(e) => setRemark(e.target.value)}
                placeholder="Remark (at least 10 characters)"
                rows={3}
                className="w-full rounded-lg border px-3 py-2 text-sm"
                style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}
              />
              <div className="flex justify-end gap-2">
                <Button size="sm" variant="secondary" onClick={() => setRejectOpen(false)}>Cancel</Button>
                <Button size="sm" variant="danger" loading={busy} onClick={() => actOnReview(`/api/platform/document/${doc.id}/reject`, { reasonCode, remark })}>
                  Reject
                </Button>
              </div>
            </div>
          )}

          {resubmitOpen && (
            <div className="space-y-2 rounded-lg border p-3" style={{ borderColor: 'var(--border-main)' }}>
              <p className="text-sm font-medium">Request resubmission</p>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                No rejection reason is recorded — the owner is simply asked to upload a
                fresh copy.
              </p>
              <textarea
                value={remark}
                onChange={(e) => setRemark(e.target.value)}
                placeholder="What should the owner send instead? (at least 10 characters)"
                rows={3}
                className="w-full rounded-lg border px-3 py-2 text-sm"
                style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}
              />
              <div className="flex justify-end gap-2">
                <Button size="sm" variant="secondary" onClick={() => setResubmitOpen(false)}>Cancel</Button>
                <Button
                  size="sm"
                  variant="primary"
                  loading={busy}
                  onClick={() => actOnReview(`/api/platform/document/${doc.id}/request-resubmission`, { remark })}
                >
                  Request resubmission
                </Button>
              </div>
            </div>
          )}

          {revokeOpen && (
            <div className="space-y-2 rounded-lg border p-3" style={{ borderColor: 'var(--border-main)' }}>
              <p className="text-sm font-medium">Revoke verification</p>
              <textarea
                value={revokeReason}
                onChange={(e) => setRevokeReason(e.target.value)}
                placeholder="Reason (required)"
                rows={3}
                className="w-full rounded-lg border px-3 py-2 text-sm"
                style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}
              />
              <div className="flex justify-end gap-2">
                <Button size="sm" variant="secondary" onClick={() => setRevokeOpen(false)}>Cancel</Button>
                <Button size="sm" variant="danger" loading={busy} onClick={() => postAction(`/api/platform/document/${doc.id}/revoke`, { reason: revokeReason })}>
                  Revoke
                </Button>
              </div>
            </div>
          )}
        </div>

        <footer className="flex flex-wrap gap-2 border-t px-5 py-3" style={{ borderColor: 'var(--border-main)' }}>
          {/* downloadFile, not a navigation: a 403/404 must show as a message here, not replace the page with raw JSON. */}
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setActionError(null);
              downloadFile(`/api/platform/document/${doc.id}/download`, doc.originalFileName).catch((err) =>
                setActionError(err instanceof Error ? err.message : 'Download failed')
              );
            }}
          >
            Download
          </Button>
          <Button size="sm" variant="secondary" onClick={() => onViewHistory(doc)}>Version history</Button>
          {canVerify && (doc.verificationStatus === 'Uploaded' || doc.verificationStatus === 'UnderVerification') && (
            <>
              <Button size="sm" variant="success" loading={busy} onClick={() => actOnReview(`/api/platform/document/${doc.id}/verify`, { remark: 'Verified' })}>Verify</Button>
              <Button size="sm" variant="secondary" onClick={() => setResubmitOpen(true)}>Request resubmission</Button>
              <Button size="sm" variant="danger" onClick={() => setRejectOpen(true)}>Reject</Button>
            </>
          )}
          {canVerify && doc.verificationStatus === 'Rejected' && (
            <Button size="sm" variant="secondary" onClick={() => setResubmitOpen(true)}>Request resubmission</Button>
          )}
          {canWithdraw && (
            <Button size="sm" variant="secondary" loading={busy} onClick={() => postAction(`/api/platform/document/${doc.id}/withdraw`)}>Withdraw</Button>
          )}
          {canRevoke && (
            <Button size="sm" variant="danger" onClick={() => setRevokeOpen(true)}>Revoke</Button>
          )}
        </footer>
      </aside>
    </div>,
    document.body,
  );
}
