'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { Button, Drawer, StatusBadge } from '@/components/ui';
import {
  REQUEST_STATUS_LABEL,
  REQUEST_STATUS_TONE,
  RequestProgressTimeline,
  type RequestProgressRow,
} from '@/components/ess/RequestProgress';

/** Request types the approval-history feed can look up by id. */
export type RequestModule = 'leave' | 'mispunch' | 'permission' | 'on-duty' | 'wfh' | 'ot';

export interface RequestDetail {
  module: RequestModule;
  id: number;
  /** Panel heading, e.g. "27 Nov 2026 · 30 min". */
  title: string;
  status: string;
  /** Label for the status chip when the page has its own wording. */
  statusLabel?: string;
  /** Label / value pairs shown above the reason. */
  fields: { label: string; value: ReactNode }[];
  reason?: string | null;
  rejectionReason?: string | null;
  /** When the request was raised, if the list row carries it. */
  appliedAt?: string | null;
}

interface HistoryRow extends RequestProgressRow {
  module: string;
  id: number;
}

/**
 * Side panel for one of the employee's own requests: the details from the
 * list row plus where it stands in approval. Who acted and when comes from
 * the existing approval-history feed (`/api/workforce/my-approval-history`),
 * read once per open; if that row cannot be found the tracker still draws
 * from the status alone. Read-only — no actions.
 */
export default function RequestDetailDrawer({
  detail,
  eyebrow,
  onClose,
}: {
  detail: RequestDetail | null;
  /** Small label above the title, e.g. "Permission request". */
  eyebrow: string;
  onClose: () => void;
}) {
  const [found, setFound] = useState<{ key: string; row: HistoryRow | null } | null>(null);
  const key = detail ? `${detail.module}-${detail.id}` : null;

  useEffect(() => {
    if (!detail || !key) return;
    let cancelled = false;
    fetch(`/api/workforce/my-approval-history?module=${encodeURIComponent(detail.module)}`)
      .then((r) => (r.ok ? (r.json() as Promise<{ data?: HistoryRow[] }>) : null))
      .catch(() => null)
      .then((json) => {
        if (cancelled) return;
        setFound({ key, row: json?.data?.find((r) => r.module === detail.module && r.id === detail.id) ?? null });
      });
    return () => {
      cancelled = true;
    };
    // Re-read only when a different request is opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (!detail) return null;

  const loading = found?.key !== key;
  const progress: RequestProgressRow =
    (!loading && found?.row) || {
      status: detail.status,
      appliedAt: detail.appliedAt ?? '',
      managerActionBy: null,
      managerActionAt: null,
      managerRejectionReason: null,
      hrActionBy: null,
      hrActionAt: null,
      hrRejectionReason: null,
    };
  const rejection = detail.rejectionReason ?? progress.hrRejectionReason ?? progress.managerRejectionReason;

  return (
    <Drawer
      open
      onClose={onClose}
      title={detail.title}
      subtitle={eyebrow}
      width="md"
      footer={
        <div className="flex justify-end">
          <Button onClick={onClose}>Close</Button>
        </div>
      }
    >
      <StatusBadge tone={REQUEST_STATUS_TONE[detail.status] ?? 'neutral'} dot size="sm">
        {detail.statusLabel ?? REQUEST_STATUS_LABEL[detail.status] ?? detail.status}
      </StatusBadge>

      <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-4">
        {detail.fields.map((f) => (
          <div key={f.label} className="min-w-0">
            <dt className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>{f.label}</dt>
            <dd className="mt-0.5 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{f.value}</dd>
          </div>
        ))}
      </dl>

      {detail.reason && (
        <div className="mt-5 rounded-xl px-4 py-3" style={{ backgroundColor: 'var(--bg-subtle)' }}>
          <p className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>Reason</p>
          <p className="mt-0.5 whitespace-pre-wrap text-sm" style={{ color: 'var(--text-secondary)' }}>{detail.reason}</p>
        </div>
      )}

      {detail.status === 'rejected' && rejection && (
        <div
          className="mt-3 rounded-xl border px-4 py-3"
          style={{ backgroundColor: 'var(--color-danger-bg)', borderColor: 'color-mix(in srgb, var(--color-danger) 25%, transparent)' }}
        >
          <p className="text-xs font-medium" style={{ color: 'var(--color-danger)' }}>Why it was rejected</p>
          <p className="mt-0.5 whitespace-pre-wrap text-sm" style={{ color: 'var(--text-primary)' }}>{rejection}</p>
        </div>
      )}

      <h3 className="mb-3 mt-6 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Approval progress</h3>
      {loading ? (
        <div className="space-y-4" aria-busy>
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex items-center gap-3">
              <span className="h-7 w-7 shrink-0 animate-pulse rounded-full" style={{ backgroundColor: 'var(--bg-subtle)' }} />
              <span className="h-3.5 w-40 animate-pulse rounded" style={{ backgroundColor: 'var(--bg-subtle)' }} />
            </div>
          ))}
        </div>
      ) : (
        <RequestProgressTimeline row={progress} />
      )}
    </Drawer>
  );
}
