/**
 * LOM Approval > Monthly Total — one line per employee for the salary month.
 * The approver sees the total time lost, may lower it, and approves; that
 * approved figure is what payroll deducts. Click a row for its days.
 */

'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, Checkbox, ConfirmDialog, DataTable, PeriodFilter, SectionCard, StatusBadge, useToast, type Column, RowIconButton } from '@/components/ui';
import { usePersistedState } from '@/hooks/usePersistedState';
import type { EmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { useApprovalFilters } from '@/components/approvals/useApprovalFilters';
import type { FilterDef } from '@/hooks/useTableFilters';
import { empId } from '@/lib/employeeId';
import { formatHours, parseHours } from '@/lib/lomMonth';
import { monthPeriod } from '@/lib/reportPeriod';

interface LomDay {
  id: number;
  date: string;
  lateMinutes: number;
  earlyOutMinutes: number;
  calculatedMinutes: number;
  approvedMinutes: number | null;
  status: string;
}

interface MonthRow {
  employeeId: number;
  employee: { employeeCode: string; oldEmployeeCode?: string | null; firstName: string; lastName: string | null };
  lateMinutes: number;
  earlyOutMinutes: number;
  limitMinutes: number;
  approvedMinutes: number;
  pendingMinutes: number;
  pendingDays: number;
  approvedDays: number;
  rejectedDays: number;
  locked: boolean;
  days: LomDay[];
  [key: string]: unknown;
}

type RowState = 'waiting' | 'approved' | 'rejected' | 'locked';

const stateOf = (r: MonthRow): RowState =>
  r.locked ? 'locked' : r.pendingDays > 0 ? 'waiting' : r.approvedDays > 0 ? 'approved' : 'rejected';

const STATE: Record<RowState, { label: string; tone: 'warning' | 'success' | 'danger' | 'neutral' }> = {
  waiting: { label: 'Waiting', tone: 'warning' },
  approved: { label: 'Approved', tone: 'success' },
  rejected: { label: 'Rejected', tone: 'danger' },
  locked: { label: 'Month closed', tone: 'neutral' },
};

const DAY_STATUS: Record<string, { label: string; tone: 'warning' | 'success' | 'danger' }> = {
  pending: { label: 'Waiting', tone: 'warning' },
  approved: { label: 'Approved', tone: 'success' },
  rejected: { label: 'Rejected', tone: 'danger' },
  revoked: { label: 'Revoked', tone: 'danger' },
};

/** What the box starts at: an approved month shows its figure, any other the full total. */
const startMinutes = (r: MonthRow) => (r.pendingDays > 0 ? r.approvedMinutes + r.pendingMinutes : r.approvedMinutes);

const orgOf = (dir: EmployeeDirectory, r: MonthRow) => dir.byId.get(r.employeeId);
const FILTERS: FilterDef<MonthRow>[] = [{ key: 'state', label: 'Statuses', get: (r) => STATE[stateOf(r)].label }];

const dash = <span className="text-xs" style={{ color: 'var(--text-muted)' }}>—</span>;

export default function MonthlyLomSection({ onChanged }: { onChanged: () => void }) {
  const toast = useToast();
  const now = new Date();
  const [period, setPeriod] = usePersistedState('lomMonth', { year: now.getFullYear(), month: now.getMonth() + 1 });
  const [rows, setRows] = useState<MonthRow[]>([]);
  const [label, setLabel] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [hours, setHours] = useState<Record<number, string>>({});
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [openRow, setOpenRow] = useState<number | null>(null);
  const [confirm, setConfirm] = useState<MonthRow[] | null>(null);
  const seqRef = useRef(0);

  const fetchData = useCallback(async () => {
    const seq = ++seqRef.current;
    setLoading(true);
    try {
      const res = await fetch(`/api/workforce/attendance/lom/monthly?year=${period.year}&month=${period.month}`);
      const json = await res.json().catch(() => null);
      if (seq !== seqRef.current) return;
      if (!res.ok) {
        setRows([]);
        if (res.status !== 403) throw new Error(json?.error ?? 'Failed to load the month');
        return;
      }
      setRows(json.data);
      setLabel(json.period);
    } catch (err) {
      if (seq === seqRef.current) toast.error(err instanceof Error ? err.message : 'Failed to load the month');
    } finally {
      if (seq === seqRef.current) setLoading(false);
    }
  }, [period.year, period.month, toast]);

  useEffect(() => {
    // A new month: nothing typed or ticked carries over.
    setHours({});
    setSelected(new Set());
    fetchData();
  }, [fetchData]);

  const f = useApprovalFilters(rows, orgOf, FILTERS);
  const textOf = (r: MonthRow) => hours[r.employeeId] ?? formatHours(startMinutes(r));
  const problemOf = (r: MonthRow): string | null => {
    const m = parseHours(textOf(r));
    if (m === null) return 'Use hours:minutes, e.g. 5:30';
    return m > r.limitMinutes ? `At most ${formatHours(r.limitMinutes)}` : null;
  };
  const canAct = (r: MonthRow) => !r.locked && r.pendingDays + r.approvedDays > 0;
  const changed = (r: MonthRow) => r.pendingDays > 0 || parseHours(textOf(r)) !== r.approvedMinutes;

  const pickable = f.filtered.filter((r) => canAct(r) && changed(r));
  const chosen = pickable.filter((r) => selected.has(r.employeeId));
  const chosenProblem = chosen.find((r) => problemOf(r));
  const allChosen = pickable.length > 0 && chosen.length === pickable.length;

  const totals = useMemo(
    () => ({
      calculated: f.filtered.reduce((s, r) => s + r.limitMinutes, 0),
      approved: f.filtered.reduce((s, r) => s + r.approvedMinutes, 0),
      waiting: f.filtered.filter((r) => r.pendingDays > 0).length,
    }),
    [f.filtered],
  );

  const approve = async (list: MonthRow[]) => {
    setConfirm(null);
    setSaving(true);
    try {
      const res = await fetch('/api/workforce/attendance/lom/monthly', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...period, items: list.map((r) => ({ employeeId: r.employeeId, approvedMinutes: parseHours(textOf(r)) ?? 0 })) }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error ?? 'Approve failed');
      const first = (json.results as { status: string; message?: string }[]).find((r) => r.status === 'skipped');
      if (json.approved > 0) toast.success(`Approved ${json.approved} employee${json.approved === 1 ? '' : 's'}`);
      if (json.forwarded > 0) toast.info(`${json.forwarded} sent to the next approver, who sets the final hours`);
      if (json.skipped > 0) toast.warning(`${json.skipped} not approved: ${first?.message ?? ''}`);
      // Keep what is typed and ticked on the other rows.
      const done = new Set(list.map((r) => r.employeeId));
      setHours((h) => Object.fromEntries(Object.entries(h).filter(([id]) => !done.has(Number(id)))));
      setSelected((prev) => new Set([...prev].filter((id) => !done.has(id))));
      await fetchData();
      onChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Approve failed');
    } finally {
      setSaving(false);
    }
  };

  const confirmMinutes = (confirm ?? []).reduce((s, r) => s + (parseHours(textOf(r)) ?? 0), 0);

  const columns: Column<MonthRow>[] = [
    {
      key: '_select',
      label: '',
      className: 'w-10',
      render: (r) =>
        canAct(r) && changed(r) ? (
          <span onClick={(e) => e.stopPropagation()}>
            <Checkbox
              checked={selected.has(r.employeeId)}
              onChange={() =>
                setSelected((prev) => {
                  const next = new Set(prev);
                  if (next.has(r.employeeId)) next.delete(r.employeeId);
                  else next.add(r.employeeId);
                  return next;
                })
              }
              aria-label={`Select ${empId(r.employee)}`}
            />
          </span>
        ) : null,
    },
    {
      key: 'employee',
      label: 'Employee',
      render: (r) => (
        <div className="leading-tight">
          <div className="font-medium">{r.employee.firstName} {r.employee.lastName ?? ''}</div>
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{empId(r.employee)}</div>
        </div>
      ),
    },
    {
      key: 'days',
      label: 'Days',
      render: (r) => (
        <span className="tabular-nums">
          {r.pendingDays + r.approvedDays}
          {r.rejectedDays > 0 && <span className="ml-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>({r.rejectedDays} rejected)</span>}
        </span>
      ),
    },
    { key: 'lateMinutes', label: 'Late', className: 'text-right', render: (r) => (r.lateMinutes > 0 ? <span className="tabular-nums">{formatHours(r.lateMinutes)}</span> : dash) },
    { key: 'earlyOutMinutes', label: 'Early Out', className: 'text-right', render: (r) => (r.earlyOutMinutes > 0 ? <span className="tabular-nums">{formatHours(r.earlyOutMinutes)}</span> : dash) },
    { key: 'limitMinutes', label: 'Total LOM', className: 'text-right', render: (r) => <span className="font-semibold tabular-nums">{formatHours(r.limitMinutes)}</span> },
    {
      key: 'approvedMinutes',
      label: 'Approved',
      className: 'text-right',
      render: (r) => (r.approvedDays > 0 ? <span className="font-semibold tabular-nums" style={{ color: 'var(--color-danger)' }}>{formatHours(r.approvedMinutes)}</span> : dash),
    },
    {
      key: '_hours',
      label: 'Approve (h:mm)',
      render: (r) => {
        if (!canAct(r)) return dash;
        const problem = problemOf(r);
        return (
          <div className="leading-tight" onClick={(e) => e.stopPropagation()}>
            <input
              type="text"
              inputMode="numeric"
              value={textOf(r)}
              onChange={(e) => setHours((h) => ({ ...h, [r.employeeId]: e.target.value }))}
              aria-label={`Hours to approve for ${r.employee.firstName}`}
              aria-invalid={Boolean(problem)}
              className="w-20 rounded-lg border px-2 py-1 text-right text-sm tabular-nums"
              style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', borderColor: problem ? 'var(--color-danger)' : 'var(--border-main)' }}
            />
            {problem && <div className="mt-0.5 text-[11px]" style={{ color: 'var(--color-danger)' }}>{problem}</div>}
          </div>
        );
      },
    },
    { key: 'state', label: 'Status', render: (r) => <StatusBadge tone={STATE[stateOf(r)].tone}>{STATE[stateOf(r)].label}</StatusBadge> },
  ];

  return (
    <SectionCard
      description={`Total time lost in the salary month${label ? ` (${label})` : ''}. Change the hours if needed and approve — only the approved hours are deducted. 0:00 means no deduction.`}
      flush
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <PeriodFilter value={monthPeriod(period.year, period.month)} onChange={(p) => setPeriod({ year: p.year, month: p.month })} modes={['month']} lockedNote="LOM is approved by salary month" />
          {pickable.length > 0 && (
            <label className="flex cursor-pointer items-center gap-1.5 text-xs" style={{ color: 'var(--text-muted)' }}>
              <Checkbox checked={allChosen} onChange={() => setSelected(allChosen ? new Set() : new Set(pickable.map((r) => r.employeeId)))} />
              Select all
            </label>
          )}
          {chosen.length > 0 && (
            <Button variant="success" size="sm" disabled={saving || Boolean(chosenProblem)} onClick={() => setConfirm(chosen)}>
              Approve selected ({chosen.length})
            </Button>
          )}
        </div>
      }
    >
      {!loading && rows.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">{f.controls}</div>
          <div className="text-xs tabular-nums" style={{ color: 'var(--text-muted)' }}>
            Total LOM {formatHours(totals.calculated)} · Approved {formatHours(totals.approved)} · {totals.waiting} waiting
          </div>
        </div>
      )}
      <DataTable
        variant="card"
        columns={columns}
        data={f.filtered}
        loading={loading}
        rowKey={(r) => r.employeeId}
        emptyMessage={f.activeCount > 0 ? 'Nobody matches the filters.' : 'No LOM in this month.'}
        onRowClick={(r) => setOpenRow((id) => (id === r.employeeId ? null : r.employeeId))}
        renderExpandedRow={(r) =>
          openRow === r.employeeId ? (
            <div className="overflow-x-auto px-4 py-2">
              <table className="text-xs tabular-nums">
                <thead>
                  <tr style={{ color: 'var(--text-muted)' }}>
                    {['Date', 'Late', 'Early Out', 'LOM', 'Approved', 'Status'].map((h) => (
                      <th key={h} className="px-3 py-1 text-left font-medium">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {r.days.map((d) => (
                    <tr key={d.id} style={{ borderTop: '1px solid var(--border-main)' }}>
                      <td className="px-3 py-1">{new Date(d.date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', weekday: 'short', timeZone: 'UTC' })}</td>
                      <td className="px-3 py-1">{formatHours(d.lateMinutes)}</td>
                      <td className="px-3 py-1">{formatHours(d.earlyOutMinutes)}</td>
                      <td className="px-3 py-1 font-semibold">{formatHours(d.calculatedMinutes)}</td>
                      <td className="px-3 py-1">{d.approvedMinutes === null ? '—' : formatHours(d.approvedMinutes)}</td>
                      <td className="px-3 py-1">
                        <StatusBadge tone={DAY_STATUS[d.status]?.tone ?? 'warning'}>{DAY_STATUS[d.status]?.label ?? d.status}</StatusBadge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null
        }
        renderRowActions={(r) =>
          canAct(r) && changed(r) ? (
            <RowIconButton kind="approve" onClick={() => setConfirm([r])} disabled={saving || Boolean(problemOf(r))} />
          ) : null
        }
      />
      <ConfirmDialog
        title="Approve LOM"
        message={`Approve ${formatHours(confirmMinutes)} hours of LOM for ${confirm?.length === 1 ? `${confirm[0].employee.firstName} ${confirm[0].employee.lastName ?? ''}`.trim() : `${confirm?.length ?? 0} employees`}? This time will be deducted in payroll.`}
        confirmLabel="Approve"
        tone="success"
        isOpen={confirm !== null}
        onConfirm={() => confirm && approve(confirm)}
        onClose={() => setConfirm(null)}
      />
    </SectionCard>
  );
}
