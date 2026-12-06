'use client';

/**
 * Unified Approvals — one request's details, with Approve / Reject going to
 * the module's own endpoint (src/lib/approvalsHub/sources.ts). View-only
 * modules get "Open in module" instead.
 */

import { useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, ExternalLink, XCircle } from 'lucide-react';
import { OverlayModal } from '@/components/ui';
import { runCall, type HubRow, type HubSource } from '@/lib/approvalsHub/sources';

type Props = {
  row: HubRow | null;
  source: HubSource | null;
  department?: string;
  onClose: () => void;
  onDone: (row: HubRow, outcome: 'approved' | 'rejected') => void;
};

const submitted = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' })
    : '—';

export function ApprovalDetailModal({ row, source, department, onClose, onDone }: Props) {
  const [remarks, setRemarks] = useState('');
  const [busy, setBusy] = useState<'approve' | 'reject' | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!row || !source) return null;
  const actions = source.actions;
  const minReason = actions?.minReason ?? 1;

  const close = () => {
    setRemarks('');
    setError(null);
    onClose();
  };

  const act = async (kind: 'approve' | 'reject') => {
    if (!actions) return;
    if (kind === 'reject' && remarks.trim().length < minReason) {
      setError(minReason > 1 ? `Give a reason of at least ${minReason} characters to reject.` : 'Give a reason to reject.');
      return;
    }
    setBusy(kind);
    setError(null);
    try {
      await runCall(kind === 'approve' ? actions.approve(row) : actions.reject(row, remarks.trim()));
      setRemarks('');
      onDone(row, kind === 'approve' ? 'approved' : 'rejected');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed');
    } finally {
      setBusy(null);
    }
  };

  const initials = row.employeeName
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('');

  return (
    <OverlayModal
      open
      onClose={close}
      size="lg"
      title="Approval Request Details"
      headerAction={
        <div className="flex items-center gap-2">
          <span className="rounded-full px-2.5 py-0.5 text-xs font-semibold" style={{ background: 'var(--primary-light)', color: 'var(--primary)' }}>
            {source.module}
          </span>
          <span className="rounded-full px-2.5 py-0.5 text-xs font-semibold" style={{ background: 'var(--color-warning-bg)', color: 'var(--color-warning)' }}>
            {row.stage}
          </span>
        </div>
      }
      footer={
        actions ? (
          <div className="flex w-full flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => act('reject')}
              disabled={busy !== null}
              className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
              style={{ background: 'var(--color-danger)' }}
            >
              <XCircle size={16} aria-hidden="true" />
              {busy === 'reject' ? 'Rejecting…' : 'Reject Request'}
            </button>
            <button
              type="button"
              onClick={() => act('approve')}
              disabled={busy !== null}
              className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
              style={{ background: 'var(--color-success)' }}
            >
              <CheckCircle2 size={16} aria-hidden="true" />
              {busy === 'approve' ? 'Approving…' : 'Approve Request'}
            </button>
          </div>
        ) : (
          <div className="flex w-full justify-end">
            <Link
              href={`${source.href}?open=${row.id}`}
              className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-semibold text-white"
              style={{ background: 'var(--primary)' }}
            >
              Open in {source.module} <ExternalLink size={14} aria-hidden="true" />
            </Link>
          </div>
        )
      }
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className="flex h-11 w-11 items-center justify-center rounded-full text-sm font-bold text-white"
              style={{ background: 'var(--color-success)' }}
              aria-hidden="true"
            >
              {initials || '—'}
            </div>
            <div>
              <div className="font-semibold" style={{ color: 'var(--text-primary)' }}>{row.employeeName}</div>
              <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                {[row.employeeCode, department].filter(Boolean).join(' · ')}
              </div>
            </div>
          </div>
          <div className="text-right text-xs" style={{ color: 'var(--text-muted)' }}>
            Submitted on
            <div className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{submitted(row.submittedAt)}</div>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-[1fr_220px]">
          <div>
            <div className="mb-2 text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>Request breakdown</div>
            <p className="mb-3 text-sm" style={{ color: 'var(--text-secondary)' }}>{row.summary}</p>
            <div className="grid grid-cols-2 gap-2">
              {row.facts.map((f) => (
                <div key={f.label} className="rounded-lg border px-3 py-2" style={{ borderColor: 'var(--border)', background: 'var(--bg-subtle)' }}>
                  <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{f.label}</div>
                  <div className="text-sm font-semibold break-words" style={{ color: 'var(--text-primary)' }}>{f.value}</div>
                </div>
              ))}
            </div>
          </div>
          <div className="rounded-xl border p-3" style={{ borderColor: 'var(--border)', background: 'var(--bg-subtle)' }}>
            <div className="mb-2 text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>Approval workflow</div>
            <ol className="space-y-3 text-sm">
              <li className="flex gap-2">
                <CheckCircle2 size={16} className="mt-0.5 shrink-0" style={{ color: 'var(--color-success)' }} aria-hidden="true" />
                <div>
                  <div className="font-medium" style={{ color: 'var(--text-primary)' }}>Submitted</div>
                  <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{submitted(row.submittedAt)}</div>
                </div>
              </li>
              <li className="flex gap-2">
                <span className="mt-1 h-3 w-3 shrink-0 rounded-full border-2" style={{ borderColor: 'var(--color-warning)' }} aria-hidden="true" />
                <div>
                  <div className="font-medium" style={{ color: 'var(--text-primary)' }}>{row.stage}</div>
                  <div className="text-xs" style={{ color: 'var(--text-muted)' }}>Awaiting your approval</div>
                </div>
              </li>
            </ol>
          </div>
        </div>

        {actions && (
          <div>
            <label htmlFor="hub-remarks" className="mb-1 block text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
              Reason (for rejecting)
            </label>
            <textarea
              id="hub-remarks"
              className="form-control min-h-[80px] w-full"
              placeholder={minReason > 1 ? `Reason, needed to reject (at least ${minReason} characters)` : 'Reason, needed to reject'}
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
            />
            <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
              Goes through the {source.module} approval rules and notifies the employee as usual.
            </p>
          </div>
        )}
        {error && (
          <div className="rounded-lg px-3 py-2 text-sm" role="alert" style={{ background: 'var(--color-danger-bg)', color: 'var(--color-danger)' }}>
            {error}
          </div>
        )}
      </div>
    </OverlayModal>
  );
}
