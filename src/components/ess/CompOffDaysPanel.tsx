'use client';

/**
 * ESS > Comp-Off: each earned comp-off day with its use-by date, and what the
 * employee can do with it under the company's policy — take it as leave, ask
 * for cash, or either (src/lib/compOffCredits.ts).
 */

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, ConfirmDialog, DataTable, KPICard, KPIGrid, StatusBadge, useToast, type BadgeTone, type Column } from '@/components/ui';

interface DayRow {
  creditTxnId: number;
  earnedOn: string;
  days: number;
  remaining: number;
  state: 'available' | 'taken' | 'lapsed' | 'encashed';
  useBy: string | null;
  requestBy: string | null;
  request: { id: number; status: string; amount: number | null } | null;
  cashBlockedReason: string | null;
}

interface Payload {
  policy: { active: boolean; useWithinDays: number | null; requestCloseDays: number; unusedAction: string; canTakeLeave: boolean; canEncash: boolean; rateBasis: string };
  perDayEstimate: number;
  balance: { available: number; encashed: number; lapsed: number };
  days: DayRow[];
}

const DAY = 86_400_000;
const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }) : '—');
const daysUntil = (iso: string | null) => {
  if (!iso) return null;
  const now = new Date();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((new Date(iso).getTime() - today) / DAY);
};
const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

const REQ_LABEL: Record<string, [string, BadgeTone]> = {
  pending_manager: ['Cash pending manager', 'info'],
  pending_hr: ['Cash pending HR', 'info'],
  approved: ['Cash approved — next payroll', 'success'],
  paid: ['Encashed', 'success'],
  rejected: ['Cash rejected', 'danger'],
  lapsed: ['Lapsed', 'danger'],
  cancelled: ['Cash withdrawn', 'neutral'],
};

