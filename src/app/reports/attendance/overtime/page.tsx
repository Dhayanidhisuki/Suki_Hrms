/**
 * Attendance OT Report — source + computed data side-by-side, matching
 * with OT payroll. Shows per-day OT detail (source) and OT amount from
 * payroll (computed), with OT plan config and incentive slab matching.
 */

'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { MonthlyAmountsNote, PeriodFilter, Button, DataTable, KPICard, KPIGrid, PageHeader, PreviewButton, SectionCard, Spinner, StatusBadge, useToast, type BadgeTone, type Column, ExportExcelButton, xlsxPreviewSource } from '@/components/ui';
import { ReportChartCard, ReportDonutChart } from '@/components/ui/ReportCharts';
import { ReportRankedList } from '@/components/ui/ReportRanked';
import Icon from '@/components/layout/NavIcons';
import { exportMatch } from '@/lib/reportXlsx';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { empId, EMP_ID_LABEL } from '@/lib/employeeId';

import OtDetail360, { OtDayTable, type OtDay, type OtPerson, type OtViewer } from '@/components/reports/OtDetail360';
import { usePersistedState } from '@/hooks/usePersistedState';
import { useReportExportOrder } from '@/components/ui/ReportColumnPicker';
import { useReportPeriod } from '@/hooks/useReportPeriod';

interface DailyOtRow {
  id: number;
  date: string;
  dayOfWeek: string;
  shiftCode: string;
  shiftName: string;
  status: string;
  inTime: string;
  outTime: string;
  otMinutesCalculated: number;
  otMinutesApproved: number | null;
  otApprovalStatus: string;
  otSettlementType: string;
  dayType: string;
  factorApplied: number;
  payableOtMinutes: number;
  payableStatus: string;
  isHolidayWorked: boolean;
  isWeeklyOffWorked: boolean;
}

interface OtRow {
  id: number;
  employeeCode: string;
  oldEmployeeCode: string | null;
  employeeName: string;
  department: string;
  designation: string;
  overtimeAllowed: boolean;
  otMinutesTotalSource: number;
  otHoursSource: number;
  attendanceStatus: string;
  payableDays: number;
  lopDays: number;
  totalOtMinutesCalculated: number;
  totalOtMinutesApproved: number;
  totalPayableOtMinutes: number;
  totalPayableOtHours: number;
  totalOtDays: number;
  approvedCashDays: number;
  compOffDays: number;
  pendingDays: number;
  rejectedDays: number;
  noWorkflowDays: number;
  otAmountComputed: number;
  otIncentiveAmountComputed: number;
  lineStatus: string;
  otPlanCode: string;
  otBasis: string;
  otRateMultiplier: number;
  applicableAfterMinutes: number;
  maxOtHoursPerDay: number | null;
  maxOtHoursPerWeek: number | null;
  maxOtHoursPerMonth: number | null;
  matchedSlabCode: string | null;
  matchedSlabType: string | null;
  matchedSlabFlatBonus: number | null;
  matchedSlabMultiplier: number | null;
  dailyBreakdown: DailyOtRow[];
}

interface ReportData {
  viewer?: OtViewer & { canSeeAmounts?: boolean };
  run: { id: number; status: string } | null;
  otPlan: {
    code: string;
    name: string;
    otBasis: string;
    rateMultiplier: number;
    applicableAfterMinutes: number;
    maxOtHoursPerDay: number | null;
    maxOtHoursPerWeek: number | null;
    maxOtHoursPerMonth: number | null;
  } | null;
  rows: OtRow[];
  totals: {
    otHoursSource: number;
    totalPayableOtHours: number;
    otAmountComputed: number;
    otIncentiveAmountComputed: number;
    employeesWithOt: number;
    approvedCashDays: number;
    compOffDays: number;
    pendingDays: number;
    rejectedDays: number;
    noWorkflowDays: number;
  };
}

const money = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });


const payableStatusTone: Record<string, BadgeTone> = {
  payable_cash: 'success',
  not_queued: 'warning',
  comp_off: 'accent',
  pending: 'warning',
  rejected: 'danger',
  not_payable: 'neutral',
};

const dayTypeColor: Record<string, string> = {
  weekday: 'var(--text-muted)',
  weeklyOff: 'var(--color-info)',
  holiday: 'var(--color-danger)',
};

