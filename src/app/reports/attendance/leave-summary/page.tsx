/**
 * Leave Report — leave applications per employee for a selected period
 * with leave type, dates, days, status, and current leave balances.
 * Includes by-leave-type summary and status breakdown.
 */

'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import * as XLSX from 'xlsx';
import {
  Button, KPICard, KPIGrid, PageHeader, SearchableSelect, SectionCard, Spinner,
  StatusBadge, leaveStatusTone, useToast,
} from '@/components/ui';
import {
  ReportBreakdownCard, ReportDonutCard, groupBreakdown,
  BREAKDOWN_GOOD, BREAKDOWN_WARN, BREAKDOWN_BAD, BREAKDOWN_INFO, BREAKDOWN_MUTED,
  type BreakdownDimension, type BreakdownSegment,
} from '@/components/ui/ReportBreakdown';
import Icon from '@/components/layout/NavIcons';
import { downloadUrl } from '@/lib/downloadUrl';
import { useTableFilters, monthKey, formatMonthKey, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { empId, EMP_ID_LABEL } from '@/lib/employeeId';
import { usePersistedState } from '@/hooks/usePersistedState';

interface AppRow {
  id: number;
  employeeCode: string;
  oldEmployeeCode: string | null;
  employeeName: string;
  department: string;
  leaveTypeCode: string;
  leaveTypeName: string;
  isPaid: boolean;
  fromDate: string;
  toDate: string;
  numberOfDays: number;
  isHalfDay: boolean;
  calendarDays: number | null;
  status: string;
  reason: string | null;
  appliedAt: string;
  approvedAt: string | null;
  rejectionReason: string | null;
}

interface BalanceRow {
  employeeCode: string;
  oldEmployeeCode: string | null;
  employeeName: string;
  leaveTypeCode: string;
  leaveTypeName: string;
  openingBalance: number;
  accrued: number;
  availed: number;
  adjusted: number;
  closingBalance: number;
  encashed: number;
  lapsed: number;
  expired: number;
  pendingApproval: number;
}

interface ReportData {
  period: { year: number; month: number };
  statusSummary: {
    total: number;
    approved: number;
    pendingManager: number;
    pendingHr: number;
    rejected: number;
    cancelled: number;
  };
  byLeaveType: Array<{ leaveType: string; count: number; days: number; approvedDays?: number; approved: number; pending: number; rejected: number; cancelled?: number }>;
  applications: AppRow[];
  balances: BalanceRow[];
}

const MONTH_OPTIONS = Array.from({ length: 12 }, (_, i) => i + 1).map((m) => ({
  value: m,
  label: new Date(2000, m - 1, 1).toLocaleString('default', { month: 'long' }),
}));

const LEAVE_SEGMENTS: BreakdownSegment[] = [
  { key: 'approved', label: 'Approved', color: BREAKDOWN_GOOD },
  { key: 'pending', label: 'Pending', color: BREAKDOWN_WARN },
  { key: 'rejected', label: 'Rejected', color: BREAKDOWN_BAD },
  { key: 'cancelled', label: 'Cancelled', color: BREAKDOWN_MUTED },
];

const MAX_RANGE_MONTHS = 12;

function countBy<T>(items: T[], get: (i: T) => string | null | undefined): { name: string; value: number }[] {
  const m = new Map<string, number>();
  for (const it of items) {
    const k = (get(it) ?? '').trim() || 'Unassigned';
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return [...m.entries()].map(([name, value]) => ({ name, value }));
}

/** Merges per-month reports: applications de-duplicated by id, summaries recomputed, balances from the first month. */
function mergeReports(reports: ReportData[]): ReportData {
  const apps = new Map<number, AppRow>();
  for (const r of reports) for (const a of r.applications) apps.set(a.id, a);
  const applications = [...apps.values()].sort((a, b) => a.employeeCode.localeCompare(b.employeeCode) || a.fromDate.localeCompare(b.fromDate));
  const byType = new Map<string, ReportData['byLeaveType'][number]>();
  for (const a of applications) {
    const t = byType.get(a.leaveTypeName) ?? { leaveType: a.leaveTypeName, count: 0, days: 0, approvedDays: 0, approved: 0, pending: 0, rejected: 0, cancelled: 0 };
    t.count++;
    if (a.status === 'approved' || a.status.startsWith('pending')) t.days += a.numberOfDays;
    if (a.status === 'approved') { t.approvedDays = (t.approvedDays ?? 0) + a.numberOfDays; t.approved++; }
    else if (a.status.startsWith('pending')) t.pending++;
    else if (a.status === 'rejected') t.rejected++;
    else if (a.status === 'cancelled') t.cancelled = (t.cancelled ?? 0) + 1;
    byType.set(a.leaveTypeName, t);
  }
  const count = (st: string) => applications.filter((a) => a.status === st).length;
  return {
    period: reports[0].period,
    statusSummary: {
      total: applications.length,
      approved: count('approved'),
      pendingManager: count('pending_manager'),
      pendingHr: count('pending_hr'),
      rejected: count('rejected'),
      cancelled: count('cancelled'),
    },
    byLeaveType: [...byType.values()].sort((a, b) => b.days - a.days),
    applications,
    balances: reports[0].balances,
  };
}

const statusLabel: Record<string, string> = {
  approved: 'Approved',
  pending_manager: 'Pending Manager',
  pending_hr: 'Pending HR',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
};

export default function LeaveReportPage() {
  const [year, setYear] = usePersistedState('year', new Date().getFullYear());
  const [month, setMonth] = usePersistedState('month', new Date().getMonth() + 1);
  const [toYear, setToYear] = usePersistedState('toYear', new Date().getFullYear());
  const [toMonth, setToMonth] = usePersistedState('toMonth', new Date().getMonth() + 1);
  const [dateFrom, setDateFrom] = usePersistedState('dateFrom', '');
  const [dateTo, setDateTo] = usePersistedState('dateTo', '');
  const [data, setData] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const toast = useToast();
  const [view, setView] = useState<'applications' | 'balances'>('applications');

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      // From / To month → every month in between (capped); leaves that span months are merged by id.
      const start = year * 12 + (month - 1);
      const end = Math.max(start, Math.min(toYear * 12 + (toMonth - 1), start + MAX_RANGE_MONTHS - 1));
      const results: ReportData[] = await Promise.all(
        Array.from({ length: end - start + 1 }, async (_, i) => {
          const idx = start + i;
          const res = await fetch(`/api/reports/attendance/leave-summary?year=${Math.floor(idx / 12)}&month=${(idx % 12) + 1}`);
          if (!res.ok) {
            const j = await res.json().catch(() => ({}));
            throw new Error(j.error ?? 'Failed to load report');
          }
          return (await res.json()) as ReportData;
        }),
      );
      setData(mergeReports(results));
    } catch (err) {
      setData(null);
      toast.error(err instanceof Error ? err.message : 'Failed to load report');
    } finally {
      setLoading(false);
    }
  }, [year, month, toYear, toMonth, toast]);

  useEffect(() => { void fetchData(); }, [fetchData]);

  // Dropdowns for the two tables. Applications carry the department; everything
  // else on the employee (designation, type) comes from the employee directory.
  const directory = useEmployeeDirectory();
  const hasDirectory = directory.byCode.size > 0;
  const appDefs = useMemo<FilterDef<AppRow>[]>(() => [
    { key: 'department', label: 'Departments', get: (r) => r.department },
    ...(hasDirectory
      ? ([
          { key: 'designation', label: 'Designations', get: (r) => directory.byCode.get(r.employeeCode)?.designation },
          { key: 'employeeType', label: 'Employee Types', get: (r) => directory.byCode.get(r.employeeCode)?.employeeType },
          { key: 'unit', label: 'Units', get: (r) => directory.byCode.get(r.employeeCode)?.unit },
        ] as FilterDef<AppRow>[])
      : []),
    { key: 'leaveType', label: 'Leave Types', get: (r) => r.leaveTypeName },
    { key: 'status', label: 'Statuses', get: (r) => r.status, format: (v) => statusLabel[v] ?? v },
    {
      key: 'paid',
      label: 'Paid / Unpaid',
      options: [
        { value: 'paid', label: 'Paid', test: (r) => r.isPaid },
        { value: 'unpaid', label: 'Unpaid', test: (r) => !r.isPaid },
      ],
    },
    {
      key: 'duration',
      label: 'Duration',
      options: [
        { value: 'half', label: 'Half day', test: (r) => r.isHalfDay },
        { value: 'full', label: 'Full day(s)', test: (r) => !r.isHalfDay },
      ],
    },
    { key: 'month', label: 'Leave Months', get: (r) => monthKey(r.fromDate), format: formatMonthKey, sort: 'desc' },
    { key: 'appliedMonth', label: 'Applied Months', get: (r) => monthKey(r.appliedAt), format: formatMonthKey, sort: 'desc' },
  ], [directory, hasDirectory]);
  const balanceDefs = useMemo<FilterDef<BalanceRow>[]>(() => [
    ...(hasDirectory
      ? ([
          { key: 'department', label: 'Departments', get: (r) => directory.byCode.get(r.employeeCode)?.department },
          { key: 'designation', label: 'Designations', get: (r) => directory.byCode.get(r.employeeCode)?.designation },
          { key: 'employeeType', label: 'Employee Types', get: (r) => directory.byCode.get(r.employeeCode)?.employeeType },
          { key: 'unit', label: 'Units', get: (r) => directory.byCode.get(r.employeeCode)?.unit },
        ] as FilterDef<BalanceRow>[])
      : []),
    { key: 'leaveType', label: 'Leave Types', get: (r) => r.leaveTypeName },
    {
      key: 'balance',
      label: 'Balance',
      options: [
        { value: 'negative', label: 'Negative', test: (r) => r.closingBalance < 0 },
        { value: 'zero', label: 'Zero', test: (r) => r.closingBalance === 0 },
        { value: 'low', label: 'Low (under 2 days)', test: (r) => r.closingBalance > 0 && r.closingBalance < 2 },
        { value: 'pending', label: 'Has pending approval', test: (r) => r.pendingApproval > 0 },
      ],
    },
  ], [directory, hasDirectory]);
  // Date window: a leave shows when any of its days falls inside From..To (either end may be left open).
  const datedApps = useMemo(
    () => (data?.applications ?? []).filter((a) => (!dateFrom || a.toDate >= dateFrom) && (!dateTo || a.fromDate <= dateTo)),
    [data, dateFrom, dateTo],
  );
  const appFilters = useTableFilters(datedApps, appDefs);
  const balanceFilters = useTableFilters(data?.balances ?? [], balanceDefs);
  const shownApps = appFilters.filtered;
  const shownBalances = balanceFilters.filtered;

  const handleExport = () => {
    downloadUrl(`/api/reports/attendance/leave-summary?year=${year}&month=${month}&format=csv`);
  };
  const handleExportPdf = () => {
    downloadUrl(`/api/reports/attendance/leave-summary?year=${year}&month=${month}&format=pdf`);
  };

  // Excel carries all three views the page shows — applications, balances and
  // the by-leave-type summary — one sheet each, from the already-loaded data.
  const handleExportExcel = () => {
    if (!data) return;
    const apps = shownApps.map((a, i) => ({
      'Sl No': i + 1,
      [EMP_ID_LABEL]: empId(a),
      'Employee Name': a.employeeName,
      Department: a.department,
      'Leave Type': a.leaveTypeName,
      Paid: a.isPaid ? 'Yes' : 'No',
      'From Date': a.fromDate,
      'To Date': a.toDate,
      Days: a.numberOfDays,
      'Half Day': a.isHalfDay ? 'Yes' : 'No',
      Status: statusLabel[a.status] ?? a.status,
      Reason: a.reason ?? '',
      'Applied At': a.appliedAt,
      'Approved At': a.approvedAt ?? '',
    }));
    const balances = shownBalances.map((b, i) => ({
      'Sl No': i + 1,
      [EMP_ID_LABEL]: empId(b),
      'Employee Name': b.employeeName,
      'Leave Type': b.leaveTypeName,
      Opening: b.openingBalance,
      Accrued: b.accrued,
      Availed: b.availed,
      Adjusted: b.adjusted,
      Closing: b.closingBalance,
      Encashed: b.encashed,
      Lapsed: b.lapsed,
      Expired: b.expired,
      'Pending Approval': b.pendingApproval,
    }));
    const byType = data.byLeaveType.map((t) => ({
      'Leave Type': t.leaveType, Applications: t.count, Days: t.days,
      Approved: t.approved, Pending: t.pending, Rejected: t.rejected,
    }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(apps), 'Applications');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(balances), 'Balances');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(byType), 'By Leave Type');
    XLSX.writeFile(wb, `leave_report_${year}_${String(month).padStart(2, '0')}.xlsx`);
  };

  const hasRows = (data?.applications.length ?? 0) > 0 || (data?.balances.length ?? 0) > 0;

  const statusChartData = useMemo(() => {
    if (!data) return [];
    return [
      { name: 'Approved', value: data.statusSummary.approved, color: BREAKDOWN_GOOD },
      { name: 'Pending Manager', value: data.statusSummary.pendingManager, color: BREAKDOWN_WARN },
      { name: 'Pending HR', value: data.statusSummary.pendingHr, color: BREAKDOWN_INFO },
      { name: 'Rejected', value: data.statusSummary.rejected, color: BREAKDOWN_BAD },
      { name: 'Cancelled', value: data.statusSummary.cancelled, color: BREAKDOWN_MUTED },
    ];
  }, [data]);
  const deptChartData = useMemo(() => countBy(datedApps, (a) => a.department), [datedApps]);
  const paidChartData = useMemo(
    () => [
      { name: 'Paid', value: datedApps.filter((a) => a.isPaid).length, color: BREAKDOWN_GOOD },
      { name: 'Unpaid', value: datedApps.filter((a) => !a.isPaid).length, color: BREAKDOWN_WARN },
    ],
    [datedApps],
  );
  const monthChartData = useMemo(
    () => countBy(datedApps, (a) => formatMonthKey(monthKey(a.fromDate))).sort((a, b) => a.name.localeCompare(b.name)),
    [datedApps],
  );
  const byTypeChartData = useMemo(
    () => (data?.byLeaveType ?? []).map((t) => ({ name: t.leaveType, value: t.days })),
    [data]
  );
  // Applications grouped per dimension; org dimensions resolve through the employee directory.
  const leaveDimensions = useMemo<BreakdownDimension[]>(() => {
    const apps = data?.applications ?? [];
    const seg = (a: AppRow) => (a.status === 'pending_manager' || a.status === 'pending_hr' ? 'pending' : a.status);
    const dims: BreakdownDimension[] = [
      { key: 'leaveType', label: 'Leave Type', rows: groupBreakdown(apps, (a) => a.leaveTypeName, seg) },
      { key: 'department', label: 'Department', rows: groupBreakdown(apps, (a) => a.department, seg) },
    ];
    if (hasDirectory) {
      const org = (a: AppRow) => directory.byCode.get(a.employeeCode);
      dims.push(
        { key: 'designation', label: 'Designation', rows: groupBreakdown(apps, (a) => org(a)?.designation, seg) },
        { key: 'unit', label: 'Unit', rows: groupBreakdown(apps, (a) => org(a)?.unit, seg) },
        { key: 'employeeType', label: 'Employee Type', rows: groupBreakdown(apps, (a) => org(a)?.employeeType, seg) },
      );
    }
    return dims;
  }, [data, directory, hasDirectory]);

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Reports"
        title="Leave Report"
        description="Leave applications and balances per employee for the selected month."
        actions={
          <>
            <div className="w-40">
              <SearchableSelect
                value={month}
                options={MONTH_OPTIONS}
                onChange={(v) => { if (v !== '') setMonth(Number(v)); }}
                placeholder="Month"
              />
            </div>
            <input
              type="number" step="any"
              value={year}
              onChange={(e) => setYear(Number(e.target.value))}
              className="form-control w-24"
              aria-label="From year"
            />
            <span className="text-xs" style={{ color: 'var(--text-muted)' }}>to</span>
            <div className="w-40">
              <SearchableSelect
                value={toMonth}
                options={MONTH_OPTIONS}
                onChange={(v) => { if (v !== '') setToMonth(Number(v)); }}
                placeholder="To month"
              />
            </div>
            <input
              type="number" step="any"
              value={toYear}
              onChange={(e) => setToYear(Number(e.target.value))}
              className="form-control w-24"
              aria-label="To year"
            />
            <Button variant="primary" size="sm" onClick={handleExport} disabled={!hasRows}>
              Export CSV
            </Button>
            <Button variant="secondary" size="sm" onClick={handleExportExcel} disabled={!hasRows}>
              Download Excel
            </Button>
            <Button variant="secondary" size="sm" onClick={handleExportPdf} disabled={!hasRows}>
              Download PDF
            </Button>
          </>
        }
      />

      {loading ? (
        <div className="flex justify-center p-8"><Spinner /></div>
      ) : data ? (
        <div className="space-y-4">
          {/* Status Summary Cards */}
          <KPIGrid columns={3}>
            <KPICard label="Total" value={data.statusSummary.total} tone="accent" />
            <KPICard label="Approved" value={data.statusSummary.approved} tone="success" />
            <KPICard label="Pending Mgr" value={data.statusSummary.pendingManager} tone="warning" />
            <KPICard label="Pending HR" value={data.statusSummary.pendingHr} tone="warning" />
            <KPICard label="Rejected" value={data.statusSummary.rejected} tone="danger" />
            <KPICard label="Cancelled" value={data.statusSummary.cancelled} tone="info" />
          </KPIGrid>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 xl:grid-cols-3">
            <ReportDonutCard title="Applications by Status" subtitle="Leave applications in the selected period" data={statusChartData} centerSubtext="applications" />
            <ReportDonutCard title="Days by Leave Type" subtitle="Approved + pending; rejected and cancelled excluded" data={byTypeChartData} centerSubtext="days" />
            <ReportDonutCard title="By Department" subtitle="Applications per department" data={deptChartData} centerSubtext="applications" />
            <ReportDonutCard title="Paid vs Unpaid" subtitle="Applications by leave pay type" data={paidChartData} centerSubtext="applications" />
            <ReportDonutCard title="By Month" subtitle="Applications by the month the leave starts" data={monthChartData} centerSubtext="applications" />
          </div>

          {data.applications.length > 0 && (
            <ReportBreakdownCard
              title="Leave by Type"
              subtitle="How each leave type, department and designation stands, largest first"
              segments={LEAVE_SEGMENTS}
              dimensions={leaveDimensions}
              footLabel="Approved %"
            />
          )}

          {/* View Toggle */}
          <SectionCard
            title={view === 'applications' ? 'Leave Applications' : 'Leave Balances'}
            count={view === 'applications' ? shownApps.length : shownBalances.length}
            actions={
              <>
                <Button size="xs" variant={view === 'applications' ? 'primary' : 'secondary'} onClick={() => setView('applications')}>
                  Applications
                </Button>
                <Button size="xs" variant={view === 'balances' ? 'primary' : 'secondary'} onClick={() => setView('balances')}>
                  Balances
                </Button>
              </>
            }
            flush
          >
            <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3" style={{ borderColor: 'var(--border-main)' }}>
              {view === 'applications' && (
                <>
                  <label className="flex items-center gap-1.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                    From date
                    <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="form-control" />
                  </label>
                  <label className="flex items-center gap-1.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                    To date
                    <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="form-control" />
                  </label>
                </>
              )}
              {view === 'applications' ? appFilters.controls : balanceFilters.controls}
            </div>

            {/* Applications Table */}
            {view === 'applications' && (
              <div className="overflow-x-auto">
                <table className="min-w-full text-sm">
                  <thead>
                    <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
                      <th className="px-3 py-3 text-left font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>{EMP_ID_LABEL}</th>
                      <th className="px-3 py-3 text-left font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Name</th>
                      <th className="px-3 py-3 text-left font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Dept</th>
                      <th className="px-3 py-3 text-left font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Leave Type</th>
                      <th className="px-3 py-3 text-left font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>From</th>
                      <th className="px-3 py-3 text-left font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>To</th>
                      <th className="px-3 py-3 text-right font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Days</th>
                      <th className="px-3 py-3 text-center font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Half</th>
                      <th className="px-3 py-3 text-center font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Paid</th>
                      <th className="px-3 py-3 text-center font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Status</th>
                      <th className="px-3 py-3 text-left font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Applied On</th>
                      <th className="px-3 py-3 text-left font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Approved On</th>
                      <th className="px-3 py-3 text-left font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Reason</th>
                      <th className="px-3 py-3 text-left font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Rejection Reason</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shownApps.length === 0 ? (
                      <tr><td colSpan={14} className="px-4 py-8 text-center" style={{ color: 'var(--text-muted)' }}>{data.applications.length === 0 ? 'No leave applications for this period.' : 'No applications match the selected filters.'}</td></tr>
                    ) : shownApps.map((a, i) => (
                      <tr key={a.id} style={{ borderTop: '1px solid var(--border-main)', backgroundColor: i % 2 === 1 ? 'var(--bg-subtle)' : undefined }}>
                        <td className="px-3 py-3 font-medium" style={{ color: 'var(--text-primary)' }}>{empId(a)}</td>
                        <td className="px-3 py-3" style={{ color: 'var(--text-primary)' }}>{a.employeeName}</td>
                        <td className="px-3 py-3" style={{ color: 'var(--text-primary)' }}>{a.department}</td>
                        <td className="px-3 py-3" style={{ color: 'var(--text-primary)' }}>{a.leaveTypeName}</td>
                        <td className="px-3 py-3 tabular-nums" style={{ color: 'var(--text-primary)' }}>{a.fromDate}</td>
                        <td className="px-3 py-3 tabular-nums" style={{ color: 'var(--text-primary)' }}>{a.toDate}</td>
                        <td className="px-3 py-3 text-right font-medium tabular-nums" style={{ color: 'var(--text-primary)' }}>{a.numberOfDays.toFixed(2)}</td>
                        <td className="px-3 py-3 text-center">
                          {a.isHalfDay
                            ? <Icon name="check" size={14} strokeWidth={2.5} className="inline-block" style={{ color: 'var(--color-warning)' }} />
                            : <span style={{ color: 'var(--text-muted)' }}>—</span>}
                        </td>
                        <td className="px-3 py-3 text-center">
                          {a.isPaid
                            ? <Icon name="check" size={14} strokeWidth={2.5} className="inline-block" style={{ color: 'var(--color-success)' }} />
                            : <span style={{ color: 'var(--text-muted)' }}>—</span>}
                        </td>
                        <td className="px-3 py-3 text-center">
                          <StatusBadge tone={leaveStatusTone(a.status)} dot>
                            {statusLabel[a.status] ?? a.status}
                          </StatusBadge>
                        </td>
                        <td className="px-3 py-3 tabular-nums" style={{ color: 'var(--text-primary)' }}>{a.appliedAt}</td>
                        <td className="px-3 py-3 tabular-nums" style={{ color: 'var(--text-primary)' }}>{a.approvedAt ?? '—'}</td>
                        <td className="px-3 py-3 text-xs" style={{ color: 'var(--text-muted)' }}>{a.reason ?? '—'}</td>
                        <td className="px-3 py-3 text-xs" style={{ color: 'var(--color-danger)' }}>{a.rejectionReason ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Balances Table */}
            {view === 'balances' && (
              <div className="overflow-x-auto">
                <table className="min-w-full text-sm">
                  <thead>
                    <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
                      <th className="px-3 py-3 text-left font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>{EMP_ID_LABEL}</th>
                      <th className="px-3 py-3 text-left font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Name</th>
                      <th className="px-3 py-3 text-left font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Leave Type</th>
                      <th className="px-3 py-3 text-right font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Opening</th>
                      <th className="px-3 py-3 text-right font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Accrued</th>
                      <th className="px-3 py-3 text-right font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Availed</th>
                      <th className="px-3 py-3 text-right font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Encashed</th>
                      <th className="px-3 py-3 text-right font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Lapsed</th>
                      <th className="px-3 py-3 text-right font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Expired</th>
                      <th className="px-3 py-3 text-right font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Pending</th>
                      <th className="px-3 py-3 text-right font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Closing</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shownBalances.length === 0 ? (
                      <tr><td colSpan={11} className="px-4 py-8 text-center" style={{ color: 'var(--text-muted)' }}>{data.balances.length === 0 ? 'No leave balances for this year.' : 'No balances match the selected filters.'}</td></tr>
                    ) : shownBalances.map((b, i) => (
                      <tr key={i} style={{ borderTop: '1px solid var(--border-main)', backgroundColor: i % 2 === 1 ? 'var(--bg-subtle)' : undefined }}>
                        <td className="px-3 py-3 font-medium" style={{ color: 'var(--text-primary)' }}>{empId(b)}</td>
                        <td className="px-3 py-3" style={{ color: 'var(--text-primary)' }}>{b.employeeName}</td>
                        <td className="px-3 py-3" style={{ color: 'var(--text-primary)' }}>{b.leaveTypeName}</td>
                        <td className="px-3 py-3 text-right tabular-nums" style={{ color: 'var(--text-muted)' }}>{b.openingBalance.toFixed(2)}</td>
                        <td className="px-3 py-3 text-right tabular-nums" style={{ color: 'var(--color-success)' }}>{b.accrued.toFixed(2)}</td>
                        <td className="px-3 py-3 text-right tabular-nums" style={{ color: 'var(--color-danger)' }}>{b.availed.toFixed(2)}</td>
                        <td className="px-3 py-3 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{b.encashed.toFixed(2)}</td>
                        <td className="px-3 py-3 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{b.lapsed.toFixed(2)}</td>
                        <td className="px-3 py-3 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{b.expired.toFixed(2)}</td>
                        <td className="px-3 py-3 text-right tabular-nums" style={{ color: 'var(--color-warning)' }}>{b.pendingApproval.toFixed(2)}</td>
                        <td className="px-3 py-3 text-right font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{b.closingBalance.toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </SectionCard>
        </div>
      ) : null}
    </div>
  );
}
