/**
 * Org-wide HR dashboard rendered on `/`.
 *
 * Everything on this page comes from one call to /api/dashboard/overview —
 * the panels below slice that single payload rather than each fetching their
 * own endpoint. Any slice that came back empty renders PanelEmpty instead of
 * a chart, so a sparse database reads as "no data yet" and never as an
 * invented figure.
 *
 * Every chart is one of the shared components in @/components/ui/ReportCharts,
 * ported from the Suki Tools module — so tooltips, grids, bar caps and the
 * entrance animation match across both apps and the series colour follows the
 * live theme accent. Status colours (present/leave/absent, approved/pending/
 * rejected) stay as CSS theme tokens, since those carry meaning and must not
 * change when the accent does.
 */

'use client';

import Link from 'next/link';
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DashboardExport } from '@/components/dashboard/filters/DashboardExport';
import { DashboardFilterBar, FilterScopeNote } from '@/components/dashboard/filters/DashboardFilterBar';
import { HideScope, Hideable } from '@/components/dashboard/hide/Hideable';
import { DrillDialog, chartDrill, type DrillState } from '@/components/dashboard/drill/DrillDialog';
import { withBack } from '@/components/layout/BackToDashboardBar';
import { ALL_FILTERS, orgQuery, rangeQuery, useDashboardFilters, useOrgMatcher } from '@/components/dashboard/filters/useDashboardFilters';
import {
  ReportBulletChart,
} from '@/components/ui/ReportCharts';
import { OverlayModal } from '@/components/ui/OverlayModal';
import EmployeeAvatar from '@/components/employees/EmployeeAvatar';
import { StatusBadge, statusTone, toneColors } from '@/components/ui';
import { empId, EMP_ID_LABEL } from '@/lib/employeeId';
import { Panel, PanelEmpty, Row } from './Panel';
import { DashboardStatCard } from './DashboardStatCard';
import { AttendanceOverviewChart } from './AttendanceOverviewChart';
import { AttendanceTodayPanel } from './AttendanceTodayPanel';
import { monthShare } from '@/lib/dashboardProRate';
import { DepartmentHeadcountPanel } from './DepartmentHeadcountPanel';
import { OvertimePanel } from './OvertimePanel';
import type { OverviewData } from './types';

/**
 * Fields the overview API added after `OverviewData` was written. All are
 * optional so an older payload still renders (with the old fallbacks).
 */
type OverviewPayload = Omit<OverviewData, 'attendanceToday' | 'salaryCost' | 'statutory' | 'payrollRun' | 'attrition'> & {
  attendanceToday: OverviewData['attendanceToday'] & { other?: number; off?: number; counted?: number };
  salaryCost: Array<OverviewData['salaryCost'][number] & { totalEarnings?: number }>;
  statutory: (NonNullable<OverviewData['statutory']> & { epsEmployer?: number }) | null;
  payrollRun: (NonNullable<OverviewData['payrollRun']> & {
    payAtRiskEstimate?: number;
    holdLinesWithoutHistory?: number;
  }) | null;
  attrition: OverviewData['attrition'] & {
    joins12m?: number;
    openingHeadcount?: number;
    closingHeadcount?: number;
    averageHeadcount?: number;
    exits?: Array<{ employeeId: number; employeeCode: string; oldEmployeeCode?: string | null; name: string; department: string; exitDate: string }>;
  };
  leaveToday?: LeaveTodayRow[];
  salaryCostByDept?: { year: number; month: number; rows: Array<{ department: string; employees: number; gross: number; totalEarnings: number; ot: number; net: number }> } | null;
  punchedInRange?: {
    total: number; days: number; avgPerDay: number; byDay: Array<{ date: string; count: number }>;
    rows?: Array<{ date: string; employeeId: number; employeeCode: string; oldEmployeeCode?: string | null; name: string; department: string; inTime: string | null; outTime: string | null }>;
  } | null;
  leaveInRange?: Array<LeaveTodayRow & { days: number }> | null;
  attendanceRows?: Array<{ date: string; status: string; lateMinutes: number; inTime: string | null; outTime: string | null; employeeId: number; employeeCode: string; oldEmployeeCode?: string | null; name: string; department: string }> | null;
  absentInRange?: Array<{ date: string; status: string; employeeId: number; employeeCode: string; oldEmployeeCode?: string | null; name: string; department: string }> | null;
};

interface HeadcountMember {
  employeeId: number;
  employeeCode: string;
  oldEmployeeCode?: string | null;
  name: string;
  department: string;
  designation: string;
  unit: string;
}

interface LeaveTodayRow {
  employeeId: number;
  employeeCode: string;
  oldEmployeeCode?: string | null;
  name: string;
  department: string;
  leaveType: string;
  from: string;
  to: string;
  halfDay: boolean;
}

// ── formatting ───────────────────────────────────────────────────────────────

const nf = new Intl.NumberFormat('en-IN');

/**
 * Status colours. Recharts writes these straight into SVG fills and cannot
 * resolve `var(--color-success)`, so they are literals rather than theme tokens.
 * They must not follow the accent: green/amber/red mean approved/pending/
 * rejected regardless of which theme is on.
 */
const SUCCESS = '#10b981';
const WARNING = '#f59e0b';
const DANGER = '#f43f5e';

const LEAVE_SERIES = [
  { key: 'approved', name: 'Approved', label: 'Approved', color: SUCCESS },
  { key: 'pending', name: 'Pending', label: 'Pending', color: WARNING },
  { key: 'rejected', name: 'Rejected', label: 'Rejected', color: DANGER },
];

/** ₹ in Indian short scale — what an Indian payroll reader expects to see. */
function inrShort(n: number) {
  if (n >= 1e7) return `₹${(n / 1e7).toFixed(2)} Cr`;
  if (n >= 1e5) return `₹${(n / 1e5).toFixed(2)} L`;
  return `₹${nf.format(Math.round(n))}`;
}

function inr(n: number) {
  return `₹${nf.format(Math.round(n))}`;
}