/** Columns that come from the month's payroll / summary — hidden when the report is viewed by week or day. */
const MONTHLY_ONLY_COLUMNS = new Set(['otHoursSource', 'otAmountComputed', 'otIncentiveAmountComputed', 'matchedSlabCode', 'lineStatus']);

export default function AttendanceOtReportPage() {
  const { period, setPeriod, query: periodQs, label: periodText, fileTag: periodTag, isRange } = useReportPeriod();
  const [data, setData] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const toast = useToast();
  const [expandedRows, setExpandedRows] = useState<Set<number>>(new Set());
  // Per-employee table filters: approval status, and whether to list employees who are not OT-eligible.
  const [statusFilter, setStatusFilter] = usePersistedState('statusFilter', 'ALL');
  const [showIneligible, setShowIneligible] = useState(false);
  const matchesStatus = (d: { payableStatus: string }) => statusFilter === 'ALL' || d.payableStatus === statusFilter;
  const tableRows = useMemo(
    () =>
      (data?.rows ?? []).filter((r) => {
        if (!showIneligible && !r.overtimeAllowed && r.totalOtDays === 0) return false;
        return statusFilter === 'ALL' || r.dailyBreakdown.some(matchesStatus);
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data, showIneligible, statusFilter]
  );

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/reports/attendance/overtime?${periodQs}`);
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? 'Failed to load report');
      }
      setData(await res.json());
    } catch (err) {
      setData(null);
      toast.error(err instanceof Error ? err.message : 'Failed to load report');
    } finally {
      setLoading(false);
    }
  }, [periodQs, toast]);

  useEffect(() => { void fetchData(); }, [fetchData]);

  // Department / designation come from the row; employee type from the employee directory.
  const directory = useEmployeeDirectory();
  const filterDefs = useMemo<FilterDef<OtRow>[]>(() => [
    { key: 'department', label: 'Departments', get: (r) => r.department },
    { key: 'designation', label: 'Designations', get: (r) => r.designation },
    ...(directory.byCode.size > 0
      ? ([{ key: 'employeeType', label: 'Employee Types', get: (r) => directory.byCode.get(r.employeeCode)?.employeeType }] as FilterDef<OtRow>[])
      : []),
    {
      key: 'disposition',
      label: 'OT Disposition',
      options: [
        { value: 'cash', label: 'Approved cash', test: (r) => r.approvedCashDays > 0 },
        { value: 'compoff', label: 'Comp-off', test: (r) => r.compOffDays > 0 },
        { value: 'pending', label: 'Pending approval', test: (r) => r.pendingDays > 0 },
        { value: 'rejected', label: 'Rejected', test: (r) => r.rejectedDays > 0 },
        { value: 'noworkflow', label: 'No workflow', test: (r) => r.noWorkflowDays > 0 },
      ],
    },
    { key: 'line', label: 'Line Status', get: (r) => r.lineStatus },
  ], [directory]);
  const tableFilters = useTableFilters(tableRows, filterDefs);
  const shownRows = tableFilters.filtered;

  const toggleRow = (id: number) => {
    setExpandedRows((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const expandAll = () => {
    if (!data) return;
    setExpandedRows(new Set(shownRows.filter((r) => r.totalOtDays > 0).map((r) => r.id)));
  };
  // (expandAll lists every employee with OT days; the table shows only the filtered ones)

  const collapseAll = () => setExpandedRows(new Set());

  // The summary file follows the table as the user arranged it; the per-day detail has no matching table.
  const arrangeExport = useReportExportOrder();
  const exportUrl = (detail: boolean) => {
    const params = new URLSearchParams({ ...Object.fromEntries(new URLSearchParams(periodQs)), format: 'csv' });
    if (detail) params.set('detail', '1');
    const href = `/api/reports/attendance/overtime?${params.toString()}`;
    // Both files drop the columns hidden on the summary table (the detail file keeps its own extra columns).
    return arrangeExport.url(href);
  };

  const dispositionChartData = useMemo(() => {
    if (!data) return [];
    return [
      { name: 'Approved Cash', value: data.totals.approvedCashDays },
      { name: 'Comp-Off', value: data.totals.compOffDays },
      { name: 'Pending', value: data.totals.pendingDays },
      { name: 'Rejected', value: data.totals.rejectedDays },
      { name: 'Not queued', value: data.totals.noWorkflowDays },
    ];
  }, [data]);
  const topOtChartData = useMemo(
    () =>
      (data?.rows ?? [])
        .slice()
        .sort((a, b) => b.totalPayableOtHours - a.totalPayableOtHours)
        .filter((r) => r.totalPayableOtHours > 0)
        .slice(0, 10)
        .map((r) => ({ name: empId(r), hours: r.totalPayableOtHours })),
    [data]
  );

  const columns = useMemo<Column<OtRow>[]>(() => ([
    {
      key: 'expand',
      label: '',
      icon: false,
      className: 'w-8',
      render: (r) => r.totalOtDays > 0
        ? <Icon name={expandedRows.has(r.id) ? 'chevron-down' : 'chevron'} size={14} strokeWidth={2} className="inline-block" style={{ color: 'var(--primary)' }} />
        : null,
    },
    { key: 'employeeCode', label: EMP_ID_LABEL, sortable: true, render: (r) => <span className="font-medium">{empId(r)}</span> },
    { key: 'employeeName', label: 'Name', sortable: true },
    { key: 'department', label: 'Dept', sortable: true },
    { key: 'overtimeAllowed', label: 'OT Allowed', render: (r) => <StatusBadge tone={r.overtimeAllowed ? 'success' : 'danger'}>{r.overtimeAllowed ? 'Yes' : 'No'}</StatusBadge> },
    { key: 'otHoursSource', label: 'OT Hrs (Summary)', numeric: true, numericValue: (r) => r.otHoursSource, sortable: true, render: (r) => r.otHoursSource.toFixed(2) },
    { key: 'totalPayableOtHours', label: 'Payable OT Hrs (Per-Day)', numeric: true, numericValue: (r) => r.totalPayableOtHours, sortable: true, render: (r) => <span className="font-medium">{r.totalPayableOtHours.toFixed(2)}</span> },
    { key: 'totalOtDays', label: 'OT Days', numeric: true, numericValue: (r) => r.totalOtDays, sortable: true },
    { key: 'approvedCashDays', label: 'Approved', numeric: true, numericValue: (r) => r.approvedCashDays, sortable: true, render: (r) => <span style={{ color: 'var(--color-success)' }}>{r.approvedCashDays}</span> },
    { key: 'compOffDays', label: 'Comp-Off', numeric: true, numericValue: (r) => r.compOffDays, sortable: true, render: (r) => <span style={{ color: 'var(--primary)' }}>{r.compOffDays}</span> },
    { key: 'pendingDays', label: 'Hold', numeric: true, numericValue: (r) => r.pendingDays, sortable: true, render: (r) => <span style={{ color: 'var(--color-warning)' }}>{r.pendingDays}</span> },
    { key: 'otAmountComputed', label: 'OT Amount (Payroll)', numeric: true, numericValue: (r) => r.otAmountComputed, sortable: true, render: (r) => <span className="font-medium">{money(r.otAmountComputed)}</span> },
    { key: 'otIncentiveAmountComputed', label: 'OT Incentive (Payroll)', numeric: true, numericValue: (r) => r.otIncentiveAmountComputed, sortable: true, render: (r) => money(r.otIncentiveAmountComputed) },
    {
      key: 'matchedSlabCode',
      label: 'Slab',
      render: (r) => (r.matchedSlabCode ? (
        <span className="text-xs">
          {r.matchedSlabCode}
          {r.matchedSlabType === 'FLAT_BONUS' && r.matchedSlabFlatBonus != null && ` (₹${r.matchedSlabFlatBonus})`}
          {r.matchedSlabType === 'MULTIPLIER' && r.matchedSlabMultiplier != null && ` (${r.matchedSlabMultiplier}x)`}
        </span>
      ) : '—'),
    },
    { key: 'lineStatus', label: 'Line', render: (r) => <StatusBadge tone={r.lineStatus === 'OK' ? 'success' : 'danger'}>{r.lineStatus}</StatusBadge> },
  // A week or a day: payroll amounts, slab and line status are monthly — hide them.
  ] as Column<OtRow>[]).filter((c) => !isRange || !MONTHLY_ONLY_COLUMNS.has(String(c.key))), [expandedRows, isRange]);

  // HR / admin: the full report. Anyone else: the OT 360 view only — their own OT, and
  // their team's when they manage people (the API already limits the rows).
  const isHr = data?.viewer ? data.viewer.canSeeAmounts !== false : true;

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow={isHr ? 'Reports' : 'Self Service'}
        title={isHr ? 'Attendance OT Report' : data?.viewer?.scope === 'team' ? 'OT — me and my team' : 'My OT'}
        description={
          isHr
            ? 'Per-day OT detail from attendance alongside the OT amount computed by payroll, with the OT plan config and slab match used.'
            : 'Your overtime day by day — OT start and end, OT Raw, OT Pay, and whether each day is approved, on hold or declined.'
        }
        actions={
          <>
            <PeriodFilter value={period} onChange={setPeriod} />
            {isHr && (
              <>
                <PreviewButton
                  label="Preview Summary"
                  source={xlsxPreviewSource(exportUrl(false), { title: `OT Report Summary — ${periodText}`, fileName: `ot-summary-${periodTag}.xlsx`, filters: tableFilters.active, match: exportMatch(data?.rows ?? [], shownRows) })}
                  title={`OT Report Summary — ${periodText}`}
                  fileName={`ot-summary-${periodTag}.xlsx`}
                />
                <ExportExcelButton
                  source={exportUrl(false)}
                  title={`OT Report Summary — ${periodText}`}
                  fileName={`ot-summary-${periodTag}.xlsx`}
                  variant="primary"
                  size="sm"
                  label="Export Summary"
                  filters={tableFilters.active}
                  match={exportMatch(data?.rows ?? [], shownRows)}
                />
                <PreviewButton
                  label="Preview Detail"
                  source={xlsxPreviewSource(exportUrl(true), { title: `OT Report Detail — ${periodText}`, fileName: `ot-detail-${periodTag}.xlsx` })}
                  title={`OT Report Detail — ${periodText}`}
                  fileName={`ot-detail-${periodTag}.xlsx`}
                />
                <ExportExcelButton
                  source={exportUrl(true)}
                  title={`OT Report Detail — ${periodText}`}
                  fileName={`ot-detail-${periodTag}.xlsx`}
                  variant="secondary"
                  size="sm"
                  label="Export Detail"
                />
              </>
            )}
          </>
        }
      />

      {loading ? (
        <div className="flex justify-center p-8"><Spinner /></div>
      ) : data ? (
        <div className="space-y-4">
          {/* Employees and team leads: the OT 360 view is the whole page. HR / admin get the
              same day-by-day detail by expanding an employee in the table below. */}
          {!isHr && (
            <SectionCard title="Overtime">
              <OtDetail360
                rows={data.rows as unknown as OtPerson[]}
                viewer={data.viewer ?? { scope: 'all', ownEmployeeId: null }}
                periodLabel={periodText}
              />
            </SectionCard>
          )}

          {isHr && (
            <>
          {isRange && <MonthlyAmountsNote what="OT amounts, incentive slabs and the payroll line" />}
          {/* OT Plan Config */}
          {data.otPlan && (
            <SectionCard title="OT Plan Config Used">
              <div className="grid grid-cols-2 gap-4 md:grid-cols-4 lg:grid-cols-8">
                <div><div className="text-xs" style={{ color: 'var(--text-muted)' }}>Plan</div><div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{data.otPlan.code}</div></div>
                <div><div className="text-xs" style={{ color: 'var(--text-muted)' }}>Basis</div><div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{data.otPlan.otBasis}</div></div>
                <div><div className="text-xs" style={{ color: 'var(--text-muted)' }}>Rate Multiplier</div><div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{data.otPlan.rateMultiplier.toFixed(2)}x</div></div>
                <div><div className="text-xs" style={{ color: 'var(--text-muted)' }}>Threshold (min)</div><div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{data.otPlan.applicableAfterMinutes}</div></div>
                <div><div className="text-xs" style={{ color: 'var(--text-muted)' }}>Max/Day (hrs)</div><div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{data.otPlan.maxOtHoursPerDay ?? 'No cap'}</div></div>
                <div><div className="text-xs" style={{ color: 'var(--text-muted)' }}>Max/Week (hrs)</div><div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{data.otPlan.maxOtHoursPerWeek ?? 'No cap'}</div></div>
                <div><div className="text-xs" style={{ color: 'var(--text-muted)' }}>Max/Month (hrs)</div><div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{data.otPlan.maxOtHoursPerMonth ?? 'No cap'}</div></div>
                <div><div className="text-xs" style={{ color: 'var(--text-muted)' }}>Payroll Run</div><div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{isRange ? 'Monthly only' : data.run?.status ?? 'No run'}</div></div>
              </div>
            </SectionCard>
          )}

          {/* Summary Cards */}
          <KPIGrid columns={4}>
            <KPICard label="Employees with OT" value={data.totals.employeesWithOt} tone="info" />
            <KPICard label="Payable OT Hours (Source)" value={data.totals.totalPayableOtHours.toFixed(2)} tone="accent" />
            {!isRange && <KPICard label="OT Amount (Payroll)" value={money(data.totals.otAmountComputed)} tone="success" />}
            <KPICard label="Approved Days" value={data.totals.approvedCashDays} tone="success" />
            <KPICard label="Comp-Off Days" value={data.totals.compOffDays} tone="accent" />
            <KPICard label="Hold Days" value={data.totals.pendingDays} tone="warning" />
            <KPICard label="Declined OT Days" value={data.totals.rejectedDays} tone="danger" />
            <KPICard label="Not Queued Days" value={data.totals.noWorkflowDays} tone="info" />
          </KPIGrid>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <ReportChartCard title="OT Days by Disposition">
              <ReportDonutChart data={dispositionChartData} centerSubtext="days" />
            </ReportChartCard>
            <ReportChartCard title="Top 10 Payable OT Hours">
              <ReportRankedList data={topOtChartData} labelKey="name" valueKey="hours" unit="hour" />
            </ReportChartCard>
          </div>

          {/* Summary Table */}
          <SectionCard
            title="Per-Employee OT"
            description="Click an employee to open their OT 360: every OT day with start, end, OT Raw, OT Pay and status."
            count={shownRows.length}
            actions={
              <>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  aria-label="Filter by approval status"
                  className="form-control h-8 w-40 text-xs"
                >
                  <option value="ALL">All statuses</option>
                  <option value="payable_cash">Approved</option>
                  <option value="pending">Hold</option>
                  <option value="rejected">Declined</option>
                  <option value="comp_off">Comp-off</option>
                  <option value="not_queued">Not queued</option>
                </select>
                <label className="flex cursor-pointer items-center gap-1.5 text-xs" style={{ color: 'var(--text-muted)' }}>
                  <input type="checkbox" checked={showIneligible} onChange={(e) => setShowIneligible(e.target.checked)} />
                  Show non-OT employees
                </label>
                <Button size="xs" variant="secondary" onClick={expandAll}>Expand All</Button>
                <Button size="xs" variant="secondary" onClick={collapseAll}>Collapse All</Button>
              </>
            }
            flush
          >
            <DataTable
              columns={columns}
              data={shownRows}
              rowKey={(r) => r.id}
              filters={tableFilters.controls}
              clientPaging
              zebra
              onRowClick={(r) => { if (r.totalOtDays > 0) toggleRow(r.id); }}
              renderExpandedRow={(r) =>
                expandedRows.has(r.id) && r.dailyBreakdown.length > 0 ? (
                  <div className="overflow-x-auto rounded-lg border" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
                    <OtDayTable person={r as unknown as OtPerson} days={(r.dailyBreakdown as unknown as OtDay[]).filter((d) => statusFilter === 'ALL' || d.payableStatus === statusFilter)} />
                  </div>
                ) : null
              }
              emptyMessage={tableRows.length === 0 ? `No OT-eligible employees with overtime match this period${statusFilter !== 'ALL' ? ' and status' : ''}.` : 'No employees match the selected filters.'}
            />
            {data.rows.length > 0 && (
              <div className="flex flex-wrap items-center justify-end gap-x-6 gap-y-1 border-t px-4 py-3 text-sm font-bold tabular-nums" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' }}>
                <span style={{ color: 'var(--text-muted)' }}>Totals</span>
                {!isRange && <span>OT Hrs (Summary): {data.totals.otHoursSource.toFixed(2)}</span>}
                <span>Payable OT Hrs: {data.totals.totalPayableOtHours.toFixed(2)}</span>
                {!isRange && <span>OT Amount: {money(data.totals.otAmountComputed)}</span>}
                {!isRange && <span>OT Incentive: {money(data.totals.otIncentiveAmountComputed)}</span>}
              </div>
            )}
          </SectionCard>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}
