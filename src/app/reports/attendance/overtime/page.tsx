/**
 * Attendance OT Report — source + computed data side-by-side, matching
 * with OT payroll. Shows per-day OT detail (source) and OT amount from
 * payroll (computed), with OT plan config and incentive slab matching.
 */

'use client';

import { Fragment, useState, useEffect, useCallback, useMemo } from 'react';
import {
  Button, KPICard, KPIGrid, PageHeader, SearchableSelect, SectionCard, Spinner,
  StatusBadge, useToast, type BadgeTone,
} from '@/components/ui';
import { ReportChartCard, ReportDonutChart } from '@/components/ui/ReportCharts';
import { ReportRankedList } from '@/components/ui/ReportRanked';
import Icon from '@/components/layout/NavIcons';
import { downloadUrl } from '@/lib/downloadUrl';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';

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

const MONTH_OPTIONS = Array.from({ length: 12 }, (_, i) => i + 1).map((m) => ({
  value: m,
  label: new Date(2000, m - 1, 1).toLocaleString('default', { month: 'long' }),
}));

const payableStatusTone: Record<string, BadgeTone> = {
  payable_cash: 'success',
  payable_no_workflow: 'info',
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

export default function AttendanceOtReportPage() {
  const [year, setYear] = useState(new Date().getFullYear());
  const [month, setMonth] = useState(new Date().getMonth() + 1);
  const [data, setData] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const toast = useToast();
  const [expandedRows, setExpandedRows] = useState<Set<number>>(new Set());

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/reports/attendance/overtime?year=${year}&month=${month}`);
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
  }, [year, month, toast]);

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
  const tableFilters = useTableFilters(data?.rows ?? [], filterDefs);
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

  const collapseAll = () => setExpandedRows(new Set());

  const handleExport = (detail: boolean) => {
    const params = new URLSearchParams({ year: String(year), month: String(month), format: 'csv' });
    if (detail) params.set('detail', '1');
    downloadUrl(`/api/reports/attendance/overtime?${params.toString()}`);
  };

  const dispositionChartData = useMemo(() => {
    if (!data) return [];
    return [
      { name: 'Approved Cash', value: data.totals.approvedCashDays },
      { name: 'Comp-Off', value: data.totals.compOffDays },
      { name: 'Pending', value: data.totals.pendingDays },
      { name: 'Rejected', value: data.totals.rejectedDays },
      { name: 'No Workflow', value: data.totals.noWorkflowDays },
    ];
  }, [data]);
  const topOtChartData = useMemo(
    () =>
      (data?.rows ?? [])
        .slice()
        .sort((a, b) => b.totalPayableOtHours - a.totalPayableOtHours)
        .filter((r) => r.totalPayableOtHours > 0)
        .slice(0, 10)
        .map((r) => ({ name: r.employeeCode, hours: r.totalPayableOtHours })),
    [data]
  );

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Reports"
        title="Attendance OT Report"
        description="Per-day OT detail from attendance alongside the OT amount computed by payroll, with the OT plan config and slab match used."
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
              type="number"
              value={year}
              onChange={(e) => setYear(Number(e.target.value))}
              className="form-control w-24"
            />
            <Button variant="primary" size="sm" onClick={() => handleExport(false)}>
              Export Summary CSV
            </Button>
            <Button variant="secondary" size="sm" onClick={() => handleExport(true)}>
              Export Detail CSV
            </Button>
          </>
        }
      />

      {loading ? (
        <div className="flex justify-center p-8"><Spinner /></div>
      ) : data ? (
        <div className="space-y-4">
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
                <div><div className="text-xs" style={{ color: 'var(--text-muted)' }}>Payroll Run</div><div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{data.run?.status ?? 'No run'}</div></div>
              </div>
            </SectionCard>
          )}

          {/* Summary Cards */}
          <KPIGrid columns={4}>
            <KPICard label="Employees with OT" value={data.totals.employeesWithOt} tone="info" />
            <KPICard label="Payable OT Hours (Source)" value={data.totals.totalPayableOtHours.toFixed(2)} tone="accent" />
            <KPICard label="OT Amount (Payroll)" value={money(data.totals.otAmountComputed)} tone="success" />
            <KPICard label="Approved Cash Days" value={data.totals.approvedCashDays} tone="success" />
            <KPICard label="Comp-Off Days" value={data.totals.compOffDays} tone="accent" />
            <KPICard label="Pending Approval Days" value={data.totals.pendingDays} tone="warning" />
            <KPICard label="Rejected OT Days" value={data.totals.rejectedDays} tone="danger" />
            <KPICard label="No Workflow Days" value={data.totals.noWorkflowDays} tone="info" />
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
            count={shownRows.length}
            actions={
              <>
                <Button size="xs" variant="secondary" onClick={expandAll}>Expand All</Button>
                <Button size="xs" variant="secondary" onClick={collapseAll}>Collapse All</Button>
              </>
            }
            flush
          >
            <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3" style={{ borderColor: 'var(--border-main)' }}>
              {tableFilters.controls}
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead>
                  <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
                    <th className="px-3 py-3 text-left font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}></th>
                    <th className="px-3 py-3 text-left font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Code</th>
                    <th className="px-3 py-3 text-left font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Name</th>
                    <th className="px-3 py-3 text-left font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Dept</th>
                    <th className="px-3 py-3 text-center font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>OT Allowed</th>
                    <th className="px-3 py-3 text-right font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>OT Hrs<br />(Summary)</th>
                    <th className="px-3 py-3 text-right font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Payable OT Hrs<br />(Per-Day)</th>
                    <th className="px-3 py-3 text-center font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>OT Days</th>
                    <th className="px-3 py-3 text-center font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Cash</th>
                    <th className="px-3 py-3 text-center font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Comp-Off</th>
                    <th className="px-3 py-3 text-center font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Pending</th>
                    <th className="px-3 py-3 text-right font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>OT Amount<br />(Payroll)</th>
                    <th className="px-3 py-3 text-right font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>OT Incentive<br />(Payroll)</th>
                    <th className="px-3 py-3 text-left font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Slab</th>
                    <th className="px-3 py-3 text-center font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Line</th>
                  </tr>
                </thead>
                <tbody>
                  {shownRows.length === 0 ? (
                    <tr><td colSpan={15} className="px-4 py-8 text-center" style={{ color: 'var(--text-muted)' }}>{data.rows.length === 0 ? 'No employees found for this period.' : 'No employees match the selected filters.'}</td></tr>
                  ) : shownRows.map((r, idx) => (
                    <Fragment key={r.id}>
                      <tr
                        className="transition-colors cursor-pointer"
                        style={{ borderTop: '1px solid var(--border-main)', backgroundColor: idx % 2 === 1 ? 'var(--bg-subtle)' : 'transparent' }}
                        onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--bg-hover)')}
                        onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = idx % 2 === 1 ? 'var(--bg-subtle)' : 'transparent')}
                        onClick={() => r.totalOtDays > 0 && toggleRow(r.id)}
                      >
                        <td className="px-3 py-3 text-center">
                          {r.totalOtDays > 0 && (
                            <Icon
                              name={expandedRows.has(r.id) ? 'chevron-down' : 'chevron'}
                              size={14}
                              strokeWidth={2}
                              className="inline-block"
                              style={{ color: 'var(--primary)' }}
                            />
                          )}
                        </td>
                        <td className="px-3 py-3 font-medium" style={{ color: 'var(--text-primary)' }}>{r.employeeCode}</td>
                        <td className="px-3 py-3" style={{ color: 'var(--text-primary)' }}>{r.employeeName}</td>
                        <td className="px-3 py-3" style={{ color: 'var(--text-primary)' }}>{r.department}</td>
                        <td className="px-3 py-3 text-center">
                          <StatusBadge tone={r.overtimeAllowed ? 'success' : 'danger'}>
                            {r.overtimeAllowed ? 'Yes' : 'No'}
                          </StatusBadge>
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{r.otHoursSource.toFixed(2)}</td>
                        <td className="px-3 py-3 text-right font-medium tabular-nums" style={{ color: 'var(--text-primary)' }}>{r.totalPayableOtHours.toFixed(2)}</td>
                        <td className="px-3 py-3 text-center tabular-nums" style={{ color: 'var(--text-primary)' }}>{r.totalOtDays}</td>
                        <td className="px-3 py-3 text-center tabular-nums" style={{ color: 'var(--color-success)' }}>{r.approvedCashDays}</td>
                        <td className="px-3 py-3 text-center tabular-nums" style={{ color: 'var(--primary)' }}>{r.compOffDays}</td>
                        <td className="px-3 py-3 text-center tabular-nums" style={{ color: 'var(--color-warning)' }}>{r.pendingDays}</td>
                        <td className="px-3 py-3 text-right font-medium tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(r.otAmountComputed)}</td>
                        <td className="px-3 py-3 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(r.otIncentiveAmountComputed)}</td>
                        <td className="px-3 py-3 text-xs" style={{ color: 'var(--text-primary)' }}>
                          {r.matchedSlabCode ? (
                            <span>
                              {r.matchedSlabCode}
                              {r.matchedSlabType === 'FLAT_BONUS' && r.matchedSlabFlatBonus != null && ` (₹${r.matchedSlabFlatBonus})`}
                              {r.matchedSlabType === 'MULTIPLIER' && r.matchedSlabMultiplier != null && ` (${r.matchedSlabMultiplier}x)`}
                            </span>
                          ) : '—'}
                        </td>
                        <td className="px-3 py-3 text-center">
                          <StatusBadge tone={r.lineStatus === 'OK' ? 'success' : 'danger'}>
                            {r.lineStatus}
                          </StatusBadge>
                        </td>
                      </tr>
                      {expandedRows.has(r.id) && r.dailyBreakdown.length > 0 && (
                        <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
                          <td colSpan={15} className="px-6 py-3">
                            <div className="overflow-x-auto rounded-lg border" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
                              <table className="min-w-full text-xs">
                                <thead>
                                  <tr style={{ borderBottom: '1px solid var(--border-main)' }}>
                                    <th className="px-2 py-2 text-left font-semibold" style={{ color: 'var(--text-secondary)' }}>Date</th>
                                    <th className="px-2 py-2 text-left font-semibold" style={{ color: 'var(--text-secondary)' }}>Day</th>
                                    <th className="px-2 py-2 text-left font-semibold" style={{ color: 'var(--text-secondary)' }}>Shift</th>
                                    <th className="px-2 py-2 text-left font-semibold" style={{ color: 'var(--text-secondary)' }}>Status</th>
                                    <th className="px-2 py-2 text-left font-semibold" style={{ color: 'var(--text-secondary)' }}>In</th>
                                    <th className="px-2 py-2 text-left font-semibold" style={{ color: 'var(--text-secondary)' }}>Out</th>
                                    <th className="px-2 py-2 text-right font-semibold" style={{ color: 'var(--text-secondary)' }}>OT Calc Min</th>
                                    <th className="px-2 py-2 text-right font-semibold" style={{ color: 'var(--text-secondary)' }}>OT Appr Min</th>
                                    <th className="px-2 py-2 text-left font-semibold" style={{ color: 'var(--text-secondary)' }}>Approval</th>
                                    <th className="px-2 py-2 text-left font-semibold" style={{ color: 'var(--text-secondary)' }}>Settlement</th>
                                    <th className="px-2 py-2 text-left font-semibold" style={{ color: 'var(--text-secondary)' }}>Day Type</th>
                                    <th className="px-2 py-2 text-right font-semibold" style={{ color: 'var(--text-secondary)' }}>Factor</th>
                                    <th className="px-2 py-2 text-right font-semibold" style={{ color: 'var(--text-secondary)' }}>Payable Min</th>
                                    <th className="px-2 py-2 text-left font-semibold" style={{ color: 'var(--text-secondary)' }}>Payable Status</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {r.dailyBreakdown.map((d, i) => (
                                    <tr key={i} style={{ borderTop: '1px solid var(--border-main)', backgroundColor: i % 2 === 1 ? 'var(--bg-subtle)' : undefined }}>
                                      <td className="px-2 py-2 tabular-nums" style={{ color: 'var(--text-primary)' }}>{d.date}</td>
                                      <td className="px-2 py-2" style={{ color: 'var(--text-muted)' }}>{d.dayOfWeek}</td>
                                      <td className="px-2 py-2" style={{ color: 'var(--text-primary)' }}>{d.shiftCode}</td>
                                      <td className="px-2 py-2" style={{ color: 'var(--text-primary)' }}>{d.status}</td>
                                      <td className="px-2 py-2 tabular-nums" style={{ color: 'var(--text-primary)' }}>{d.inTime}</td>
                                      <td className="px-2 py-2 tabular-nums" style={{ color: 'var(--text-primary)' }}>{d.outTime}</td>
                                      <td className="px-2 py-2 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{d.otMinutesCalculated}</td>
                                      <td className="px-2 py-2 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{d.otMinutesApproved ?? '—'}</td>
                                      <td className="px-2 py-2" style={{ color: 'var(--text-primary)' }}>{d.otApprovalStatus}</td>
                                      <td className="px-2 py-2" style={{ color: 'var(--text-primary)' }}>{d.otSettlementType}</td>
                                      <td className="px-2 py-2"><span style={{ color: dayTypeColor[d.dayType] ?? 'var(--text-primary)' }}>{d.dayType}</span></td>
                                      <td className="px-2 py-2 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{d.factorApplied.toFixed(2)}x</td>
                                      <td className="px-2 py-2 text-right font-medium tabular-nums" style={{ color: 'var(--text-primary)' }}>{d.payableOtMinutes}</td>
                                      <td className="px-2 py-2">
                                        <StatusBadge tone={payableStatusTone[d.payableStatus] ?? 'neutral'}>
                                          {d.payableStatus}
                                        </StatusBadge>
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  ))}
                </tbody>
                {data.rows.length > 0 && (
                  <tfoot>
                    <tr style={{ borderTop: '2px solid var(--border-main)', backgroundColor: 'var(--bg-hover)' }}>
                      <td colSpan={5}></td>
                      <td className="px-3 py-3 text-right font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{data.totals.otHoursSource.toFixed(2)}</td>
                      <td className="px-3 py-3 text-right font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{data.totals.totalPayableOtHours.toFixed(2)}</td>
                      <td colSpan={4}></td>
                      <td className="px-3 py-3 text-right font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(data.totals.otAmountComputed)}</td>
                      <td className="px-3 py-3 text-right font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(data.totals.otIncentiveAmountComputed)}</td>
                      <td colSpan={2}></td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </SectionCard>
        </div>
      ) : null}
    </div>
  );
}