export default function CompOffDaysPanel() {
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const [askFor, setAskFor] = useState<DayRow | null>(null);
  const [withdrawId, setWithdrawId] = useState<number | null>(null);
  const toast = useToast();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/workforce/comp-off-cash?scope=mine');
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Could not load your comp-off days');
      setData(await res.json());
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not load your comp-off days');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  const requestCash = async (row: DayRow) => {
    const res = await fetch('/api/workforce/comp-off-cash', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ creditTxnId: row.creditTxnId }) });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) toast.error(body.error ?? 'Request failed');
    else toast.success('Cash request sent for approval.');
    void load();
  };

  const withdraw = async (id: number) => {
    const res = await fetch(`/api/workforce/comp-off-cash/${id}/cancel`, { method: 'POST' });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) toast.error(body.error ?? 'Could not withdraw');
    else toast.success('Cash request withdrawn.');
    void load();
  };

  if (!data && !loading) return null;
  const p = data?.policy;
  const rows = data?.days ?? [];
  const open = rows.filter((r) => r.remaining > 0);
  // The cards say "days", so sum days (half-day credits count as 0.5), not rows.
  const sumDays = (list: DayRow[], pick: (r: DayRow) => number) => Math.round(list.reduce((s, r) => s + pick(r), 0) * 100) / 100;
  const expiringSoon = sumDays(
    open.filter((r) => {
      const n = daysUntil(r.useBy);
      return n !== null && n <= 7;
    }),
    (r) => r.remaining,
  );
  // Still waiting for a decision — approved ones are settled, not "requested".
  const cashPending = sumDays(
    rows.filter((r) => r.request && ['pending_manager', 'pending_hr'].includes(r.request.status)),
    (r) => r.days,
  );

  const columns: Column<DayRow>[] = [
    { key: 'earnedOn', label: 'Earned for', render: (r) => fmt(r.earnedOn) },
    {
      key: 'useBy',
      label: 'Use by',
      render: (r) => {
        if (!r.useBy) return 'No limit';
        const n = daysUntil(r.useBy);
        return (
          <span className="inline-flex items-center gap-2">
            {fmt(r.useBy)}
            {r.remaining > 0 && n !== null && n >= 0 && n <= 7 && <StatusBadge tone="warning">{n === 0 ? 'Today' : `${n} day${n === 1 ? '' : 's'} left`}</StatusBadge>}
          </span>
        );
      },
    },
    {
      key: 'state',
      label: 'Status',
      render: (r) => {
        if (r.request && REQ_LABEL[r.request.status] && (r.remaining > 0 || r.state === 'encashed' || r.request.status === 'lapsed')) {
          const [label, tone] = REQ_LABEL[r.request.status];
          return <StatusBadge tone={tone}>{label}</StatusBadge>;
        }
        if (r.remaining > 0) return <StatusBadge tone="success">Available</StatusBadge>;
        if (r.state === 'lapsed') return <StatusBadge tone="danger">Lapsed</StatusBadge>;
        if (r.state === 'encashed') return <StatusBadge tone="success">Encashed</StatusBadge>;
        return <StatusBadge tone="neutral">Taken as leave</StatusBadge>;
      },
    },
    {
      key: 'action',
      label: 'Action',
      render: (r) => {
        if (r.request && ['pending_manager', 'pending_hr'].includes(r.request.status)) {
          return <Button size="sm" variant="secondary" onClick={() => setWithdrawId(r.request!.id)}>Withdraw</Button>;
        }
        if (r.request?.amount != null && ['approved', 'paid'].includes(r.request.status)) return <span className="text-xs" style={{ color: 'var(--text-muted)' }}>{inr(r.request.amount)}</span>;
        if (r.remaining <= 0) {
          return <span className="text-xs" style={{ color: 'var(--text-muted)' }}>{r.state === 'lapsed' ? 'Not used or requested in time' : ''}</span>;
        }
        return (
          <span className="inline-flex flex-wrap gap-2">
            {p?.canTakeLeave && (
              <Link href="/ess/leave"><Button size="sm" variant="secondary">Take leave</Button></Link>
            )}
            {p?.canEncash && (
              <Button size="sm" variant="secondary" disabled={!!r.cashBlockedReason} title={r.cashBlockedReason ?? undefined} onClick={() => setAskFor(r)}>Request cash</Button>
            )}
          </span>
        );
      },
    },
  ];

  return (
    <section className="space-y-3">
      <div>
        <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>Your comp-off days</h2>
        <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
          {p?.useWithinDays
            ? `Each day must be used within ${p.useWithinDays} days of the day you worked${p.requestCloseDays ? `; requests close ${p.requestCloseDays} day${p.requestCloseDays === 1 ? '' : 's'} before that` : ''}. Not used or requested by then, it lapses.`
            : 'Your comp-off days have no use-by date.'}
          {p ? ` ${p.canTakeLeave && p.canEncash ? 'Take each day as leave or ask to be paid for it.' : p.canEncash ? 'Ask to be paid for each day.' : 'Take each day as leave.'}` : ''}
        </p>
      </div>
      {data && (
        <KPIGrid columns={4}>
          <KPICard label="Available" value={data.balance.available} suffix="days" tone="success" />
          <KPICard label="Expiring in 7 days" value={expiringSoon} suffix="days" tone={expiringSoon ? 'warning' : 'info'} />
          <KPICard label="Cash requested" value={cashPending} suffix="days" tone="info" />
          <KPICard label="Lapsed" value={data.balance.lapsed} suffix="days" tone={data.balance.lapsed ? 'danger' : 'info'} />
        </KPIGrid>
      )}
      {expiringSoon > 0 && (
        <Alert tone="warning">{expiringSoon} comp-off day{expiringSoon === 1 ? '' : 's'} will lapse within 7 days if not used{p?.canEncash ? ' or requested as cash' : ''}.</Alert>
      )}
      <DataTable variant="card" columns={columns} data={rows} rowKey={(r) => r.creditTxnId} loading={loading} emptyMessage="No comp-off days earned yet." />

      <ConfirmDialog
        isOpen={askFor !== null}
        title="Ask for cash for this comp-off day"
        tone="success"
        confirmLabel="Send request"
        message={askFor ? `Comp-off earned for ${fmt(askFor.earnedOn)}: about ${inr(data?.perDayEstimate ?? 0)} for ${askFor.remaining} day, paid in the next payroll once your manager and HR approve. The day can't be taken as leave while the request is waiting.` : ''}
        onConfirm={() => { if (askFor) void requestCash(askFor); }}
        onClose={() => setAskFor(null)}
      />
      <ConfirmDialog
        isOpen={withdrawId !== null}
        title="Withdraw cash request"
        confirmLabel="Withdraw"
        message="The day goes back to your balance and can be taken as leave or requested again before its use-by date."
        onConfirm={() => { if (withdrawId !== null) void withdraw(withdrawId); }}
        onClose={() => setWithdrawId(null)}
      />
    </section>
  );
}
