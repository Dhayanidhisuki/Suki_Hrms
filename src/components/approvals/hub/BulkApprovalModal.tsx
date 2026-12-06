'use client';

/**
 * Unified Approvals — confirm and run a bulk Approve / Reject. Each request is
 * sent to its own module's endpoint one at a time; failures are listed and
 * stay selected so they can be retried or handled on the module page.
 */

import { useMemo, useState } from 'react';
import { CheckCheck, X } from 'lucide-react';
import { OverlayModal } from '@/components/ui';
import { formatInr, runCall, sourceById, type HubRow } from '@/lib/approvalsHub/sources';

type Props = {
  open: boolean;
  rows: HubRow[];
  onRemove: (key: string) => void;
  onClose: () => void;
  /** Called after the run with the keys that went through. */
  onDone: (doneKeys: string[], mode: 'approve' | 'reject') => void;
};

export function BulkApprovalModal({ open, rows, onRemove, onClose, onDone }: Props) {
  const [mode, setMode] = useState<'approve' | 'reject'>('approve');
  const [remarks, setRemarks] = useState('');
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [failures, setFailures] = useState<{ key: string; error: string }[]>([]);

  const modules = useMemo(() => new Set(rows.map((r) => r.sourceId)).size, [rows]);
  const total = useMemo(() => rows.reduce((s, r) => s + (r.amount ?? 0), 0), [rows]);
  const minReason = useMemo(() => Math.max(1, ...rows.map((r) => sourceById.get(r.sourceId)?.actions?.minReason ?? 1)), [rows]);

  if (!open) return null;

  const run = async () => {
    if (mode === 'reject' && remarks.trim().length < minReason) {
      setFailures([{ key: '', error: minReason > 1 ? `Give a reason of at least ${minReason} characters to reject.` : 'Give a reason to reject.' }]);
      return;
    }
    setRunning(true);
    setFailures([]);
    setProgress(0);
    const done: string[] = [];
    const failed: { key: string; error: string }[] = [];
    for (const row of rows) {
      const actions = sourceById.get(row.sourceId)?.actions;
      try {
        if (!actions) throw new Error('Approve this one on its own page');
        await runCall(mode === 'approve' ? actions.approve(row) : actions.reject(row, remarks.trim()));
        done.push(row.key);
      } catch (err) {
        failed.push({ key: row.key, error: err instanceof Error ? err.message : 'Failed' });
      }
      setProgress((p) => p + 1);
    }
    setRunning(false);
    setFailures(failed);
    onDone(done, mode);
    if (failed.length === 0) {
      setRemarks('');
      onClose();
    }
  };

  const failedBy = new Map(failures.map((f) => [f.key, f.error]));
  const general = failures.find((f) => f.key === '');

  return (
    <OverlayModal
      open
      onClose={running ? () => undefined : onClose}
      size="lg"
      title={mode === 'approve' ? 'Confirm Bulk Approval' : 'Confirm Bulk Rejection'}
      subtitle="Review the selected requests before you act on this batch."
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
            {running ? `Working… ${progress} of ${rows.length}` : 'Each request follows its own module’s rules and notifications.'}
          </span>
          <div className="flex gap-2">
            <button type="button" className="rounded-lg border px-4 py-2 text-sm font-semibold" style={{ borderColor: 'var(--border)' }} onClick={onClose} disabled={running}>
              Cancel
            </button>
            <button
              type="button"
              onClick={run}
              disabled={running || rows.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
              style={{ background: mode === 'approve' ? 'var(--color-success)' : 'var(--color-danger)' }}
            >
              <CheckCheck size={16} aria-hidden="true" />
              {mode === 'approve' ? 'Confirm Bulk Approval' : 'Confirm Bulk Rejection'} ({rows.length})
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>Bulk action</span>
          <div className="inline-flex rounded-full border p-0.5" style={{ borderColor: 'var(--border)' }} role="tablist" aria-label="Bulk action">
            {(['approve', 'reject'] as const).map((m) => (
              <button
                key={m}
                type="button"
                role="tab"
                aria-selected={mode === m}
                disabled={running}
                onClick={() => {
                  setMode(m);
                  setFailures([]);
                }}
                className="rounded-full px-3 py-1 text-xs font-semibold"
                style={
                  mode === m
                    ? { background: m === 'approve' ? 'var(--color-success)' : 'var(--color-danger)', color: '#fff' }
                    : { color: 'var(--text-secondary)' }
                }
              >
                {m === 'approve' ? 'Approve Selected' : 'Reject Selected'}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3">
          {[
            { label: 'Selected requests', value: `${rows.length}`, bg: 'var(--color-success-bg)' },
            { label: 'Modules included', value: `${modules}`, bg: 'var(--color-info-bg)' },
            { label: 'Total value', value: total > 0 ? formatInr(total) : '—', bg: 'var(--color-success-bg)' },
          ].map((t) => (
            <div key={t.label} className="rounded-xl px-3 py-2.5" style={{ background: t.bg }}>
              <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>{t.label}</div>
              <div className="text-xl font-bold" style={{ color: 'var(--text-primary)' }}>{t.value}</div>
            </div>
          ))}
        </div>

        <div>
          <div className="mb-1 flex justify-between text-xs" style={{ color: 'var(--text-muted)' }}>
            <span className="font-semibold uppercase tracking-wide">Requests in queue</span>
            <span>Remove any item to leave it out of this batch</span>
          </div>
          <ul className="max-h-64 divide-y overflow-y-auto rounded-xl border" style={{ borderColor: 'var(--border)' }}>
            {rows.map((r) => {
              const err = failedBy.get(r.key);
              return (
                <li key={r.key} className="flex items-center gap-3 px-3 py-2 text-sm" style={{ borderColor: 'var(--border)' }}>
                  <span className="w-16 shrink-0 text-xs" style={{ color: 'var(--text-muted)' }}>{r.employeeCode}</span>
                  <div className="min-w-0 flex-1">
                    <span className="font-medium" style={{ color: 'var(--text-primary)' }}>{r.employeeName}</span>{' '}
                    <span className="ml-1 rounded-full px-2 py-0.5 text-xs" style={{ background: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}>
                      {sourceById.get(r.sourceId)?.module}
                    </span>
                    {err && <div className="text-xs" style={{ color: 'var(--color-danger)' }}>{err}</div>}
                  </div>
                  <span className="shrink-0 font-semibold" style={{ color: 'var(--text-primary)' }}>{r.amountText}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${r.employeeName}`}
                    disabled={running}
                    onClick={() => onRemove(r.key)}
                    className="rounded p-1 hover:bg-[var(--bg-hover)]"
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
        </div>

        {mode === 'reject' && (
        <div>
          <label htmlFor="bulk-remarks" className="mb-1 block text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
            Reason for rejecting (sent with every rejection)
          </label>
          <textarea
            id="bulk-remarks"
            className="form-control min-h-[70px] w-full"
            placeholder={minReason > 1 ? `At least ${minReason} characters` : 'Reason'}
            value={remarks}
            disabled={running}
            onChange={(e) => setRemarks(e.target.value)}
          />
        </div>
        )}
        {general && (
          <div className="rounded-lg px-3 py-2 text-sm" role="alert" style={{ background: 'var(--color-danger-bg)', color: 'var(--color-danger)' }}>
            {general.error}
          </div>
        )}
        {failures.length > 0 && !general && (
          <div className="rounded-lg px-3 py-2 text-sm" role="alert" style={{ background: 'var(--color-warning-bg)', color: 'var(--color-warning)' }}>
            {failures.length} could not be {mode === 'approve' ? 'approved' : 'rejected'} — reasons shown above. The rest went through.
          </div>
        )}
      </div>
    </OverlayModal>
  );
}
