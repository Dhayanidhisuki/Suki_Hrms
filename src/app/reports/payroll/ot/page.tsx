/**
 * Complete OT Report — source + computed data side-by-side.
 *
 * Monthly summary per employee with expandable per-day OT detail.
 * Shows source (DailyAttendance OT minutes, MonthlyAttendanceSummary)
 * vs computed (PayrollLine OT amount, OT incentive) with OT plan config.
 */

'use client';

import { Fragment, useState, useEffect, useCallback, useRef, useMemo } from 'react';
import {
  Alert, Button, KPICard, KPIGrid, PageHeader, SearchableSelect, SectionCard,
  Spinner, StatusBadge, useToast,
} from '@/components/ui';
import { ReportChartCard } from '@/components/ui/ReportCharts';
import { ReportLollipopChart } from '@/components/ui/ReportVariety';
import Icon from '@/components/layout/NavIcons';
import { downloadUrl } from '@/lib/downloadUrl';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { empId, EMP_ID_LABEL } from '@/lib/employeeId';
import { usePersistedState } from '@/hooks/usePersistedState';

interface DailyOtRow {
  date: string;
  shiftCode: string;
  shiftName: string;
  status: string;
  otMinutesCalculated: number;
  otMinutesApproved: number | null;
  otApprovalStatus: string;
  otSettlementType: string;
  dayType: string;
  factorApplied: number;
  payableOtMinutes: number;
  payableOtHours: number;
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
  otMinutesFromDaysSource: number;
  otHoursFromDaysSource: number;
  attendanceStatus: string;
  payableDays: number;
  lopDays: number;
  otAmountComputed: number;
  otIncentiveAmountComputed: number;
  lineStatus: string;
  otPlanCode: string;
  otPlanName: string;
  otBasis: string;
  otRateMultiplier: number;
  applicableAfterMinutes: number;
  maxOtHoursPerDay: number | null;
  maxOtHoursPerWeek: number | null;
  maxOtHoursPerMonth: number | null;
  matchedSlabCode: string | null;
  matchedSlabName: string | null;
  matchedSlabType: string | null;
  matchedSlabFlatBonus: number | null;
  matchedSlabMultiplier: number | null;
  dailyBreakdown: DailyOtRow[];
  dailyOtDays: number;
}

interface OtPlanInfo {
  code: string;
  name: string;
  otBasis: string;
  rateMultiplier: number;
  applicableAfterMinutes: number;
  maxOtHoursPerDay: number | null;
  maxOtHoursPerWeek: number | null;
  maxOtHoursPerMonth: number | null;
}

interface ReportData {
  run: { id: number; year: number; month: number; status: string } | null;
  otPlan: OtPlanInfo | null;
  rows: OtRow[];
  totals: {
    otHoursSource: number;
    otHoursFromDaysSource: number;
    otAmountComputed: number;
    otIncentiveAmountComputed: number;
    employeesWithOt: number;
  };
}

const money = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const dayTypeColor: Record<string, string> = {
  weekday: 'var(--text-muted)',
  weeklyOff: 'var(--color-info)',
  holiday: 'var(--color-danger)',
};

const MONTH_OPTIONS = Array.from({ length: 12 }, (_, i) => i + 1).map((m) => ({
  value: m,
  label: new Date(2000, m - 1, 1).toLocaleString('default', { month: 'long' }),
}));

