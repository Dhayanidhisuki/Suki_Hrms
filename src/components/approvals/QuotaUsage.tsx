'use client';

/**
 * How much of a limit / balance an employee has used, on approval screens:
 * a compact cell for the queue table, and a review dialog for bulk approve
 * that lists every selected request with the employee's usage before and
 * after. Shared by Mis-punch, Leave, Permission and Comp-off approvals.
 */

import { useMemo, useState } from 'react';
import { Button, Checkbox, OverlayModal } from '@/components/ui';
import type { QuotaUsage } from '@/lib/approvalUsage';

export type { QuotaUsage };

/**
 * Row selection for a queue's bulk approve, skipping rows already actioned.
 * Spread `tableProps` onto the DataTable.
 */
export function useBulkSelection<R extends { id: number }>(rows: R[], isDone: (id: number) => boolean) {
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const open = rows.filter((r) => !isDone(r.id));
  const selected = open.filter((r) => selectedIds.has(r.id));
  return {
    selected,
    clear: () => setSelectedIds(new Set()),
    tableProps: {
      selectedKeys: selectedIds as Set<string | number>,
      onToggleRow: (row: R) => {
        if (isDone(row.id)) return;
        setSelectedIds((prev) => {
          const next = new Set(prev);
          if (next.has(row.id)) next.delete(row.id);
          else next.add(row.id);
          return next;
        });
      },
      onToggleAll: (checked: boolean) => setSelectedIds(checked ? new Set(open.map((r) => r.id)) : new Set()),
    },
  };
}

/** Runs `approveOne` for each id in turn; one toast for the lot. */
export async function approveEach(
  ids: number[],
  approveOne: (id: number) => Promise<string | null>,
  nameOf: (id: number) => string,
  toast: { success: (m: string) => void; error: (m: string) => void },
) {
  let ok = 0;
  const failed: string[] = [];
  for (const id of ids) {
    const err = await approveOne(id);
    if (err) failed.push(`${nameOf(id)}: ${err}`);
    else ok++;
  }
  if (ok) toast.success(`${ok} request${ok === 1 ? '' : 's'} approved.`);
  if (failed.length) toast.error(`${failed.length} not approved — ${failed.slice(0, 3).join('; ')}${failed.length > 3 ? '…' : ''}`);
}

/** "Approve selected (n)" for a queue's filter bar. */
export function BulkApproveButton({ count, onClick }: { count: number; onClick: () => void }) {
  if (count === 0) return null;
  return (
    <div className="ml-auto flex items-center gap-2">
      <span className="text-xs" style={{ color: 'var(--text-muted)' }}>{count} selected</span>
      <Button variant="success" size="sm" onClick={onClick}>Approve selected ({count})</Button>
    </div>
  );
}

const fmt = (n: number) => (Math.round(n * 100) / 100).toLocaleString('en-IN');

/** An amount in the usage's unit, in words: hours as "1h 30m", days / requests as numbers. */
function amount(n: number, unit: string): string {
  if (unit === 'h') {
    const m = Math.round(Math.abs(n) * 60);
    const h = Math.floor(m / 60);
    const text = h > 0 ? `${h}h${m % 60 ? ` ${String(m % 60).padStart(2, '0')}m` : ''}` : `${m}m`;
    return n < 0 ? `−${text}` : text;
  }
  return fmt(n);
}

const unitWord = (n: number, unit: string) =>
  unit === 'h' ? '' : unit === 'days' || unit === 'day' ? (Math.abs(n) === 1 ? ' day' : ' days') : Math.abs(n) === 1 ? ' request' : ' requests';

/**
 * The limit / balance, in plain words (2026-11-29): first what approving does —
 * "2 left after this" (green), "0 left — uses the last" (amber), "Over by 1"
 * (red) — then what the employee has and what is waiting. A small limit of
 * requests (mis-punch) also shows one box per request: grey used, striped
 * waiting, red over.
 */
export function UsageCell({ usage }: { usage: QuotaUsage | null | undefined }) {
  if (!usage) return <span style={{ color: 'var(--text-muted)' }}>—</span>;
  const { limit, availed, pending, left, unit } = usage;
  const label = usage.period ? `${usage.period} · ` : '';
  if (limit == null) {
    return (
      <div className="min-w-[150px] leading-tight">
        <div className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>Unpaid — no balance</div>
        <div className="mt-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
          {label}taken <b style={{ color: 'var(--text-primary)' }}>{amount(availed, unit)}</b> · waiting <b style={{ color: 'var(--text-primary)' }}>{amount(pending, unit)}</b>
        </div>
      </div>
    );
  }
  const over = left != null && left < 0;
  const last = left === 0;
  const tone = over ? 'var(--color-danger-text)' : last ? 'var(--color-warning-text)' : 'var(--color-success-text)';
  const headline = over
    ? `Over by ${amount(-left!, unit)}${unitWord(-left!, unit)}${unit === 'h' ? ' — that part is LOP' : ''}`
    : last
      ? '0 left — uses the last'
      : `${amount(left!, unit)}${unitWord(left!, unit)} left after this`;
  const showBlocks = unit.startsWith('request') && limit <= 10 && availed + pending <= 12;
  const blocks = showBlocks
    ? Array.from({ length: Math.max(limit, availed + pending) }, (_, i) => (i < Math.min(availed, limit) ? 'used' : i < limit ? (i < availed + pending ? 'waiting' : 'free') : 'over'))
    : [];
  return (
    <div className="min-w-[170px] leading-tight" title={`Limit ${fmt(limit)} · availed ${fmt(availed)} · pending ${fmt(pending)} (this one included) · left ${fmt(left ?? 0)}`}>
      <div className="flex items-center gap-1.5 text-xs font-semibold tabular-nums" style={{ color: tone }}>
        {blocks.length > 0 && (
          <span className="inline-flex gap-[3px]" aria-hidden>
            {blocks.map((b, i) => (
              <span
                key={i}
                className="inline-block h-[11px] w-[11px] rounded-[3px] border"
                style={
                  b === 'used'
                    ? { background: 'var(--text-muted)', borderColor: 'var(--text-muted)' }
                    : b === 'waiting'
                      ? { background: 'repeating-linear-gradient(45deg, var(--color-warning) 0 2px, var(--color-warning-bg) 2px 4px)', borderColor: 'var(--color-warning)' }
                      : b === 'over'
                        ? { background: 'var(--color-danger)', borderColor: 'var(--color-danger)' }
                        : { background: 'var(--bg-subtle)', borderColor: 'var(--border-main)' }
                }
              />
            ))}
          </span>
        )}
        {headline}
      </div>
      <div className="mt-0.5 whitespace-nowrap text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
        {label}allowed <b style={{ color: 'var(--text-primary)' }}>{amount(limit, unit)}</b> · used <b style={{ color: 'var(--text-primary)' }}>{amount(availed, unit)}</b> · waiting{' '}
        <b style={{ color: 'var(--text-primary)' }}>{amount(pending, unit)}</b>
      </div>
    </div>
  );
}

