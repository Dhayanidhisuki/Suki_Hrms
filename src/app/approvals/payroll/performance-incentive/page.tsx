'use client';

/**
 * Performance Incentive Approval — the Admin's queue for PMS incentive
 * amounts. HR or the reporting manager enters them at Workforce → Benefits →
 * Performance Incentive, then HR sends them for approval and they land here.
 * The Admin reviews the totals, then approves, holds or returns (with a
 * reason). Only approved rows are paid.
 */

import { usePersistedState } from '@/hooks/usePersistedState';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Button, Checkbox, ConfirmDialog, EmptyState, FormModal, KPICard, KPIGrid, PageHeader, SectionCard, StatusBadge, useToast, type BadgeTone, type FieldDef } from '@/components/ui';
import { formatMonthKey, type FilterDef } from '@/hooks/useTableFilters';
import type { EmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { useApprovalFilters } from '@/components/approvals/useApprovalFilters';
import { CheckCircle2, PauseCircle, RotateCcw, Users, Wallet } from 'lucide-react';

interface Row {
  id: number; year: number; month: number; financialYear: string | null; status: string;
  employeeCode: string; employeeName: string; department: string | null;
  companyPercent: number; individualPercent: number; totalPercent: number;
  presentDays: number; monthDays: number; amount: number;
  remarks: string | null; reason: string | null;
  enteredBy: string | null; enteredAt: string | null; sentBy: string | null; sentAt: string | null; decidedBy: string | null; decidedAt: string | null;
  blockedReason: string | null;
}

type Action = 'approve' | 'hold' | 'return';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const money = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
const TONE: Record<string, BadgeTone> = { approved: 'success', finalized: 'success', rejected: 'danger', returned: 'neutral' };
const LABEL: Record<string, string> = { approved: 'Approved', finalized: 'Finalised', rejected: 'On hold', returned: 'Returned' };
// Designation / Employee Type come from the employee directory; Department is on the row.
// Month is the pay period; Decision only matters on the History tab (the other tabs hold one status).
const incentiveOrg = (dir: EmployeeDirectory, r: Row) => dir.byCode.get(r.employeeCode);
const incentiveDepartment = (r: Row) => r.department;
const MONTH_FILTER: FilterDef<Row> = { key: 'month', label: 'Months', get: (r) => `${r.year}-${String(r.month).padStart(2, '0')}`, format: formatMonthKey, sort: 'desc' };
const QUEUE_FILTERS: FilterDef<Row>[] = [MONTH_FILTER];
const HISTORY_FILTERS: FilterDef<Row>[] = [MONTH_FILTER, { key: 'status', label: 'Decisions', get: (r) => r.status, format: (v) => LABEL[v] ?? v }];

const reasonFields: FieldDef[] = [{ name: 'reason', label: 'Reason', type: 'textarea', required: true, placeholder: 'What needs to be corrected?' }];

export default function PerformanceIncentiveApprovalPage() {
  const toast = useToast();
  const [tab, setTab] = usePersistedState<'pending' | 'hold' | 'history'>('tab', 'pending');
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [confirm, setConfirm] = useState(false);
  const [reasonFor, setReasonFor] = useState<Action | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/payroll/pms/approvals?tab=${tab}`);
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? 'Failed to load incentives');
      setRows(j.data ?? []);
      setSelected(new Set());
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to load incentives');
    } finally {
      setLoading(false);
    }
  }, [tab, toast]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  const f = useApprovalFilters(rows, incentiveOrg, tab === 'history' ? HISTORY_FILTERS : QUEUE_FILTERS, incentiveDepartment);
  // Select-all and the bulk actions only cover rows still visible after filtering.
  const approvable = useMemo(() => f.filtered.filter((r) => !r.blockedReason), [f.filtered]);
  const picked = useMemo(() => f.filtered.filter((r) => selected.has(r.id)), [f.filtered, selected]);
  const pickedTotal = picked.reduce((s, r) => s + r.amount, 0);
  const allTotal = rows.reduce((s, r) => s + r.amount, 0);
  const shownTotal = f.filtered.reduce((s, r) => s + r.amount, 0);
  const periods = [...new Set(rows.map((r) => `${MONTHS[r.month - 1]} ${r.year}`))];
  const allSelected = approvable.length > 0 && approvable.every((r) => selected.has(r.id));
  const toggle = (id: number) => setSelected((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  // Each row has its own approve / hold / return route; apply them one by one and report what failed.
  const run = async (action: Action, reason?: string) => {
    if (picked.length === 0) return;
    setBusy(true);
    try {
      const path = action === 'hold' ? 'hold' : action;
      const results = await Promise.allSettled(
        picked.map(async (r) => {
          const res = await fetch(`/api/payroll/pms/${r.id}/${path}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(reason ? { reason } : {}),
          });
          if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? `${action} failed`);
        })
      );
      const failed = results.filter((x) => x.status === 'rejected') as PromiseRejectedResult[];
      const ok = results.length - failed.length;
      if (ok > 0) toast.success(action === 'approve' ? `${ok} approved — payroll will pay them` : action === 'hold' ? `${ok} put on hold` : `${ok} sent back for correction`);
      if (failed.length) toast.error(`${failed.length} could not be ${action === 'return' ? 'returned' : action + 'd'} — ${failed[0].reason?.message ?? 'see the row'}`);
      void load();
    } finally {
      setBusy(false);
      setConfirm(false);
      setReasonFor(null);
    }
  };

  const th = 'px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide';
  const num = 'px-3 py-2.5 text-right tabular-nums';

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Approvals · Payroll"
        title="Performance Incentive Approval"
        description="Performance incentive amounts that HR has sent for approval. Only approved rows are paid in payroll."
        actions={<Link href="/workforce/benefits/performance-incentive" className="text-xs font-semibold" style={{ color: 'var(--primary)' }}>Open entry screen →</Link>}
      />

      <div role="tablist" className="flex w-fit rounded-xl p-1" style={{ backgroundColor: 'var(--bg-subtle)' }}>
        {([['pending', 'Awaiting approval'], ['hold', 'On hold'], ['history', 'History']] as const).map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
            className="rounded-lg px-4 py-1.5 text-xs font-semibold transition-all"
            style={tab === k ? { backgroundColor: 'var(--bg-card)', color: 'var(--primary)', boxShadow: '0 1px 3px rgba(0,0,0,0.08)' } : { color: 'var(--text-secondary)' }}>
            {label}
          </button>
        ))}
      </div>

      {tab !== 'history' && (
        <KPIGrid columns={3}>
          <KPICard label="Awaiting approval" value={rows.length} tone="warning" icon={<Users className="h-5 w-5" />} subtitle={periods.join(' · ') || 'Nothing in the queue'} />
          <KPICard label="Total amount" value={`₹${money(allTotal)}`} tone="info" icon={<Wallet className="h-5 w-5" />} subtitle="Across everything in the queue" />
          <KPICard label="Selected" value={`₹${money(pickedTotal)}`} tone="accent" icon={<CheckCircle2 className="h-5 w-5" />} subtitle={`${picked.length} row${picked.length === 1 ? '' : 's'} selected`} />
        </KPIGrid>
      )}

      <SectionCard
        title={tab === 'pending' ? 'Waiting for approval' : tab === 'hold' ? 'On hold' : 'Recent decisions'}
        description={tab === 'pending' ? 'Tick the rows to act on. Approved rows are paid in payroll.' : tab === 'hold' ? 'Rows you put on hold. Approve to release them for payment, or return them to HR to correct.' : 'Approved, held and returned rows, latest first'}
        count={rows.length || undefined}
        flush={rows.length > 0}
        actions={tab !== 'history' && rows.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="primary" leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />} disabled={picked.length === 0 || busy} onClick={() => setConfirm(true)}>Approve{picked.length ? ` (${picked.length})` : ''}</Button>
            {tab === 'pending' && <Button size="sm" variant="secondary" leftIcon={<PauseCircle className="h-3.5 w-3.5" />} disabled={picked.length === 0 || busy} onClick={() => setReasonFor('hold')}>Hold</Button>}
            <Button size="sm" variant="secondary" leftIcon={<RotateCcw className="h-3.5 w-3.5" />} disabled={picked.length === 0 || busy} onClick={() => setReasonFor('return')}>Return</Button>
          </div>
        ) : undefined}
      >
        {loading && rows.length === 0 ? (
          <p className="py-6 text-sm" style={{ color: 'var(--text-muted)' }}>Loading…</p>
        ) : rows.length === 0 ? (
          <EmptyState compact title={tab === 'hold' ? 'Nothing on hold' : tab === 'pending' ? 'Nothing waiting' : 'No decisions yet'}
            description={tab === 'hold' ? 'Rows you put on hold appear here so you can approve them later.' : tab === 'pending' ? 'When HR sends performance incentive amounts for approval they appear here.' : 'Approved, held and returned incentives will be listed here.'} />
        ) : (
          <>
          <div className="flex flex-wrap items-center gap-2 px-4 py-3">{f.controls}</div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left" style={{ color: 'var(--text-muted)', backgroundColor: 'var(--bg-subtle)' }}>
                  {tab !== 'history' && (
                    <th className={th} style={{ width: 40 }}>
                      <Checkbox aria-label="Select all" checked={allSelected} indeterminate={picked.length > 0 && !allSelected}
                        onChange={(c) => setSelected(c ? new Set(approvable.map((r) => r.id)) : new Set())} />
                    </th>
                  )}
                  <th className={th}>Employee</th>
                  <th className={th}>Month</th>
                  <th className={`${th} text-right`}>Company %</th>
                  <th className={`${th} text-right`}>Individual %</th>
                  <th className={`${th} text-right`}>Total %</th>
                  <th className={`${th} text-right`}>Present days</th>
                  <th className={`${th} text-right`}>Amount</th>
                  <th className={th}>{tab === 'pending' ? 'Sent by HR' : tab === 'hold' ? 'Held by' : 'Decision'}</th>
                </tr>
              </thead>
              <tbody>
                {f.filtered.length === 0 && (
                  <tr><td colSpan={9} className="px-3 py-6 text-center text-sm" style={{ color: 'var(--text-muted)' }}>No rows match the filters.</td></tr>
                )}
                {f.filtered.map((r) => (
                  <tr key={r.id} className="border-t" style={{ borderColor: 'var(--border-main)', opacity: r.blockedReason ? 0.7 : 1 }}>
                    {tab !== 'history' && (
                      <td className="px-3 py-2.5" title={r.blockedReason ?? undefined}>
                        <Checkbox aria-label={`Select ${r.employeeName}`} checked={selected.has(r.id)} disabled={!!r.blockedReason} onChange={() => toggle(r.id)} />
                      </td>
                    )}
                    <td className="px-3 py-2.5">
                      <p className="font-medium" style={{ color: 'var(--text-primary)' }}>{r.employeeName}</p>
                      <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{r.employeeCode}{r.department ? ` · ${r.department}` : ''}</p>
                      {r.blockedReason && <p className="mt-0.5 text-[11px]" style={{ color: 'var(--color-warning)' }}>{r.blockedReason}</p>}
                    </td>
                    <td className="px-3 py-2.5 tabular-nums">{MONTHS[r.month - 1]} {r.year}</td>
                    <td className={num}>{r.companyPercent}%</td>
                    <td className={num}>{r.individualPercent}%</td>
                    <td className={num}>{r.totalPercent}%</td>
                    <td className={num}>{r.presentDays}/{r.monthDays}</td>
                    <td className={`${num} font-semibold`} style={{ color: 'var(--text-primary)' }}>{money(r.amount)}</td>
                    <td className="px-3 py-2.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                      {tab === 'pending' ? (
                        <><p>{r.sentBy ?? '—'}</p><p style={{ color: 'var(--text-muted)' }}>{when(r.sentAt)}</p>{r.enteredBy && r.enteredBy !== r.sentBy && <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Entered by {r.enteredBy}</p>}</>
                      ) : (
                        <>
                          <StatusBadge tone={TONE[r.status] ?? 'neutral'}>{LABEL[r.status] ?? r.status}</StatusBadge>
                          <p className="mt-1">{r.decidedBy ?? '—'} · {when(r.decidedAt)}</p>
                          {r.reason && <p style={{ color: 'var(--text-muted)' }}>“{r.reason}”</p>}
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
              {tab !== 'history' && (
                <tfoot>
                  <tr className="border-t font-semibold" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
                    <td colSpan={7} className="px-3 py-2.5 text-right text-xs uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>{f.activeCount > 0 ? 'Filtered total' : 'Queue total'}</td>
                    <td className={num} style={{ color: 'var(--text-primary)' }}>{money(shownTotal)}</td>
                    <td />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
          </>
        )}
      </SectionCard>

      <ConfirmDialog
        title="Approve performance incentives"
        message={`Approve ${picked.length} row${picked.length === 1 ? '' : 's'} totalling ₹${money(pickedTotal)}? Payroll will pay them. If this month's payroll is already calculated, recalculate the run afterwards.`}
        confirmLabel="Approve"
        tone="success"
        isOpen={confirm}
        onConfirm={() => void run('approve')}
        onClose={() => setConfirm(false)}
      />
      <FormModal
        isOpen={reasonFor !== null}
        onClose={() => setReasonFor(null)}
        onSubmit={async (v) => { if (reasonFor) await run(reasonFor, String(v.reason ?? '')); }}
        fields={reasonFields}
        title={reasonFor === 'hold' ? `Put ${picked.length} row${picked.length === 1 ? '' : 's'} on hold` : `Return ${picked.length} row${picked.length === 1 ? '' : 's'} for correction`}
        submitLabel={reasonFor === 'hold' ? 'Hold' : 'Return'}
      />
    </div>
  );
}