export default function OtReportPage() {
  const [year, setYear] = usePersistedState('year', new Date().getFullYear());
  const [month, setMonth] = usePersistedState('month', new Date().getMonth() + 1);
  const [data, setData] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  const [expandedRows, setExpandedRows] = useState<Set<number>>(new Set());

  // Discards a stale response rather than letting it clobber a later one —
  // React dev-mode's StrictMode double-invoke otherwise fires two real
  // requests on mount. Same fetchSeqRef pattern as Daily Attendance.
  const fetchSeqRef = useRef(0);
  const fetchData = useCallback(async () => {
    const seq = ++fetchSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/reports/payroll/ot?year=${year}&month=${month}`);
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error ?? 'Failed to load report');
      if (seq !== fetchSeqRef.current) return;
      setData(json);
    } catch (err) {
      if (seq !== fetchSeqRef.current) return;
      setData(null);
      const message = err instanceof Error ? err.message : 'Failed to load report';
      setError(message);
      toast.error(message);
    } finally {
      if (seq === fetchSeqRef.current) setLoading(false);
    }
  }, [year, month, toast]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  // Department / designation / line status come from the row; employee type from
  // the employee directory.
  const directory = useEmployeeDirectory();
  const filterDefs = useMemo<FilterDef<OtRow>[]>(() => [
    { key: 'department', label: 'Departments', get: (r) => r.department },
    { key: 'designation', label: 'Designations', get: (r) => r.designation },
    ...(directory.byCode.size > 0
      ? ([{ key: 'employeeType', label: 'Employee Types', get: (r) => directory.byCode.get(r.employeeCode)?.employeeType }] as FilterDef<OtRow>[])
      : []),
    {
      key: 'otAllowed',
      label: 'OT Eligibility',
      options: [
        { value: 'allowed', label: 'OT allowed', test: (r) => r.overtimeAllowed },
        { value: 'notAllowed', label: 'OT not allowed', test: (r) => !r.overtimeAllowed },
      ],
    },
    { key: 'lineStatus', label: 'Line Status', get: (r) => r.lineStatus },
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
    setExpandedRows(new Set(shownRows.filter((r) => r.dailyOtDays > 0).map((r) => r.id)));
  };

  const collapseAll = () => {
    setExpandedRows(new Set());
  };

  const handleExport = (detail: boolean) => {
    const params = new URLSearchParams({ year: String(year), month: String(month), format: 'csv' });
    if (detail) params.set('detail', '1');
    downloadUrl(`/api/reports/payroll/ot?${params.toString()}`);
  };

  const topOtAmountChartData = useMemo(
    () =>
      (data?.rows ?? [])
        .slice()
        .sort((a, b) => b.otAmountComputed - a.otAmountComputed)
        .filter((r) => r.otAmountComputed > 0)
        .slice(0, 10)
        .map((r) => ({ name: empId(r), amount: r.otAmountComputed })),
    [data]
  );

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Reports"
        title="Complete OT Report"
        description="Monthly OT summary per employee — source attendance hours beside the OT amount and incentive computed by payroll, with the OT plan config used."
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
      ) : error ? (
        <Alert tone="danger">{error}</Alert>
      ) : data ? (
        <div className="space-y-4">
          {/* OT Plan Config */}
          {data.otPlan && (
            <SectionCard title="OT Plan Config Used">
              <div className="grid grid-cols-2 gap-4 md:grid-cols-4 lg:grid-cols-8">
                <div>
                  <div className="text-xs" style={{ color: 'var(--text-muted)' }}>Plan</div>
                  <div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{data.otPlan.code}</div>
                </div>
                <div>
                  <div className="text-xs" style={{ color: 'var(--text-muted)' }}>Basis</div>
                  <div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{data.otPlan.otBasis}</div>
                </div>
                <div>
                  <div className="text-xs" style={{ color: 'var(--text-muted)' }}>Rate Multiplier</div>
                  <div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{data.otPlan.rateMultiplier.toFixed(2)}x</div>
                </div>
                <div>
                  <div className="text-xs" style={{ color: 'var(--text-muted)' }}>Threshold (min)</div>
                  <div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{data.otPlan.applicableAfterMinutes}</div>
                </div>
                <div>
                  <div className="text-xs" style={{ color: 'var(--text-muted)' }}>Max/Day (hrs)</div>
                  <div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{data.otPlan.maxOtHoursPerDay ?? 'No cap'}</div>
                </div>
                <div>
                  <div className="text-xs" style={{ color: 'var(--text-muted)' }}>Max/Week (hrs)</div>
                  <div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{data.otPlan.maxOtHoursPerWeek ?? 'No cap'}</div>
                </div>
                <div>
                  <div className="text-xs" style={{ color: 'var(--text-muted)' }}>Max/Month (hrs)</div>
                  <div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{data.otPlan.maxOtHoursPerMonth ?? 'No cap'}</div>
                </div>
                <div>
                  <div className="text-xs" style={{ color: 'var(--text-muted)' }}>Run Status</div>
                  <div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{data.run?.status ?? 'No run'}</div>
                </div>
              </div>
            </SectionCard>
          )}

          {/* Summary Cards */}
          <KPIGrid columns={4}>
            <KPICard label="Employees with OT" value={data.totals.employeesWithOt} tone="info" />
            <KPICard label="Total OT Hours (Summary)" value={data.totals.otHoursSource.toFixed(2)} tone="accent" />
            <KPICard label="Total OT Amount (Payroll)" value={money(data.totals.otAmountComputed)} tone="success" />
            <KPICard label="Total OT Incentive (Payroll)" value={money(data.totals.otIncentiveAmountComputed)} tone="success" />
          </KPIGrid>

          <ReportChartCard title="Top 10 OT Amount (Payroll)" height={280}>
            <ReportLollipopChart data={topOtAmountChartData} xKey="name" yKey="amount" seriesName="Amount" valueFormatter={(n) => money(n)} axisFormatter={(n) => new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 1 }).format(n)} />
          </ReportChartCard>

          {/* Monthly Summary Table */}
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
                    <th className="px-3 py-3 text-left font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>{EMP_ID_LABEL}</th>
                    <th className="px-3 py-3 text-left font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Name</th>
                    <th className="px-3 py-3 text-left font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Dept</th>
                    <th className="px-3 py-3 text-center font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>OT Allowed</th>
                    <th className="px-3 py-3 text-right font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>OT Hours<br />(Summary)</th>
                    <th className="px-3 py-3 text-right font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>OT Hours<br />(Per-Day Sum)</th>
                    <th className="px-3 py-3 text-right font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>OT Amount<br />(Payroll)</th>
                    <th className="px-3 py-3 text-right font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>OT Incentive<br />(Payroll)</th>
                    <th className="px-3 py-3 text-left font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Slab Matched</th>
                    <th className="px-3 py-3 text-center font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Line Status</th>
                  </tr>
                </thead>
                <tbody>
                  {shownRows.length === 0 ? (
                    <tr>
                      <td colSpan={11} className="px-4 py-8 text-center" style={{ color: 'var(--text-muted)' }}>
                        {data.rows.length === 0 ? 'No employees found for this period.' : 'No employees match the selected filters.'}
                      </td>
                    </tr>
                  ) : (
                    shownRows.map((r, idx) => (
                      <Fragment key={r.id}>
                        <tr
                          className="transition-colors cursor-pointer"
                          style={{ borderTop: '1px solid var(--border-main)', backgroundColor: idx % 2 === 1 ? 'var(--bg-subtle)' : 'transparent' }}
                          onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--bg-hover)')}
                          onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = idx % 2 === 1 ? 'var(--bg-subtle)' : 'transparent')}
                          onClick={() => r.dailyOtDays > 0 && toggleRow(r.id)}
                        >
                          <td className="px-3 py-3 text-center">
                            {r.dailyOtDays > 0 && (
                              <Icon
                                name={expandedRows.has(r.id) ? 'chevron-down' : 'chevron'}
                                size={14}
                                strokeWidth={2}
                                className="inline-block"
                                style={{ color: 'var(--primary)' }}
                              />
                            )}
                          </td>
                          <td className="px-3 py-3 font-medium" style={{ color: 'var(--text-primary)' }}>{empId(r)}</td>
                          <td className="px-3 py-3" style={{ color: 'var(--text-primary)' }}>{r.employeeName}</td>
                          <td className="px-3 py-3" style={{ color: 'var(--text-primary)' }}>{r.department}</td>
                          <td className="px-3 py-3 text-center">
                            <StatusBadge tone={r.overtimeAllowed ? 'success' : 'danger'}>
                              {r.overtimeAllowed ? 'Yes' : 'No'}
                            </StatusBadge>
                          </td>
                          <td className="px-3 py-3 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{r.otHoursSource.toFixed(2)}</td>
                          <td className="px-3 py-3 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>
                            {r.otHoursFromDaysSource.toFixed(2)}
                            {r.otHoursSource > 0 && Math.abs(r.otHoursSource - r.otHoursFromDaysSource) > 0.01 && (
                              <span className="ml-1 text-xs" style={{ color: 'var(--color-warning)' }}>⚠</span>
                            )}
                          </td>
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
                            <td colSpan={11} className="px-6 py-3">
                              <div className="overflow-x-auto rounded-lg border" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
                                <table className="min-w-full text-xs">
                                  <thead>
                                    <tr style={{ borderBottom: '1px solid var(--border-main)' }}>
                                      <th className="px-2 py-2 text-left font-semibold" style={{ color: 'var(--text-secondary)' }}>Date</th>
                                      <th className="px-2 py-2 text-left font-semibold" style={{ color: 'var(--text-secondary)' }}>Shift</th>
                                      <th className="px-2 py-2 text-left font-semibold" style={{ color: 'var(--text-secondary)' }}>Status</th>
                                      <th className="px-2 py-2 text-right font-semibold" style={{ color: 'var(--text-secondary)' }}>OT Calc (min)</th>
                                      <th className="px-2 py-2 text-right font-semibold" style={{ color: 'var(--text-secondary)' }}>OT Approved (min)</th>
                                      <th className="px-2 py-2 text-left font-semibold" style={{ color: 'var(--text-secondary)' }}>Approval</th>
                                      <th className="px-2 py-2 text-left font-semibold" style={{ color: 'var(--text-secondary)' }}>Settlement</th>
                                      <th className="px-2 py-2 text-left font-semibold" style={{ color: 'var(--text-secondary)' }}>Day Type</th>
                                      <th className="px-2 py-2 text-right font-semibold" style={{ color: 'var(--text-secondary)' }}>Factor</th>
                                      <th className="px-2 py-2 text-right font-semibold" style={{ color: 'var(--text-secondary)' }}>Payable OT (min)</th>
                                      <th className="px-2 py-2 text-right font-semibold" style={{ color: 'var(--text-secondary)' }}>Payable OT (hrs)</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {r.dailyBreakdown.map((d, i) => (
                                      <tr key={i} style={{ borderTop: '1px solid var(--border-main)', backgroundColor: i % 2 === 1 ? 'var(--bg-subtle)' : undefined }}>
                                        <td className="px-2 py-2 tabular-nums" style={{ color: 'var(--text-primary)' }}>{d.date}</td>
                                        <td className="px-2 py-2" style={{ color: 'var(--text-primary)' }}>{d.shiftCode}</td>
                                        <td className="px-2 py-2" style={{ color: 'var(--text-primary)' }}>{d.status}</td>
                                        <td className="px-2 py-2 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{d.otMinutesCalculated}</td>
                                        <td className="px-2 py-2 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{d.otMinutesApproved ?? '—'}</td>
                                        <td className="px-2 py-2" style={{ color: 'var(--text-primary)' }}>{d.otApprovalStatus}</td>
                                        <td className="px-2 py-2" style={{ color: 'var(--text-primary)' }}>{d.otSettlementType}</td>
                                        <td className="px-2 py-2">
                                          <span style={{ color: dayTypeColor[d.dayType] ?? 'var(--text-primary)' }}>
                                            {d.dayType}
                                          </span>
                                        </td>
                                        <td className="px-2 py-2 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{d.factorApplied.toFixed(2)}x</td>
                                        <td className="px-2 py-2 text-right font-medium tabular-nums" style={{ color: 'var(--text-primary)' }}>{d.payableOtMinutes}</td>
                                        <td className="px-2 py-2 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{d.payableOtHours.toFixed(2)}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    ))
                  )}
                </tbody>
                {data.rows.length > 0 && (
                  <tfoot>
                    <tr style={{ borderTop: '2px solid var(--border-main)', backgroundColor: 'var(--bg-hover)' }}>
                      <td className="px-3 py-3" colSpan={5}></td>
                      <td className="px-3 py-3 text-right font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{data.totals.otHoursSource.toFixed(2)}</td>
                      <td className="px-3 py-3 text-right font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{data.totals.otHoursFromDaysSource.toFixed(2)}</td>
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