/** 'Sep 2026' — same label the payroll pages print for a run period. */
function runMonth(year: number, month: number) {
  return new Date(Date.UTC(year, month - 1, 1))
    .toLocaleString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/** "Full view →" on a summary tile — opens the matching HR / Payroll Overview section. */
function FullViewLink({ href, onData }: { href: string; onData?: () => void }) {
  return (
    <span className="flex items-center gap-3">
      {onData && (
        <button type="button" onClick={onData} className="cursor-pointer text-[11px] font-semibold hover:underline" style={{ color: 'var(--text-secondary)' }}>
          View data
        </button>
      )}
      <Link href={href} className="text-[11px] font-semibold hover:underline" style={{ color: 'var(--primary)' }}>
        Full view →
      </Link>
    </span>
  );
}

// ── page ─────────────────────────────────────────────────────────────────────

/**
 * Admin Overview (menu: Dashboard → Admin Overview). The global filter bar
 * reads the URL, so the page body sits in a Suspense boundary.
 */
export default function OverviewDashboard() {
  return (
    <Suspense fallback={null}>
      <OverviewDashboardInner />
    </Suspense>
  );
}

function OverviewDashboardInner() {
  const { filters, setFilter, setRange, reset, params } = useDashboardFilters();
  const org = useOrgMatcher(filters);
  // Global Date range → the Overtime panel's From/To.
  const otRange = useMemo(() => ({ from: filters.from, to: filters.to }), [filters.from, filters.to]);
  const orgMatch = org.isActive ? org.matchCode : undefined;
  const exportRef = useRef<HTMLDivElement>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- each KPI's rows have their own shape
  const [drill, setDrill] = useState<DrillState<any> | null>(null);
  // Org filters go to every request below; the payload comes back scoped.
  const oq = orgQuery(filters);

  const [data, setData] = useState<OverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Clicked bar in the Salary Cost Trend — drives the run-breakdown dialog.
  const [salarySel, setSalarySel] = useState<{
    label: string; gross: number; totalEarnings: number; net: number; ot: number;
  } | null>(null);
  // The overview payload only details the newest run; the processing-status
  // list comes from the same endpoint the real page uses, fetched in
  // parallel so the payroll panel mirrors it (status badge, employees, hold).
  const [payrollRuns, setPayrollRuns] = useState<Array<{
    id: number; year: number; month: number; status: string;
    _count: { lines: number }; holdCount?: number;
  }> | null>(null);
  // Bumped by Retry — the effect below is the only place that fetches, so a
  // retry is a re-run of it rather than a second code path.
  const [attempt, setAttempt] = useState(0);
  // The signed-in employee — for the "Welcome back, <name>" greeting and the
  // avatar beside it (photo when uploaded, initials disc otherwise).
  const [firstName, setFirstName] = useState<string | null>(null);
  const [lastName, setLastName] = useState<string>('');
  const [photoPath, setPhotoPath] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/auth/me')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((j) => {
        if (cancelled) return;
        const full: string | null = j.employeeName ?? j.email?.split('@')[0] ?? null;
        const first = full?.trim().split(/\s+/)[0];
        // Employee names are stored ALL-CAPS; email prefixes are lowercase —
        // a greeting reads better title-cased either way.
        setFirstName(first ? first.charAt(0).toUpperCase() + first.slice(1).toLowerCase() : null);
        setLastName(j.employeeLastName ?? '');
        setPhotoPath(j.employeePhotoPath ?? null);
      })
      .catch(() => { /* greeting just falls back to "Welcome back" */ });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/dashboard/overview?${rangeQuery(filters)}${oq ? `&${oq}` : ''}`);
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          // The permission gate returns `required` and `roleId` alongside the
          // message — surfacing them turns "Forbidden" into something an admin
          // can actually act on (which permission, which role).
          const detail = [
            body.required ? `needs ${body.required}` : null,
            body.roleId !== undefined ? `role #${body.roleId}` : null,
          ].filter(Boolean).join(' · ');
          throw new Error(
            `${body.error ?? `Request failed (${res.status})`}${detail ? ` (${detail})` : ''}`
          );
        }
        const json = await res.json();
        if (!cancelled) { setData(json); setError(null); }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Could not load dashboard');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the range is filters.from / filters.to
  }, [attempt, oq, filters.from, filters.to]);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/payroll/runs${oq ? `?${oq}` : ''}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((j) => {
        if (!cancelled) setPayrollRuns((j.data ?? []).slice(0, 5));
      })
      .catch(() => {
        // Keep the single-run overview view as the fallback on any failure.
        if (!cancelled) setPayrollRuns([]);
      });
    return () => { cancelled = true; };
  }, [oq]);

  const retry = useCallback(() => {
    setLoading(true);
    setAttempt((a) => a + 1);
  }, []);

  if (loading) {
    return (
      <div className="w-full space-y-5">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="card h-[132px] animate-pulse" />
          ))}
        </div>
        <div className="grid gap-5 lg:grid-cols-2">
          {[1, 2].map((i) => <div key={i} className="card h-[340px] animate-pulse" />)}
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="w-full">
        <div className="card p-6">
          <h2 className="text-[15px] font-bold" style={{ color: 'var(--text-primary)' }}>
            Dashboard unavailable
          </h2>
          <p className="mt-2 text-[13px]" style={{ color: 'var(--text-muted)' }}>
            {error ?? 'No data returned.'}
          </p>
          <button
            type="button"
            onClick={retry}
            className="mt-4 rounded-full border px-4 py-2 text-[12px] font-semibold"
            style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  const { headcount, attendanceToday, pendingApprovals,
          leaveByStatus, salaryCost, statutory,
          settledRun, payrollRun, attrition } = data;

  // The newest run is often an empty draft for the month ahead, so the money
  // KPI reports the last run that was actually calculated.
  const latestCost = [...salaryCost].reverse().find((c) => c.gross > 0) ?? null;
  // Gross holds recurring components only; OT and other earnings sit in
  // otherEarningsTotal, so the cost figure is gross + other earnings.
  const earningsOf = (c: { gross: number; totalEarnings?: number }) => c.totalEarnings ?? c.gross;
  // A run covers a whole month: with a range, the latest run is shown pro-rata
  // (days of that month inside the range ÷ days in the month), like Payroll Overview.
  const costRange = (data as { range?: { from: string; to: string } | null }).range ?? null;
  const costShare = latestCost && costRange && latestCost.year && latestCost.month
    ? monthShare(latestCost.year, latestCost.month, costRange.from, costRange.to)
    : null;
  const costFactor = costShare ? costShare.factor : 1;
  const asOf = new Date(data.asOf).toLocaleString('en-IN', {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });

  // Employer PF = EPF (pfEmployer) + EPS (epsEmployer, its own column).
  const pfEmployerTotal = statutory ? statutory.pfEmployer + (statutory.epsEmployer ?? 0) : 0;
  const statutoryTotal = statutory
    ? statutory.pfEmployee + pfEmployerTotal + statutory.esiEmployee +
      statutory.esiEmployer + statutory.professionalTax + statutory.tds
    : 0;
  const statutoryEmployeeShare = statutory
    ? statutory.pfEmployee + statutory.esiEmployee + statutory.professionalTax + statutory.tds
    : 0;
  const statutoryEmployerShare = statutoryTotal - statutoryEmployeeShare;

  const hasAttrition = attrition.months.some((m) => m.exits > 0);
  const punchedIn = (attendanceToday as { punchedIn?: number }).punchedIn ?? null;
  const leaveToday = data.leaveToday ?? [];

  // ── KPI drill-downs: the filtered records, plus the owning page with the
  //    same filters applied. ──────────────────────────────────────────────
  // The day snapshots are taken on the range's end date (the API caps it at today).
  const todayIso = (data as { range?: { to: string } | null }).range?.to ?? data.asOf.slice(0, 10);
  /** "today" or the snapshot date when the range ends earlier. */
  const dayLabel = todayIso === new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10) ? 'today' : `on ${todayIso}`;
  // A multi-day range turns Punched In and On Leave from end-date snapshots
  // into range figures; a single date keeps the snapshot.
  const rangeSpan = (data as { range?: { from: string; to: string } | null }).range;
  const isRange = !!rangeSpan && rangeSpan.from !== rangeSpan.to;
  const rangeLabel = rangeSpan ? `${rangeSpan.from} → ${rangeSpan.to}` : '';
  const attendanceRangeData = (data as { attendanceRange?: { present: number; absent: number; leave: number; other: number; marked: number; counted: number; rate: number | null } | null }).attendanceRange ?? null;
  const punchRange = isRange ? data.punchedInRange ?? null : null;
  const leaveRange = isRange ? data.leaveInRange ?? null : null;
  // Who did not punch in (absent / LOP / leave / permission) across the range — the On Leave card and dialog.
  const absentRows = data.absentInRange ?? null;
  const attendanceDayRows = data.attendanceRows ?? null;
  const lateRangeCount = attendanceDayRows ? attendanceDayRows.filter((r) => ['Present', 'HalfDay', 'OnDuty'].includes(r.status) && r.lateMinutes > 0).length : 0;
  const absentEmployees = absentRows ? new Set(absentRows.map((r) => r.employeeId)).size : 0;
  const absentDayCount = absentRows ? absentRows.filter((r) => r.status === 'Absent' || r.status === 'LOP').length : 0;
  const noPunchCount = absentRows ? absentRows.filter((r) => r.status === 'NoRecord').length : 0;
  const leaveDayCount = absentRows ? absentRows.length - absentDayCount - noPunchCount : 0;
  const leaveRangeEmployees = leaveRange ? new Set(leaveRange.map((l) => l.employeeId)).size : 0;
  const leaveRangeDays = leaveRange ? leaveRange.reduce((s, l) => s + l.days, 0) : 0;
  /** The dashboard's own filter params, for links back into HR / Payroll Overview. */
  const dashQs = (section: string) => {
    const q = new URLSearchParams(params.toString());
    q.set('section', section);
    return q.toString();
  };
  /** The same filters under the names module pages read (lib/dashboardOrgFilter). */
  const orgParams = (empKey = 'employeeId') => {
    const q = new URLSearchParams();
    if (filters.unit) q.set('unitId', filters.unit);
    if (filters.department) q.set('departmentId', filters.department);
    if (filters.shift) q.set('shiftId', filters.shift);
    if (filters.employee) q.set(empKey, filters.employee);
    return q;
  };
  /**
   * "Open Daily Attendance" from a KPI popup: the same unit / department /
   * shift / employee, the range's last day (the page shows one day), and the
   * KPI's own filter (status=__punchedIn …) so the page opens already narrowed.
   */
  const dailyHref = (status?: string) => {
    const q = orgParams('onlyEmployeeId');
    q.set('date', todayIso);
    if (status) q.set('status', status);
    return `/workforce/attendance/daily?${q}`;
  };
  /** A global Unit / Department filter's name (the chart's pickers use names). */
  const orgName = (pick: 'unit' | 'department') => {
    const id = filters[pick];
    if (!id) return undefined;
    for (const e of org.dir.byId.values()) {
      if (String(pick === 'unit' ? e.unitId : e.departmentId) === id) return pick === 'unit' ? e.unit : e.department;
    }
    return undefined;
  };
  const empName = (e: { firstName: string; lastName?: string | null }) => `${e.firstName} ${e.lastName ?? ''}`.trim();

  const openHeadcount = () => {
    type Emp = {
      id: number; employeeCode: string; oldEmployeeCode?: string | null; firstName: string; lastName: string | null; status?: string; isActive?: boolean;
      jobInfos?: Array<{ department?: { name: string } | null; designation?: { name: string } | null; unit?: { name: string } | null }>;
    };
    const linkQ = orgParams();
    linkQ.delete('employeeId');
    linkQ.set('status', 'active');
    const base = {
      title: 'Total Headcount',
      subtitle: 'Active employees matching the dashboard filters',
      fullPageHref: filters.employee ? `/employees/${filters.employee}` : `/employees?${linkQ}`,
      fullPageLabel: 'Open Employees',
    };
    const columns = [
      { label: EMP_ID_LABEL, value: (e: Emp) => empId(e) },
      { label: 'Employee', value: (e: Emp) => empName(e) },
      { label: 'Department', value: (e: Emp) => e.jobInfos?.[0]?.department?.name ?? '—' },
      { label: 'Designation', value: (e: Emp) => e.jobInfos?.[0]?.designation?.name ?? '—' },
      { label: 'Unit', value: (e: Emp) => e.jobInfos?.[0]?.unit?.name ?? '—' },
    ];
    // The API returns the people behind the figure, so the list always matches the count (and the "as on" date).
    const members = (data.headcount as { members?: HeadcountMember[] }).members;
    if (members) {
      const rows = [...members].sort((a, b) => a.department.localeCompare(b.department) || empId(a).localeCompare(empId(b)));
      const perDept = new Map<string, number>();
      for (const m of rows) perDept.set(m.department, (perDept.get(m.department) ?? 0) + 1);
      setDrill({
        ...base,
        subtitle: `Active employees by department · as on ${todayIso} · ${rows.length} in ${perDept.size} department${perDept.size === 1 ? '' : 's'}`,
        groupBy: (m: HeadcountMember) => m.department,
        groupLabel: (k: string, n: number) => `${k} · ${n} employee${n === 1 ? '' : 's'}`,
        columns: [
          { label: EMP_ID_LABEL, value: (m: HeadcountMember) => empId(m) },
          { label: 'Employee', value: (m: HeadcountMember) => m.name },
          { label: 'Designation', value: (m: HeadcountMember) => m.designation },
          { label: 'Unit', value: (m: HeadcountMember) => m.unit },
        ],
        rows,
      });
      return;
    }
    setDrill({ ...base, columns, rows: null, loading: true });
    const apiQ = orgParams();
    apiQ.delete('employeeId');
    fetch(`/api/employees?limit=2000&${apiQ}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((j: { data?: Emp[] }) => {
        // Same "active" rule as the headcount figure: active flag on, not a leaver.
        const rows = (j.data ?? [])
          .filter((e) => e.isActive !== false && !['terminated', 'resigned'].includes(e.status ?? ''))
          .filter((e) => !filters.employee || String(e.id) === filters.employee)
          .sort((a, b) => a.employeeCode.localeCompare(b.employeeCode));
        setDrill({ ...base, columns, rows });
      })
      .catch((e) => setDrill({ ...base, columns, rows: [], error: e instanceof Error ? e.message : 'Could not load employees' }));
  };

  const openPunchedIn = () => {
    if (punchRange?.rows && punchRange.rows.length > 0) {
      const rows = [...punchRange.rows].sort((a, b) => a.date.localeCompare(b.date) || empId(a).localeCompare(empId(b)));
      type PRow = (typeof rows)[number];
      setDrill({
        title: 'Total Punched In',
        subtitle: `Who punched in each day · ${rangeLabel} · average ${punchRange.avgPerDay} a day`,
        rows,
        groupBy: (r: PRow) => r.date,
        groupLabel: (k: string, n: number) => `${k} · ${n} punched in`,
        columns: [
          { label: EMP_ID_LABEL, value: (r: PRow) => empId(r) },
          { label: 'Employee', value: (r: PRow) => r.name },
          { label: 'Department', value: (r: PRow) => r.department },
          { label: 'In', value: (r: PRow) => r.inTime ?? '—' },
          { label: 'Out', value: (r: PRow) => r.outTime ?? '—' },
        ],
        emptyMessage: 'Nobody matching the filters punched in during these dates.',
        fullPageHref: dailyHref('__punchedIn'),
        fullPageLabel: 'Open Daily Attendance',
      });
      return;
    }
    if (punchRange) {
      setDrill({
        title: 'Total Punched In',
        subtitle: `In-punches per day · ${rangeLabel} · average ${punchRange.avgPerDay} a day`,
        rows: punchRange.byDay,
        columns: [
          { label: 'Date', value: (d: { date: string; count: number }) => d.date },
          { label: 'Punched In', value: (d: { date: string; count: number }) => d.count, align: 'right' as const },
        ],
        emptyMessage: 'Nobody matching the filters punched in during these dates.',
        fullPageHref: dailyHref('__punchedIn'),
        fullPageLabel: 'Open Daily Attendance',
      });
      return;
    }
    type Row = {
      employeeId: number; status: string; inTime: string | null; outTime: string | null; lateMinutes: number | null;
      employee?: { employeeCode: string; oldEmployeeCode?: string | null; firstName: string; lastName: string | null } | null;
    };
    // inTime/outTime are wall-clock values stored as UTC ("09:30" = 09:30 at the
    // workplace) — read them in UTC, as Daily Attendance does, or the browser's
    // timezone shifts them (IST showed 09:30 as 03:00 pm).
    const time = (t: string | null) => (t ? new Date(t).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }) : '—');
    const base = {
      title: 'Total Punched In',
      subtitle: `Employees with an in-punch on ${todayIso}`,
      fullPageHref: dailyHref('__punchedIn'),
      fullPageLabel: 'Open Daily Attendance',
      emptyMessage: 'Nobody matching the filters has punched in today.',
    };
    const columns = [
      { label: EMP_ID_LABEL, value: (r: Row) => (r.employee ? empId(r.employee) : '—') },
      { label: 'Employee', value: (r: Row) => (r.employee ? empName(r.employee) : '—') },
      { label: 'In', value: (r: Row) => time(r.inTime) },
      { label: 'Out', value: (r: Row) => time(r.outTime) },
      { label: 'Late', value: (r: Row) => (r.lateMinutes ? `${r.lateMinutes}m` : '—'), align: 'right' as const },
      { label: 'Status', value: (r: Row) => r.status },
    ];
    setDrill({ ...base, columns, rows: null, loading: true });
    fetch(`/api/workforce/attendance/daily?date=${todayIso}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((j: { data?: Array<Row & { lateAfterGraceMinutes?: number }> }) => {
        const rows = (j.data ?? [])
          .filter((r) => r.inTime && (!orgMatch || (!!r.employee && orgMatch(r.employee.employeeCode))))
          // Late-in after the shift grace, as Daily Attendance shows it.
          .map((r) => ({ ...r, lateMinutes: r.lateAfterGraceMinutes ?? r.lateMinutes }));
        setDrill({ ...base, columns, rows });
      })
      .catch((e) => setDrill({ ...base, columns, rows: [], error: e instanceof Error ? e.message : 'Could not load attendance' }));
  };

  /** The people behind one slice of the Attendance gauge, listed under each date of the range. */
  // Not punched in = absent (display only): on the gauge, add the no-record days to Absent.
  const gaugeRange = attendanceRangeData
    ? {
        ...attendanceRangeData,
        late: lateRangeCount,
        absent: attendanceRangeData.absent + noPunchCount,
        marked: attendanceRangeData.marked + noPunchCount,
        counted: attendanceRangeData.counted + noPunchCount,
        rate: attendanceRangeData.counted + noPunchCount > 0 ? Number(((attendanceRangeData.present / (attendanceRangeData.counted + noPunchCount)) * 100).toFixed(1)) : null,
      }
    : null;

  const openAttendanceStatus = (key: string) => {
    if (!attendanceDayRows) return;
    type AR = (typeof attendanceDayRows)[number];
    const PRESENT = ['Present', 'HalfDay', 'OnDuty'];
    const bucket = (r: AR) =>
      PRESENT.includes(r.status) ? (r.lateMinutes > 0 ? 'late' : 'present')
        : ['Leave', 'Permission'].includes(r.status) ? 'leave'
        : ['Absent', 'LOP'].includes(r.status) ? 'absent' : 'other';
    const titles: Record<string, string> = { present: 'Present', late: 'Late arrivals', leave: 'On Leave', absent: 'Absent', other: 'Other (week-off / holiday / missing punch)' };
    // Employees with no record on a marked day are absent: add them to the Absent list.
    const noPunch: AR[] = key === 'absent' && absentRows
      ? absentRows.filter((r) => r.status === 'NoRecord').map((r) => ({ ...r, status: 'NoRecord', lateMinutes: 0, inTime: null, outTime: null }))
      : [];
    const rows = [...attendanceDayRows.filter((r) => bucket(r) === key), ...noPunch]
      .sort((a, b) => a.date.localeCompare(b.date) || empId(a).localeCompare(empId(b)));
    setDrill({
      title: titles[key] ?? 'Attendance',
      subtitle: `${titles[key] ?? 'Attendance'} by date · ${rangeLabel} · ${rows.length} record${rows.length === 1 ? '' : 's'}`,
      rows,
      groupBy: (r: AR) => r.date,
      groupLabel: (k: string, n: number) => `${k} · ${n}`,
      columns: [
        { label: EMP_ID_LABEL, value: (r: AR) => empId(r) },
        { label: 'Employee', value: (r: AR) => r.name },
        { label: 'Department', value: (r: AR) => r.department },
        { label: 'In', value: (r: AR) => r.inTime ?? '—' },
        { label: 'Out', value: (r: AR) => r.outTime ?? '—' },
        { label: 'Status', value: (r: AR) => (key === 'late' ? `Late +${r.lateMinutes}m` : r.status === 'NoRecord' ? 'Absent (no punch)' : r.status) },
      ],
      emptyMessage: 'Nobody matching the filters in this status for these dates.',
      fullPageHref: dailyHref(({ present: '__present', late: '__late', leave: '__leave', absent: '__absent' } as Record<string, string>)[key]),
      fullPageLabel: 'Open Daily Attendance',
    });
  };

  const statusText = (s: string) => (s === 'LOP' ? 'Loss of pay' : s === 'Leave' ? 'On leave' : s === 'NoRecord' ? 'Absent (no punch)' : s);
  const openLeaveToday = () => {
    if (absentRows) {
      type ARow = NonNullable<typeof absentRows>[number];
      const rows = [...absentRows].sort((a, b) => a.date.localeCompare(b.date) || empId(a).localeCompare(empId(b)));
      setDrill({
        title: 'Absent / On Leave',
        subtitle: `Employees who did not punch in each day · ${rangeLabel} · ${absentEmployees} employee${absentEmployees === 1 ? '' : 's'}`,
        rows,
        groupBy: (r: ARow) => r.date,
        groupLabel: (k: string, n: number) => `${k} · ${n} absent / on leave`,
        columns: [
          { label: EMP_ID_LABEL, value: (r: ARow) => empId(r) },
          { label: 'Employee', value: (r: ARow) => r.name },
          { label: 'Department', value: (r: ARow) => r.department },
          { label: 'Status', value: (r: ARow) => statusText(r.status) },
        ],
        emptyMessage: 'Nobody matching the filters was absent or on leave in these dates.',
        fullPageHref: dailyHref('__absentLeave'),
        fullPageLabel: 'Open Daily Attendance',
      });
      return;
    }
    if (leaveRange && rangeSpan) {
      // One row per person per day of leave inside the range (same layout as Total Punched In).
      const days: string[] = [];
      for (let t = Date.parse(rangeSpan.from); t <= Date.parse(rangeSpan.to) && days.length < 62; t += 86_400_000) days.push(new Date(t).toISOString().slice(0, 10));
      type LRow = LeaveTodayRow & { date: string };
      const rows: LRow[] = days
        .flatMap((d) => leaveRange.filter((l) => l.from <= d && l.to >= d).map((l) => ({ ...l, date: d })))
        .sort((a, b) => a.date.localeCompare(b.date) || empId(a).localeCompare(empId(b)));
      setDrill({
        title: 'On Leave',
        subtitle: `Who is on approved leave each day · ${rangeLabel} · ${leaveRangeEmployees} employee${leaveRangeEmployees === 1 ? '' : 's'}`,
        rows,
        groupBy: (r: LRow) => r.date,
        groupLabel: (k: string, n: number) => `${k} · ${n} on leave`,
        columns: [
          { label: EMP_ID_LABEL, value: (r: LRow) => empId(r) },
          { label: 'Employee', value: (r: LRow) => r.name },
          { label: 'Department', value: (r: LRow) => r.department },
          { label: 'Leave Type', value: (r: LRow) => `${r.leaveType}${r.halfDay ? ' (½ day)' : ''}` },
        ],
        emptyMessage: 'Nobody matching the filters had approved leave in these dates.',
        fullPageHref: `/dashboard/hr?${dashQs('leave')}`,
        fullPageLabel: 'Open HR Overview · Leave',
      });
      return;
    }
    openLeaveSnapshot();
  };

  const openLeaveSnapshot = () =>
    setDrill({
      title: 'On Leave',
      subtitle: leaveRange ? `Approved leave overlapping ${rangeLabel}` : `Approved leave covering ${todayIso}`,
      rows: leaveRange ?? leaveToday,
      columns: [
        { label: EMP_ID_LABEL, value: (l: LeaveTodayRow) => empId(l) },
        { label: 'Employee', value: (l: LeaveTodayRow) => l.name },
        { label: 'Department', value: (l: LeaveTodayRow) => l.department },
        { label: 'Leave Type', value: (l: LeaveTodayRow) => `${l.leaveType}${l.halfDay ? ' (½ day)' : ''}` },
        { label: 'From', value: (l: LeaveTodayRow) => l.from },
        { label: 'To', value: (l: LeaveTodayRow) => l.to },
      ],
      emptyMessage: leaveRange ? 'Nobody matching the filters had approved leave in these dates.' : 'Nobody matching the filters is on approved leave today.',
      fullPageHref: `/dashboard/hr?${dashQs('leave')}`,
      fullPageLabel: 'Open HR Overview · Leave',
    });

  const openApprovals = () => {
    type Row = { queue: string; count: number; href: string };
    // The queues read the same filters (components/approvals/useDashboardScope).
    const aq = orgParams('onlyEmployeeId').toString();
    const withQ = (u: string) => withBack(aq ? `${u}?${aq}` : u);
    const rows: Row[] = [
      { queue: 'Leave', count: pendingApprovals.leave, href: withQ('/approvals/workforce/leave') },
      { queue: 'Overtime', count: pendingApprovals.overtime, href: withQ('/approvals/workforce/overtime') },
      { queue: 'Comp-off', count: pendingApprovals.compOff, href: withQ('/approvals/workforce/overtime') },
    ];
    setDrill({
      title: 'Pending Approvals',
      subtitle: 'Requests from employees matching the dashboard filters',
      rows,
      columns: [
        { label: 'Queue', value: (r: Row) => r.queue },
        { label: 'Pending', value: (r: Row) => r.count, align: 'right' as const },
        {
          label: 'Open',
          value: (r: Row) => (
            <Link href={r.href} className="font-semibold hover:underline" style={{ color: 'var(--primary)' }}>
              Open queue →
            </Link>
          ),
          align: 'right' as const,
        },
      ],
      fullPageHref: withQ('/approvals/workforce/leave'),
      fullPageLabel: 'Open Leave Approvals',
    });
  };

  const openSalaryCost = () => {
    type Row = (typeof salaryCost)[number];
    const byDept = data.salaryCostByDept;
    if (byDept && byDept.rows.length > 0 && latestCost) {
      const first = `${byDept.year}-${String(byDept.month).padStart(2, '0')}-01`;
      const monthDays = new Date(Date.UTC(byDept.year, byDept.month, 0)).getUTCDate();
      const last = `${byDept.year}-${String(byDept.month).padStart(2, '0')}-${String(monthDays).padStart(2, '0')}`;
      const f = costFactor;
      const partial = costShare && f !== 1;
      const from = partial && costRange ? (costRange.from > first ? costRange.from : first) : first;
      const to = partial && costRange ? (costRange.to < last ? costRange.to : last) : last;
      type DeptRow = { department: string; employees: number; gross: number; totalEarnings: number; ot: number; net: number };
      const scaled: DeptRow[] = byDept.rows.map((r) => ({ ...r, gross: r.gross * f, totalEarnings: r.totalEarnings * f, ot: r.ot * f, net: r.net * f }));
      const total: DeptRow = scaled.reduce(
        (t, r) => ({ ...t, employees: t.employees + r.employees, gross: t.gross + r.gross, totalEarnings: t.totalEarnings + r.totalEarnings, ot: t.ot + r.ot, net: t.net + r.net }),
        { department: 'Total', employees: 0, gross: 0, totalEarnings: 0, ot: 0, net: 0 },
      );
      setDrill({
        title: 'Monthly Salary Cost',
        subtitle: partial
          ? `${latestCost.label} payroll, pro-rata for ${from} → ${to} (${costShare!.days} of ${costShare!.of} days) · by department`
          : `${latestCost.label} payroll · ${from} → ${to} (full month) · by department`,
        rows: [...scaled, total],
        columns: [
          { label: 'Department', value: (r: DeptRow) => r.department },
          { label: 'Employees', value: (r: DeptRow) => r.employees, align: 'right' as const },
          { label: 'Gross', value: (r: DeptRow) => inr(r.gross), align: 'right' as const },
          { label: 'Total Earnings', value: (r: DeptRow) => inr(r.totalEarnings), align: 'right' as const },
          { label: 'OT', value: (r: DeptRow) => inr(r.ot), align: 'right' as const },
          { label: 'Net', value: (r: DeptRow) => inr(r.net), align: 'right' as const },
        ],
        fullPageHref: `/dashboard/payroll?${dashQs('cost')}`,
        fullPageLabel: 'Open Payroll Overview · Salary Cost',
      });
      return;
    }
    setDrill({
      title: 'Monthly Salary Cost',
      subtitle: 'Last 6 payroll runs · paid lines of the filtered employees',
      rows: [...salaryCost].reverse(),
      columns: [
        { label: 'Run', value: (r: Row) => r.label },
        { label: 'Gross', value: (r: Row) => inr(r.gross), align: 'right' as const },
        { label: 'Total Earnings', value: (r: Row) => inr(earningsOf(r)), align: 'right' as const },
        { label: 'OT', value: (r: Row) => inr(r.ot), align: 'right' as const },
        { label: 'Net', value: (r: Row) => inr(r.net), align: 'right' as const },
      ],
      fullPageHref: `/dashboard/payroll?${dashQs('cost')}`,
      fullPageLabel: 'Open Payroll Overview · Salary Cost',
    });
  };

  const openAttrition = () => {
    type Row = NonNullable<OverviewPayload['attrition']['exits']>[number];
    setDrill({
      title: 'Attrition',
      subtitle: `${attrition.totalExits12m} exit${attrition.totalExits12m === 1 ? '' : 's'} in the selected dates${hasAttrition ? ` · ${attrition.rate}% of avg headcount` : ''}`,
      rows: attrition.exits ?? [],
      columns: [
        { label: EMP_ID_LABEL, value: (r: Row) => empId(r) },
        { label: 'Employee', value: (r: Row) => r.name },
        { label: 'Department', value: (r: Row) => r.department },
        { label: 'Exit Date', value: (r: Row) => r.exitDate },
      ],
      emptyMessage: 'No exits in the selected dates for the current filters.',
      fullPageHref: `/dashboard/hr?${dashQs('attrition')}`,
      fullPageLabel: 'Open HR Overview · Attrition',
    });
  };

  return (
    <div ref={exportRef} className="w-full space-y-5">
      {/* Greeting */}
      <div className="flex items-center gap-3">
        <EmployeeAvatar
          firstName={firstName ?? ''}
          lastName={lastName}
          photoPath={photoPath}
          size={40}
        />
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--primary)' }}>
            Dashboard · Admin Overview
          </p>
          <h1 className="text-[17px] font-bold" style={{ color: 'var(--text-primary)' }}>
            Welcome back{firstName ? `, ${firstName}` : ''}
          </h1>
          <p className="text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
            Today&apos;s people operations
          </p>
        </div>
      </div>

      <DashboardFilterBar
        filters={filters}
        setFilter={setFilter}
        setRange={setRange}
        reset={reset}
        actions={<DashboardExport targetRef={exportRef} fileName="admin-overview" />}
      />
      <FilterScopeNote filters={filters} applies={ALL_FILTERS} />

      <HideScope scope="Admin Overview">

      {/* KPI row — every card opens a drill-down of the filtered records. */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <Hideable title="Total Headcount">
        <DashboardStatCard
          label="Total Headcount"
          value={headcount.total}
          count={headcount.total}
          hint={`${headcount.byDepartment.length} department${headcount.byDepartment.length === 1 ? '' : 's'}`}
          onClick={openHeadcount}
        />
        </Hideable>
        <Hideable title="Total Punched In">
        <DashboardStatCard
          label="Total Punched In"
          value={punchRange ? punchRange.avgPerDay : punchedIn ?? '—'}
          count={punchRange ? punchRange.avgPerDay : punchedIn ?? undefined}
          hint={
            punchRange
              ? `avg a day over ${punchRange.days} day${punchRange.days === 1 ? '' : 's'} · ${nf.format(punchRange.total)} punch-ins · ${rangeLabel}`
              : punchedIn == null
                ? 'Punch data unavailable'
                : `of ${nf.format(headcount.total)} active employee${headcount.total === 1 ? '' : 's'} · ${dayLabel}`
          }
          onClick={openPunchedIn}
        />
        </Hideable>
        <Hideable title="On Leave">
        <DashboardStatCard
          label={absentRows ? 'Absent / On Leave' : 'On Leave'}
          value={absentRows ? absentEmployees : leaveRange ? leaveRangeEmployees : leaveToday.length}
          count={absentRows ? absentEmployees : leaveRange ? leaveRangeEmployees : leaveToday.length}
          hint={
            absentRows
              ? `${absentDayCount + noPunchCount} absent · ${leaveDayCount} on leave · ${rangeLabel}`
              : leaveRange
              ? leaveRangeEmployees
                ? `employee${leaveRangeEmployees === 1 ? '' : 's'} · ${nf.format(leaveRangeDays)} leave day${leaveRangeDays === 1 ? '' : 's'} approved · ${rangeLabel}`
                : `No approved leave · ${rangeLabel}`
              : leaveToday.length
                ? `${leaveToday.filter((l) => l.halfDay).length} half day · approved leave · ${dayLabel}`
                : `No approved leave · ${dayLabel}`
          }
          onClick={openLeaveToday}
        />
        </Hideable>
        <Hideable title="Pending Approvals">
        <DashboardStatCard
          label="Pending Approvals"
          value={pendingApprovals.total}
          count={pendingApprovals.total}
          hint={`${pendingApprovals.leave} leave · ${pendingApprovals.overtime} OT · ${pendingApprovals.compOff} comp-off`}
          onClick={openApprovals}
        />
        </Hideable>
        <Hideable title="Monthly Salary Cost">
        <DashboardStatCard
          label="Monthly Salary Cost"
          value={latestCost ? inrShort(earningsOf(latestCost) * costFactor) : '—'}
          count={latestCost ? earningsOf(latestCost) * costFactor : undefined}
          format={inrShort}
          hint={
            latestCost
              ? latestCost.totalEarnings != null
                ? `${costShare && costFactor !== 1 ? `${latestCost.label} · ${costShare.days} of ${costShare.of} days (pro-rata)` : `${latestCost.label} total earnings · incl. ${inrShort(latestCost.ot * costFactor)} OT`}`
                : `${latestCost.label} gross · excl. ${inrShort(latestCost.ot)} OT`
              : 'No payroll run calculated yet'
          }
          onClick={openSalaryCost}
        />
        </Hideable>
        <Hideable title="Attrition">
        <DashboardStatCard
          label="Attrition"
          value={hasAttrition ? `${attrition.rate}%` : '—'}
          count={hasAttrition ? attrition.rate : undefined}
          format={(n) => `${n.toFixed(1)}%`}
          hint={
            hasAttrition
              ? attrition.averageHeadcount != null
                ? `${attrition.totalExits12m} exit${attrition.totalExits12m === 1 ? '' : 's'} ÷ avg headcount ${nf.format(attrition.averageHeadcount)}`
                : `${attrition.totalExits12m} exit${attrition.totalExits12m === 1 ? '' : 's'} vs headcount today`
              : 'No exits in the selected dates'
          }
          onClick={openAttrition}
        />
        </Hideable>
      </div>

      {/* Attendance: the period trend and the day snapshot in one container. */}
      <Hideable title="Attendance">
        <section className="card p-5">
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
            <AttendanceOverviewChart
              key={`${oq}|${filters.from}|${filters.to}`}
              bare
              overview={data.attendanceOverview}
              orgQuery={oq}
              period={{ from: filters.from, to: filters.to }}
              presetDepartment={orgName('department')}
              presetUnit={orgName('unit')}
            />
            <div className="border-t pt-6 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0" style={{ borderColor: 'var(--border-main)' }}>
              <AttendanceTodayPanel bare key={`${oq}|${todayIso}|${rangeSpan?.from ?? ''}`} range={isRange && rangeSpan && gaugeRange ? { from: rangeSpan.from, to: rangeSpan.to, ...gaugeRange } : null} onOpenStatus={attendanceDayRows ? openAttendanceStatus : undefined} today={attendanceToday} asOf={`${todayIso}T00:00:00.000Z`} orgMatch={orgMatch} />
            </div>
          </div>
        </section>
      </Hideable>

      {/* Headcount + overtime */}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
        <Hideable title="Department Headcount"><DepartmentHeadcountPanel headcount={headcount} orgMatch={orgMatch} /></Hideable>
        <Hideable title="Overtime"><OvertimePanel asOf={data.asOf} range={otRange} orgMatch={orgMatch} /></Hideable>
      </div>

      {/* Leave / cost / attrition */}
      <div className="grid gap-5 lg:grid-cols-3">
        <Hideable title="Leave Applications by Status">
        <Panel title="Leave Applications by Status" caption="Selected dates" action={<FullViewLink href={`/dashboard/hr?${dashQs('leave')}`} onData={() => setDrill(chartDrill('Leave Applications by Status', leaveByStatus, [{ key: 'label', label: 'Month' }, { key: 'approved', label: 'Approved', align: 'right' }, { key: 'pending', label: 'Pending', align: 'right' }, { key: 'rejected', label: 'Rejected', align: 'right' }], { subtitle: 'Selected dates · filtered employees' }))} />}>
          {leaveByStatus.length === 0 ? (
            <PanelEmpty
              message="No leave applications on record yet."
              href="/workforce/leave/history"
              linkLabel="Open leave applications"
            />
          ) : (
            <>
              <div
                style={{ height: 240 }}
                className="cursor-pointer"
                role="button"
                tabIndex={0}
                title="Click to see the data behind this chart"
                onClick={() => setDrill(chartDrill('Leave Applications by Status', leaveByStatus, [{ key: 'label', label: 'Month' }, { key: 'approved', label: 'Approved', align: 'right' }, { key: 'pending', label: 'Pending', align: 'right' }, { key: 'rejected', label: 'Rejected', align: 'right' }], { subtitle: 'Selected dates · filtered employees' }))}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setDrill(chartDrill('Leave Applications by Status', leaveByStatus, [{ key: 'label', label: 'Month' }, { key: 'approved', label: 'Approved', align: 'right' }, { key: 'pending', label: 'Pending', align: 'right' }, { key: 'rejected', label: 'Rejected', align: 'right' }], { subtitle: 'Selected dates · filtered employees' })); } }}
              >
                <ReportBulletChart
                  data={leaveByStatus.map((r) => ({
                    ...r,
                    total: r.approved + r.pending + r.rejected,
                  }))}
                  xKey="label"
                  yKey="approved"
                  trackKey="total"
                  seriesName="Approved"
                  trackName="All applications"
                  color={SUCCESS}
                />
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-4 text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                {LEAVE_SERIES.map((l) => (
                  <span key={l.label} className="flex items-center gap-1.5">
                    <i className="h-2.5 w-2.5 rounded-sm" style={{ background: l.color }} />
                    {l.label}
                  </span>
                ))}
                <Link
                  href="/workforce/leave/history"
                  className="ml-auto font-semibold hover:underline"
                  style={{ color: 'var(--primary)' }}
                >
                  All applications →
                </Link>
              </div>
            </>
          )}
        </Panel>
        </Hideable>

        <Hideable title="Salary Cost Trend">
        <Panel title="Salary Cost Trend" caption="Total earnings (gross + OT & other) · runs in the selected dates" action={<FullViewLink href={`/dashboard/payroll?${dashQs('cost')}`} onData={openSalaryCost} />}>
          {salaryCost.length === 0 ? (
            <PanelEmpty
              message="No payroll run has been created yet."
              href="/payroll/outputs/summary"
              linkLabel="Open payroll summary"
            />
          ) : (
            <>
              <div style={{ height: 240 }} className="chart-clickable">
                <ReportBulletChart
                  data={salaryCost.map((c) => ({
                    ...c,
                    totalEarnings: earningsOf(c),
                    // Runs opened but never populated stay as faded pills —
                    // the eye reads them as "exists, no money" not "missing".
                    dim: earningsOf(c) > 0 ? 1 : 0.3,
                  }))}
                  xKey="label"
                  yKey="totalEarnings"
                  opacityKey="dim"
                  seriesName="Total earnings"
                  trackName="Highest run"
                  yAxisWidth={62}
                  axisFormatter={inrShort}
                  valueFormatter={inr}
                  onBarClick={(row) => {
                    const r = row as typeof salarySel;
                    if (r) setSalarySel(r);
                  }}
                />
              </div>
              <p className="mt-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Click a bar for the run breakdown · faded runs were opened but not populated
              </p>
            </>
          )}
        </Panel>
        </Hideable>

        <Hideable title="Attrition">
        <Panel title="Attrition" caption="Exits per month · selected dates" action={<FullViewLink href={`/dashboard/hr?${dashQs('attrition')}`} onData={() => setDrill(chartDrill('Attrition · exits per month', attrition.months, [{ key: 'label', label: 'Month' }, { key: 'exits', label: 'Exits', align: 'right' }], { subtitle: 'Selected dates · filtered employees' }))} />}>
          {!hasAttrition ? (
            <PanelEmpty
              message="No exits in the selected dates — headcount is stable."
              href="/employees/separation/exit-interview"
              linkLabel="Open exit interviews"
            />
          ) : (
            <>
              <div
                style={{ height: 240 }}
                className="cursor-pointer"
                role="button"
                tabIndex={0}
                title="Click to see the exits behind this chart"
                onClick={openAttrition}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openAttrition(); } }}
              >
                <ReportBulletChart
                  data={attrition.months}
                  xKey="label"
                  yKey="exits"
                  color={DANGER}
                  seriesName="Exits"
                  trackName="Peak month"
                  valueFormatter={(v) => nf.format(v)}
                />
              </div>
              <p className="mt-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {attrition.totalExits12m} exit{attrition.totalExits12m === 1 ? '' : 's'} in the selected dates
                {attrition.averageHeadcount != null
                  ? ` · ${attrition.rate}% of avg headcount ${nf.format(attrition.averageHeadcount)}`
                  : ''}
                {' · '}
                <Link
                  href="/employees/separation/exit-interview"
                  className="font-semibold hover:underline"
                  style={{ color: 'var(--primary)' }}
                >
                  Exit interviews →
                </Link>
              </p>
            </>
          )}
        </Panel>
        </Hideable>
      </div>

      {/* Statutory / payroll pipeline */}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <Hideable title="Statutory Summary">
        <Panel
          title="Statutory Summary"
          action={<FullViewLink href={`/dashboard/payroll?${dashQs('statutory')}`} />}
          caption={settledRun ? `${settledRun.label} · payable to authorities` : 'No payroll run'}
        >
          {!statutory || statutoryTotal === 0 ? (
            <PanelEmpty message="No statutory amounts calculated yet." />
          ) : (
            <>
              {/* Headline total with the EE/ER split it is made of — the two
                  contributions are what an employer actually pays out. */}
              <div
                className="mb-3 flex items-end justify-between gap-3 rounded-xl border px-4 py-3"
                style={{ borderColor: 'var(--border-main)', background: 'var(--bg-subtle)' }}
              >
                <div>
                  <p className="text-[10.5px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                    Total payable{settledRun ? ` · ${settledRun.label}` : ''}
                  </p>
                  <p className="mt-0.5 text-[20px] font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>
                    {inr(statutoryTotal)}
                  </p>
                </div>
                <div className="text-right text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                  <p>
                    <span className="mr-1.5 inline-block h-2 w-2 rounded-full" style={{ background: 'var(--primary)' }} />
                    Employee <b className="tabular-nums" style={{ color: 'var(--text-primary)' }}>{inr(statutoryEmployeeShare)}</b>
                  </p>
                  <p>
                    <span className="mr-1.5 inline-block h-2 w-2 rounded-full" style={{ background: 'var(--color-info)' }} />
                    Employer <b className="tabular-nums" style={{ color: 'var(--text-primary)' }}>{inr(statutoryEmployerShare)}</b>
                  </p>
                </div>
              </div>
              <div className="mb-4 flex h-1.5 overflow-hidden rounded-full" style={{ background: 'var(--bg-subtle)' }}>
                <div
                  className="h-full"
                  style={{
                    width: `${statutoryTotal > 0 ? (statutoryEmployeeShare / statutoryTotal) * 100 : 0}%`,
                    background: 'var(--primary)',
                  }}
                />
                <div className="h-full flex-1" style={{ background: 'var(--color-info)' }} />
              </div>
              <table className="w-full text-[12.5px]">
                <thead>
                  <tr className="border-b" style={{ borderColor: 'var(--border-main)' }}>
                    <th className="pb-2 text-left text-[10.5px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>Head</th>
                    <th className="pb-2 text-right text-[10.5px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>Employee</th>
                    <th className="pb-2 text-right text-[10.5px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>Employer</th>
                    <th className="pb-2 text-right text-[10.5px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>Total</th>
                  </tr>
                </thead>
                <tbody>
                  {[
                    {
                      head: statutory.epsEmployer != null ? 'Provident Fund (PF) · er incl. EPS' : 'Provident Fund (PF)',
                      ee: statutory.pfEmployee,
                      er: pfEmployerTotal,
                    },
                    { head: 'ESI', ee: statutory.esiEmployee, er: statutory.esiEmployer },
                    { head: 'Professional Tax', ee: statutory.professionalTax, er: null },
                    { head: 'TDS (Income Tax)', ee: statutory.tds, er: null },
                  ].map((r) => {
                    // Heads with nothing owed stay in the table for
                    // completeness but visually recede behind the real figures.
                    const zero = r.ee + (r.er ?? 0) === 0;
                    return (
                      <tr key={r.head} className={`border-b ${zero ? 'opacity-45' : ''}`} style={{ borderColor: 'var(--border-main)' }}>
                        <td className="py-2.5" style={{ color: 'var(--text-muted)' }}>{r.head}</td>
                        <td className="py-2.5 text-right font-medium tabular-nums" style={{ color: 'var(--text-primary)' }}>{inr(r.ee)}</td>
                        <td className="py-2.5 text-right font-medium tabular-nums" style={{ color: 'var(--text-primary)' }}>{r.er === null ? '—' : inr(r.er)}</td>
                        <td className="py-2.5 text-right font-medium tabular-nums" style={{ color: 'var(--text-primary)' }}>{inr(r.ee + (r.er ?? 0))}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </>
          )}
          <p className="mt-3 text-[11px]" style={{ color: 'var(--text-muted)' }}>
            <Link
              href="/payroll/statutory"
              className="font-semibold hover:underline"
              style={{ color: 'var(--primary)' }}
            >
              Statutory reports →
            </Link>
          </p>
        </Panel>
        </Hideable>

        <Hideable title="Payroll Processing Status">
        <Panel
          title="Payroll Processing Status"
          caption={payrollRuns && payrollRuns.length > 0
            ? `Latest ${payrollRuns.length} run${payrollRuns.length === 1 ? '' : 's'}`
            : payrollRun ? `Run #${payrollRun.id} · ${payrollRun.label}` : undefined}
        >
          {payrollRuns === null ? (
            <div className="flex flex-1 items-center justify-center py-10 text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
              Loading payroll runs…
            </div>
          ) : payrollRuns.length > 0 ? (
            <>
              {/* Same shape as the Payroll Processing Status page: period,
                  workflow status, employees (with holds), open-in-run link —
                  plus a mini track showing how far each run is in the chain. */}
              <div
                className="flex items-center gap-3 border-b pb-2 text-[10px] font-semibold uppercase tracking-wider"
                style={{ borderColor: 'var(--border-main)', color: 'var(--text-muted)' }}
              >
                <span className="flex-1">Period · Run</span>
                <span className="w-[104px]">Stage</span>
                <span className="w-14 text-right">Status</span>
                <span className="w-[68px] text-right">Employees</span>
                <span className="w-11 text-right" />
              </div>
              <div>
                {payrollRuns.map((r) => {
                  const stageIdx = STAGES.indexOf(r.status);
                  const pct = stageIdx >= 0 ? ((stageIdx + 1) / STAGES.length) * 100 : 0;
                  const empty = r._count.lines === 0;
                  return (
                    <div
                      key={r.id}
                      className="flex items-center gap-3 border-b py-2.5 text-[12.5px] last:border-b-0"
                      style={{ borderColor: 'var(--border-main)' }}
                    >
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold leading-tight" style={{ color: 'var(--text-primary)' }}>
                          {runMonth(r.year, r.month)}
                        </p>
                        <p className="text-[10.5px] leading-tight" style={{ color: 'var(--text-muted)' }}>
                          Run #{r.id}
                        </p>
                      </div>
                      <div className="w-[104px]">
                        <div
                          className="h-1.5 w-full overflow-hidden rounded-full"
                          style={{ background: 'var(--bg-subtle)' }}
                          title={`${r.status} — stage ${stageIdx + 1} of ${STAGES.length}`}
                        >
                          <div
                            className="h-full rounded-full"
                            style={{ width: `${pct}%`, background: toneColors(statusTone(r.status)).fg }}
                          />
                        </div>
                        <p className="mt-1 text-[9.5px] uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
                          {stageIdx + 1}/{STAGES.length}
                        </p>
                      </div>
                      <span className="w-14 text-right">
                        <StatusBadge tone={statusTone(r.status)}>{r.status.slice(0, 4)}</StatusBadge>
                      </span>
                      <span
                        className={`w-[68px] text-right tabular-nums ${empty ? 'opacity-50' : ''}`}
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        {nf.format(r._count.lines)}
                        {(r.holdCount ?? 0) > 0 ? (
                          <span style={{ color: 'var(--color-warning)' }}> ·{r.holdCount}h</span>
                        ) : null}
                      </span>
                      <Link
                        href={`/payroll/processing/salary?runId=${r.id}`}
                        className="w-11 shrink-0 text-right font-semibold hover:underline"
                        style={{ color: 'var(--primary)' }}
                      >
                        Open →
                      </Link>
                    </div>
                  );
                })}
              </div>
              <p className="mt-3 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                <Link
                  href={`/dashboard/payroll?${dashQs('processing')}`}
                  className="font-semibold hover:underline"
                  style={{ color: 'var(--primary)' }}
                >
                  All payroll runs →
                </Link>
              </p>
            </>
          ) : !payrollRun ? (
            <PanelEmpty message="No payroll run created yet." />
          ) : (
            <>
              <Stages current={payrollRun.status} />
              {payrollRun.totalLines === 0 ? (
                <div
                  className="mt-4 rounded-xl border border-dashed px-4 py-4 text-[12.5px]"
                  style={{ borderColor: 'var(--border-main)', color: 'var(--text-muted)' }}
                >
                  Run opened for {payrollRun.label} — no employee lines calculated
                  into it yet.
                  {settledRun && settledRun.label !== payrollRun.label ? (
                    <>
                      {' '}Last run with pay data:{' '}
                      <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                        {settledRun.label}
                      </span>
                      .
                    </>
                  ) : null}
                </div>
              ) : (
                <div className="mt-4">
                  <Row label="Employees in run" value={nf.format(payrollRun.totalLines)} />
                  <Row label="Salary cleared" value={nf.format(payrollRun.clearedLines)} />
                  <Row
                    label="Employees on hold"
                    value={
                      <span style={{ color: payrollRun.holdLines > 0 ? 'var(--color-warning)' : undefined }}>
                        {nf.format(payrollRun.holdLines)}
                      </span>
                    }
                  />
                  {payrollRun.payAtRiskEstimate != null ? (
                    <Row
                      label="Net pay at risk (hold, est.)"
                      value={
                        <span title="Estimated from each held employee's last OK payroll line — attendance holds zero the held line's own amounts">
                          {inr(payrollRun.payAtRiskEstimate)}
                        </span>
                      }
                    />
                  ) : (
                    <Row label="Gross at risk (hold)" value={inr(payrollRun.grossAtRisk)} />
                  )}
                </div>
              )}
              <p className="mt-3 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                <Link
                  href={`/dashboard/payroll?${dashQs('processing')}`}
                  className="font-semibold hover:underline"
                  style={{ color: 'var(--primary)' }}
                >
                  Payroll processing →
                </Link>
              </p>
            </>
          )}
        </Panel>
        </Hideable>
      </div>

      <OverlayModal
        open={salarySel != null}
        onClose={() => setSalarySel(null)}
        title={salarySel ? `${salarySel.label} payroll` : 'Payroll run'}
        subtitle="Earnings breakdown for this payroll run"
        size="md"
      >
        {!salarySel ? null : salarySel.totalEarnings <= 0 ? (
          <p className="pb-6 text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
            This run was opened but no earnings were calculated into it — its
            lines are empty or were never populated.
          </p>
        ) : (
          <table className="w-full text-[12.5px]">
            <tbody>
              {[
                { label: 'Gross earnings', value: inr(salarySel.gross) },
                {
                  label: 'Other earnings (OT, allowances, bonus)',
                  value: inr(salarySel.totalEarnings - salarySel.gross),
                },
                { label: 'of which overtime', value: inr(salarySel.ot), muted: true },
                { label: 'Total earnings', value: inr(salarySel.totalEarnings), bold: true },
                { label: 'Net payable', value: inr(salarySel.net) },
              ].map((r) => (
                <tr key={r.label} className="border-b last:border-b-0" style={{ borderColor: 'var(--border-main)' }}>
                  <td className="py-2.5" style={{ color: 'var(--text-muted)' }}>{r.label}</td>
                  <td
                    className={`py-2.5 text-right tabular-nums ${r.bold ? 'font-bold' : 'font-medium'}`}
                    style={{ color: r.muted ? 'var(--text-muted)' : 'var(--text-primary)' }}
                  >
                    {r.value}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="pb-6 pt-3 text-[11px]">
          <Link
            href="/payroll/outputs/summary"
            className="font-semibold hover:underline"
            style={{ color: 'var(--primary)' }}
            onClick={() => setSalarySel(null)}
          >
            Open payroll summary →
          </Link>
        </p>
      </OverlayModal>

      </HideScope>

      <DrillDialog state={drill} onClose={() => setDrill(null)} />

      <p className="pb-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
        Live data from your HRMS database · as on {asOf}
      </p>
    </div>
  );
}

/**
 * PayrollRun.status chain. VALIDATED/SUBMITTED are optional stages (they only
 * run when PayrollWorkflowConfig enables them), so they're shown but a run
 * that skips them still lights up everything before its current stage.
 */
const STAGES = ['DRAFT', 'CALCULATED', 'VALIDATED', 'SUBMITTED', 'APPROVED', 'LOCKED', 'POSTED'];

function Stages({ current }: { current: string }) {
  const idx = STAGES.indexOf(current);
  return (
    <div className="flex gap-0.5 overflow-hidden rounded-lg">
      {STAGES.map((s, i) => {
        const done = idx >= 0 && i <= idx;
        return (
          <div
            key={s}
            className="flex-1 px-1 py-2 text-center text-[9.5px] font-semibold uppercase tracking-wide"
            style={{
              background: done ? 'var(--color-info)' : 'var(--chart-track)',
              color: done ? '#ffffff' : 'var(--text-muted)',
            }}
            title={s}
          >
            {s.slice(0, 4)}
          </div>
        );
      })}
    </div>
  );
}
