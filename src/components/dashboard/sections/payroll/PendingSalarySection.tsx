/**
 * Payroll Overview → Pending Salary (was /dashboard/pending-salary)
 *
 * Shows every payroll run that has employee lines still on HOLD (attendance
 * not finalized, or no salary revision), grouped by run month. Includes:
 *   • KPI summary strip (total HOLD, total OK, % of run pending, net pay at risk)
 *   • Month tabs (the global Date picks the year and the opening month)
 *   • Employee-level table: who is on HOLD, why, and quick-links to fix —
 *     narrowed by the global Unit / Department / Shift / Employee filters
 */

'use client';

import { chartDrill, inrCol } from '@/components/dashboard/drill/DrillDialog';
import { HideableKpiCard } from '@/components/dashboard/hide/Hideable';
import { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import {
  KPIGrid,
  DataTable,
  Spinner,
  useToast,
  SectionCard,
  StatusBadge,
  StatusFilterTabs,
  statusTone,
  periodStatusTone,
  EmptyState,
} from '@/components/ui';
import { FilterScopeNote } from '@/components/dashboard/filters/DashboardFilterBar';
import { ALL_FILTERS, orgQuery, useOrgMatcher } from '@/components/dashboard/filters/useDashboardFilters';
import type { DashboardSectionProps } from '@/components/dashboard/filters/DashboardSectionsPage';
import type { Column } from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { empId, EMP_ID_LABEL } from '@/lib/employeeId';
import { orgFilterDefs } from '@/components/payroll/orgFilterDefs';

// ─── Types ───────────────────────────────────────────────────────────────────

interface HoldEmployee {
  id: number;
  lineId: number;
  employeeId: number;
  employeeCode: string;
  name: string;
  holdReason: string | null;
  grossEarnings: string;
  /** Net pay withheld: the held line's own net, or — when the hold zeroed the
   *  line (attendance holds) — the employee's latest earlier OK net. */
  netAtRisk: number;
  estimated: boolean;
  attendanceStatus: string | null;
}

interface RunDetailLine {
  id: number; employeeId: number; status: string; holdReason: string | null;
  grossEarnings: string; netSalary: string;
  employee: { id: number; employeeCode: string | null; oldEmployeeCode?: string | null; firstName: string; lastName: string };
}

interface RunDetail {
  id: number; year: number; month: number; status: string;
  lines: RunDetailLine[];
}

/** How many earlier runs to scan for a held employee's last paid net. */
const ESTIMATE_LOOKBACK_RUNS = 6;

interface RunSummary {
  id: number;
  year: number;
  month: number;
  status: string;
  totalLines: number;
  holdLines: number;
  okLines: number;
  netAtRisk: number;
  estimatedCount: number;
}

// ─── Constants ───────────────────────────────────────────────────────────────

const MONTHS = [
  'January','February','March','April','May','June',
  'July','August','September','October','November','December',
];

const now = new Date();

// Run/attendance pills are StatusBadge-driven now — tones come from the
// shared statusTone()/periodStatusTone() maps; only the label text stays local.
const RUN_STATUS_LABEL: Record<string, string> = {
  DRAFT: 'Draft',
  CALCULATED: 'Calculated',
  VALIDATED: 'Validated',
  SUBMITTED: 'Submitted',
  APPROVED: 'Approved',
  POSTED: 'Posted',
  LOCKED: 'Locked',
};

// Tab sets: runs follow the payroll workflow; held employees are keyed by their attendance period state.
const RUN_STATUSES = Object.keys(RUN_STATUS_LABEL);
const ATTENDANCE_STATUSES = ['OPEN', 'FINALIZED', 'FROZEN', 'READY_FOR_PAYROLL'];
const ATTENDANCE_TONES = { open: 'warning', finalized: 'default', frozen: 'success', ready_for_payroll: 'success' } as const;
const getRunStatus = (r: RunSummary) => r.status;
const getAttendanceStatus = (e: HoldEmployee) => e.attendanceStatus;
const HOLD_REASON_DEF: FilterDef<HoldEmployee> = { key: 'holdReason', label: 'Hold Reasons', width: 'w-52', get: (e) => e.holdReason };

// ─── Helpers ─────────────────────────────────────────────────────────────────

function fmt(value: string | number): string {
  const n = typeof value === 'string' ? parseFloat(value) : value;
  if (isNaN(n)) return '₹0';
  return '₹' + n.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export function PendingSalarySection({ filters }: DashboardSectionProps) {
  const toast = useToast();
  const year = filters.year;
  const preferredMonth = filters.month ?? (year === now.getFullYear() ? now.getMonth() + 1 : 12);
  const org = useOrgMatcher(filters);
  const oq = orgQuery(filters);
  const [selectedRunId, setSelectedRunId] = useState<number | null>(null);
  const [runs, setRuns]                   = useState<RunSummary[]>([]);
  // Every run (all years) — the lookback for estimating a held employee's pay.
  const [allRuns, setAllRuns]             = useState<Array<{ id: number; year: number; month: number }>>([]);
  const [allHoldEmployees, setHoldEmployees] = useState<HoldEmployee[]>([]);
  const holdEmployees = useMemo(() => allHoldEmployees.filter((e) => org.matchId(e.employeeId)), [allHoldEmployees, org]);
  const [loading, setLoading]             = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);

  const holdTabs = useStatusTabs(holdEmployees, getAttendanceStatus, { statuses: ATTENDANCE_STATUSES, tones: ATTENDANCE_TONES });
  const runTabs = useStatusTabs(runs, getRunStatus, { statuses: RUN_STATUSES });
  const dir = useEmployeeDirectory();
  const holdFilterDefs = useMemo(
    () => [...orgFilterDefs<HoldEmployee>(dir, (e) => dir.byId.get(e.employeeId)), HOLD_REASON_DEF],
    [dir],
  );
  const holdFilters = useTableFilters(holdTabs.filtered, holdFilterDefs);

  // Load all runs for the selected year
  const fetchRuns = useCallback(async () => {
    setLoading(true);
    try {
      // Org filters narrow each run's line / hold counts server-side.
      const res = await fetch(`/api/payroll/runs${oq ? `?${oq}` : ''}`);
      if (!res.ok) {
        if (res.status === 401) {
          throw new Error('Unauthorized — please log in or re-authenticate.');
        }
        const json = await res.json().catch(() => null);
        throw new Error(json?.error ?? `Failed to fetch payroll runs (HTTP ${res.status})`);
      }
      const { data }: { data: Array<{ id: number; year: number; month: number; status: string; _count: { lines: number }; holdCount?: number }> }
        = await res.json();

      setAllRuns(data.map((r) => ({ id: r.id, year: r.year, month: r.month })));
      const yearRuns = data.filter((r) => r.year === year);
      // holdCount comes with every run, so the On Hold column is filled for
      // all runs, not only the ones that have been opened.
      setRuns(yearRuns.map((r) => {
        const totalLines = r._count?.lines ?? 0;
        const holdLines = r.holdCount ?? 0;
        return {
          id: r.id, year: r.year, month: r.month, status: r.status,
          totalLines, holdLines, okLines: totalLines - holdLines, netAtRisk: 0, estimatedCount: 0,
        };
      }));

      const preferredRun = yearRuns.find((r) => r.month === preferredMonth);
      const auto = preferredRun ?? yearRuns[0];
      if (auto) setSelectedRunId(auto.id);
      else { setSelectedRunId(null); setHoldEmployees([]); }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [year, preferredMonth, toast, oq]);

  // Load detail for selected run
  const fetchRunDetail = useCallback(async (runId: number) => {
    setDetailLoading(true);
    try {
      const res = await fetch(`/api/payroll/runs/${runId}`);
      if (!res.ok) {
        const json = await res.json().catch(() => null);
        throw new Error(json?.error ?? `Failed to fetch run detail (HTTP ${res.status})`);
      }
      const run: RunDetail = await res.json();

      // The run detail lists every line; keep only the filtered employees so
      // the KPIs and the table match the global filters.
      const lines = run.lines.filter((l) => org.matchId(l.employeeId));
      const holdLines = lines.filter((l) => l.status === 'HOLD');

      // A hold for attendance zeroes the line, so its own net is ₹0. For
      // those, estimate from the employee's latest earlier OK line net,
      // scanning back through at most ESTIMATE_LOOKBACK_RUNS earlier runs.
      const atRisk = new Map<number, { amount: number; estimated: boolean }>();
      const needEstimate = new Set<number>();
      for (const l of holdLines) {
        const net = parseFloat(l.netSalary || '0') || 0;
        if (net > 0) atRisk.set(l.employeeId, { amount: net, estimated: false });
        else needEstimate.add(l.employeeId);
      }
      if (needEstimate.size > 0) {
        const periodKey = run.year * 12 + run.month;
        const earlier = allRuns
          .filter((r) => r.year * 12 + r.month < periodKey)
          .sort((a, b) => (b.year * 12 + b.month) - (a.year * 12 + a.month))
          .slice(0, ESTIMATE_LOOKBACK_RUNS);
        for (const prev of earlier) {
          if (needEstimate.size === 0) break;
          try {
            const pr = await fetch(`/api/payroll/runs/${prev.id}`);
            if (!pr.ok) continue;
            const prevRun: RunDetail = await pr.json();
            for (const pl of prevRun.lines) {
              if (pl.status !== 'OK' || !needEstimate.has(pl.employeeId)) continue;
              const net = parseFloat(pl.netSalary || '0') || 0;
              if (net <= 0) continue;
              atRisk.set(pl.employeeId, { amount: net, estimated: true });
              needEstimate.delete(pl.employeeId);
            }
          } catch { /* estimate is best-effort */ }
        }
      }

      setRuns((prev) => prev.map((r) => {
        if (r.id !== runId) return r;
        const hold = holdLines.length;
        const netAtRisk = holdLines.reduce((s, l) => s + (atRisk.get(l.employeeId)?.amount ?? 0), 0);
        const estimatedCount = holdLines.filter((l) => atRisk.get(l.employeeId)?.estimated).length;
        return { ...r, holdLines: hold, okLines: lines.length - hold, totalLines: lines.length, netAtRisk, estimatedCount };
      }));

      // Fetch attendance status for hold employees
      let attMap: Record<number, string> = {};
      if (holdLines.length > 0) {
        try {
          const attRes = await fetch(`/api/workforce/attendance/monthly?year=${run.year}&month=${run.month}`);
          if (attRes.ok) {
            const attData: { data: Array<{ employeeId: number; summary: { status: string } | null }> }
              = await attRes.json();
            attMap = Object.fromEntries(attData.data.map((e) => [e.employeeId, e.summary?.status ?? 'OPEN']));
          }
        } catch { /* non-critical */ }
      }

      setHoldEmployees(holdLines.map((l) => ({
        id: l.id,
        lineId: l.id, employeeId: l.employee.id,
        employeeCode: empId(l.employee),
        name: `${l.employee.firstName} ${l.employee.lastName}`.trim(),
        holdReason: l.holdReason,
        grossEarnings: l.grossEarnings,
        netAtRisk: atRisk.get(l.employeeId)?.amount ?? 0,
        estimated: atRisk.get(l.employeeId)?.estimated ?? false,
        attendanceStatus: attMap[l.employee.id] ?? null,
      })));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setDetailLoading(false);
    }
  }, [toast, allRuns, org]);

  useEffect(() => { fetchRuns(); }, [fetchRuns]);
  useEffect(() => { if (selectedRunId !== null) fetchRunDetail(selectedRunId); }, [selectedRunId, fetchRunDetail]);

  // Derived values
  const selectedRun    = runs.find((r) => r.id === selectedRunId) ?? null;
  const totalHold      = selectedRun?.holdLines ?? 0;
  const totalOk        = selectedRun?.okLines   ?? 0;
  const totalEmployees = (selectedRun?.totalLines ?? 0) || totalHold + totalOk;
  const pctPending     = totalEmployees > 0 ? Math.round((totalHold / totalEmployees) * 100) : 0;
  const netAtRisk      = selectedRun?.netAtRisk ?? 0;
  const estimatedCount = selectedRun?.estimatedCount ?? 0;

  const holdDrill = chartDrill('', holdEmployees, [{ key: 'employeeCode', label: EMP_ID_LABEL }, { key: 'name', label: 'Employee' }, { key: 'holdReason', label: 'Hold Reason' }, { key: 'attendanceStatus', label: 'Attendance' }, { key: 'netAtRisk', label: 'Net at Risk', format: inrCol, align: 'right' }], { fullPageHref: '/payroll/processing/salary', fullPageLabel: 'Open Payroll Run', emptyMessage: 'Nobody matching the filters is on hold in this run.' });

  // Table columns
  const columns: Column<HoldEmployee>[] = [
    {
      key: 'employeeCode', label: EMP_ID_LABEL,
      render: (row) => (
        <span className="font-mono text-xs" style={{ color: 'var(--text-muted)' }}>
          {row.employeeCode}
        </span>
      ),
    },
    {
      key: 'name', label: 'Employee',
      render: (row) => (
        <span className="font-medium" style={{ color: 'var(--text-primary)' }}>{row.name}</span>
      ),
    },
    {
      key: 'holdReason', label: 'Hold Reason',
      render: (row) => (
        <span className="text-sm" style={{ color: 'var(--color-danger)' }}>{row.holdReason ?? '—'}</span>
      ),
    },
    {
      key: 'attendanceStatus', label: 'Attendance',
      render: (row) => {
        const s = row.attendanceStatus;
        if (!s) return <span style={{ color: 'var(--text-muted)' }}>—</span>;
        return <StatusBadge tone={periodStatusTone(s)}>{s}</StatusBadge>;
      },
    },
    {
      key: 'netAtRisk', label: 'Net at Risk', className: 'text-right',
      render: (row) => (
        <span className="font-medium tabular-nums" style={{ color: 'var(--text-primary)' }}>
          {row.netAtRisk > 0 ? fmt(row.netAtRisk) : '—'}
          {row.estimated && (
            <span className="ml-1 text-[10px] font-normal" style={{ color: 'var(--text-muted)' }} title="Estimated from the last paid month">est.</span>
          )}
        </span>
      ),
    },
    {
      key: 'action', label: 'Fix',
      render: (row) => {
        const s = row.attendanceStatus;
        if (!s || s === 'OPEN') {
          return (
            <Link href="/workforce/attendance/monthly"
              className="text-xs font-semibold hover:underline" style={{ color: 'var(--primary)' }}>
              Finalize Attendance →
            </Link>
          );
        }
        return (
          <Link href="/payroll/processing/salary"
            className="text-xs font-semibold hover:underline" style={{ color: 'var(--primary)' }}>
            Recalculate →
          </Link>
        );
      },
    },
  ];

  // All-runs overview — row click of the old table is now the explicit
  // "View" action column (same handler: select that run).
  const runColumns: Column<RunSummary>[] = [
    {
      key: 'month', label: 'Month',
      render: (r) => (
        <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
          {MONTHS[r.month - 1]} {r.year}
        </span>
      ),
    },
    {
      key: 'status', label: 'Status',
      render: (r) => (
        <StatusBadge tone={statusTone(r.status)}>{RUN_STATUS_LABEL[r.status] ?? r.status}</StatusBadge>
      ),
    },
    { key: 'totalLines', label: 'Employees', numeric: true },
    {
      key: 'holdLines', label: 'On Hold', numeric: true,
      render: (r) =>
        r.holdLines > 0 ? (
          <StatusBadge tone="danger">{r.holdLines}</StatusBadge>
        ) : r.totalLines > 0 ? (
          <StatusBadge tone="success">✓ Clear</StatusBadge>
        ) : (
          <span style={{ color: 'var(--text-muted)' }}>—</span>
        ),
    },
    {
      key: 'id', label: '',
      render: (r) => (
        <button type="button" onClick={() => setSelectedRunId(r.id)}
          className="cursor-pointer text-xs font-medium hover:underline" style={{ color: 'var(--primary)' }}>
          View
        </button>
      ),
    },
  ];

  // Render
  return (
    <div className="space-y-6">
      <FilterScopeNote filters={filters} applies={ALL_FILTERS} monthly />

      {loading ? (
        <div className="flex items-center justify-center py-16"><Spinner /></div>
      ) : runs.length === 0 ? (
        <SectionCard>
          <EmptyState
            title={`No payroll runs found for ${year}.`}
            action={
              <Link href="/payroll/processing/salary"
                className="inline-block rounded-full px-5 py-2 text-sm font-semibold text-white"
                style={{ backgroundColor: 'var(--primary)' }}>
                Create a Payroll Run →
              </Link>
            }
          />
        </SectionCard>
      ) : (
        <>
          {/* Month tab strip */}
          <div className="flex flex-wrap gap-2">
            {runs.map((r) => {
              const isSelected = r.id === selectedRunId;
              return (
                <button key={r.id} onClick={() => setSelectedRunId(r.id)}
                  className="flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium transition"
                  style={{
                    backgroundColor: isSelected ? 'var(--primary)' : 'var(--bg-card)',
                    color: isSelected ? 'var(--primary-foreground)' : 'var(--text-primary)',
                    borderColor: isSelected ? 'var(--primary)' : 'var(--border-main)',
                  }}>
                  {MONTHS[r.month - 1]}
                  {isSelected ? (
                    <span className="rounded-full px-1.5 py-0.5 text-[10px] font-bold"
                      style={{ backgroundColor: 'rgba(255,255,255,0.25)', color: 'var(--primary-foreground)' }}>
                      {r.status}
                    </span>
                  ) : (
                    <StatusBadge tone={statusTone(r.status)}>{r.status}</StatusBadge>
                  )}
                </button>
              );
            })}
          </div>

          {/* KPI cards */}
          <KPIGrid>
            <HideableKpiCard
              drill={holdDrill}
              label="Employees on Hold"
              value={totalHold}
              tone={totalHold > 0 ? 'danger' : 'success'}
              subtitle={totalHold > 0 ? `${pctPending}% of this run's employees` : 'All cleared ✓'}
              icon={
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
                </svg>
              }
            />
            <HideableKpiCard
              drill={holdDrill}
              label="Salary Cleared"
              value={totalOk}
              tone="success"
              subtitle={`of ${totalEmployees} employees in this run`}
              icon={
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <polyline points="20 6 9 17 4 12"/>
                </svg>
              }
            />
            <HideableKpiCard
              drill={holdDrill}
              label={estimatedCount > 0 ? 'Net Pay at Risk (est.)' : 'Net Pay at Risk'}
              value={fmt(netAtRisk)}
              tone={netAtRisk > 0 ? 'warning' : 'success'}
              subtitle={
                estimatedCount > 0
                  ? `Held net pay · ${estimatedCount} estimated from last paid month`
                  : 'Net pay of HOLD employees'
              }
              icon={
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <line x1="12" y1="1" x2="12" y2="23"/>
                  <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>
                </svg>
              }
            />
            <HideableKpiCard
              drill={holdDrill}
              label="Run Status"
              value={selectedRun?.status ?? '—'}
              tone={selectedRun?.status === 'LOCKED' ? 'danger' : selectedRun?.status === 'APPROVED' ? 'info' : selectedRun?.status === 'CALCULATED' ? 'warning' : 'info'}
              subtitle={selectedRun ? `${MONTHS[selectedRun.month - 1]} ${selectedRun.year}` : '—'}
              icon={
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/>
                  <line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>
                </svg>
              }
            />
          </KPIGrid>

          {/* HOLD table */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
                Employees on Hold
                {totalHold > 0 && <StatusBadge tone="danger">{totalHold}</StatusBadge>}
              </h2>
              <Link href="/payroll/processing/salary"
                className="rounded-lg border px-3 py-1.5 text-xs font-medium transition hover:bg-[var(--bg-hover)]"
                style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)', backgroundColor: 'var(--bg-card)' }}>
                Open Payroll Run →
              </Link>
            </div>

            {detailLoading ? (
              <div className="flex items-center justify-center py-10"><Spinner /></div>
            ) : totalHold === 0 ? (
              <SectionCard>
                <EmptyState
                  title="All employees cleared"
                  description={`No pending salary for ${selectedRun ? `${MONTHS[selectedRun.month - 1]} ${selectedRun.year}` : 'this period'}.`}
                  icon={
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                      <polyline points="20 6 9 17 4 12"/>
                    </svg>
                  }
                />
              </SectionCard>
            ) : (
              <>
                <StatusFilterTabs tabs={holdTabs} className="" />
                <DataTable
                  variant="card"
                  columns={columns}
                  data={holdFilters.filtered}
                  filters={holdFilters.controls}
                  loading={false}
                  emptyMessage={holdTabs.value ? `No on-hold employees with ${holdTabs.value.replace(/_/g, ' ')} attendance.` : 'No employees on hold.'}
                  rowKey={(r) => r.lineId}
                />
              </>
            )}
          </div>

          {/* All-runs overview table */}
          {runs.length > 1 && (
            <div className="space-y-2">
              <h2 className="text-sm font-semibold" style={{ color: 'var(--text-muted)' }}>
                All Runs — {year}
              </h2>
              <StatusFilterTabs tabs={runTabs} className="" />
              <DataTable
                variant="card"
                columns={runColumns}
                data={runTabs.filtered}
                loading={false}
                emptyMessage={runTabs.value ? `No ${runTabs.value} payroll runs.` : 'No payroll runs.'}
              />
            </div>
          )}
        </>
      )}
    </div>
  );
}