/** Header for a usage column. "Waiting" includes the request on the row. */
export const USAGE_COLUMN_LABEL = 'Balance / limit';

export interface BulkReviewItem {
  id: number;
  employee: string;
  /** "21 Oct · Missing punch". */
  detail: string;
  usage: QuotaUsage | null;
  /** How much this request adds when approved (1 request, 2 days, 1.5 h). */
  amount: number;
  /** What the approver changed in the row, e.g. "Out 6:30 PM (was 7:12 PM)" — approved that way. */
  changed?: string | null;
}

/**
 * Review step before a bulk approve: every selected request on one screen
 * with the employee's usage now and after approval. Requests that would go
 * over the limit start unticked; the approver ticks them to approve anyway.
 */
type BulkReviewProps = {
  open: boolean;
  items: BulkReviewItem[];
  onClose: () => void;
  onConfirm: (ids: number[]) => void;
  title?: string;
  busy?: boolean;
};

export function BulkReviewDialog(props: BulkReviewProps) {
  // Mounted fresh on each open, so the ticks start from the list as it is then.
  return props.open ? <BulkReviewBody {...props} /> : null;
}

function BulkReviewBody({ open, items, onClose, onConfirm, title = 'Review before approving', busy = false }: BulkReviewProps) {
  const overIds = useMemo(() => new Set(items.filter((i) => i.usage?.left != null && i.usage.left < 0).map((i) => i.id)), [items]);
  const [ticked, setTicked] = useState<Set<number>>(() => new Set(items.filter((i) => !(i.usage?.left != null && i.usage.left < 0)).map((i) => i.id)));

  const employees = new Set(items.map((i) => i.employee)).size;
  const skipped = items.length - ticked.size;
  const toggle = (id: number) => setTicked((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });

  return (
    <OverlayModal
      open={open}
      onClose={onClose}
      size="lg"
      title={title}
      subtitle={`${items.length} request${items.length === 1 ? '' : 's'}, ${employees} employee${employees === 1 ? '' : 's'}. Untick anyone you don't want to approve now.`}
      footer={
        <div className="flex w-full items-center justify-between gap-3">
          <span className="text-sm" style={{ color: 'var(--text-muted)' }}>
            {ticked.size} will be approved{skipped > 0 ? ` · ${skipped} skipped` : ''}
          </span>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={onClose}>Cancel</Button>
            <Button variant="success" disabled={ticked.size === 0 || busy} onClick={() => onConfirm(items.filter((i) => ticked.has(i.id)).map((i) => i.id))}>
              {busy ? 'Approving…' : `Approve ${ticked.size}`}
            </Button>
          </div>
        </div>
      }
    >
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs" style={{ color: 'var(--text-muted)' }}>
              <th className="w-8 py-2" />
              <th className="py-2 pr-3 font-medium">Employee</th>
              <th className="py-2 pr-3 font-medium">Request</th>
              <th className="py-2 font-medium">{USAGE_COLUMN_LABEL}</th>
            </tr>
          </thead>
          <tbody>
            {items.map((i) => {
              const over = overIds.has(i.id);
              return (
                <tr key={i.id} className="border-t align-top" style={{ borderColor: 'var(--border-main)', backgroundColor: over ? 'var(--bg-danger-soft, rgba(220,38,38,0.06))' : undefined }}>
                  <td className="py-2"><Checkbox checked={ticked.has(i.id)} onChange={() => toggle(i.id)} aria-label={`Approve ${i.employee}`} /></td>
                  <td className="py-2 pr-3" style={{ color: over ? 'var(--color-danger)' : 'var(--text-primary)' }}>{i.employee}</td>
                  <td className="py-2 pr-3" style={{ color: 'var(--text-secondary)' }}>
                    {i.detail}
                    {i.changed && <div className="mt-0.5 text-[11px]" style={{ color: 'var(--color-warning-text)' }}>{i.changed}</div>}
                  </td>
                  <td className="py-2"><UsageCell usage={i.usage} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {overIds.size > 0 && (
        <p className="mt-3 text-xs" style={{ color: 'var(--text-muted)' }}>
          Over-limit requests start unticked. Tick them to approve anyway.
        </p>
      )}
    </OverlayModal>
  );
}
