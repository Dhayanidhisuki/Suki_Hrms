/**
 * Complete OT Report — source + computed data side-by-side.
 *
 * Monthly summary per employee with expandable per-day OT detail.
 * Shows source (DailyAttendance OT minutes, MonthlyAttendanceSummary)
 * vs computed (PayrollLine OT amount, OT incentive) with OT plan config.
 */

'use client';

import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import {
  Alert, Button, DataTable, KPICard, KPIGrid, PageHeader, PreviewButton, SearchableSelect, SectionCard,
  Spinner, StatusBadge, useToast, ExportExcelButton, xlsxPreviewSource, type Column,
} from '@/components/ui';
import { ReportChartCard } from '@/components/ui/ReportCharts';
import { ReportLollipopChart } from '@/components/ui/ReportVariety';
import Icon from '@/components/layout/NavIcons';
import { exportMatch } from '@/lib/reportXlsx';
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

  const columns = useMemo<Column<OtRow>[]>(() => [
    {
      key: 'expand',
      label: '',
      icon: false,
      className: 'w-8',
      render: (r) => (r.dailyOtDays > 0 ? <Icon name={expandedRows.has(r.id) ? 'chevron-down' : 'chevron'} size={14} strokeWidth={2} style={{ color: 'var(--primary)' }} /> : null),
    },
    { key: 'employeeCode', label: EMP_ID_LABEL, sortable: true, render: (r) => <span className="font-medium">{empId(r)}</span> },
    { key: 'employeeName', label: 'Name', sortable: true },
    { key: 'department', label: 'Dept', sortable: true },
    { key: 'overtimeAllowed', label: 'OT Allowed', render: (r) => <StatusBadge tone={r.overtimeAllowed ? 'success' : 'danger'}>{r.overtimeAllowed ? 'Yes' : 'No'}</StatusBadge> },
    { key: 'otHoursSource', label: 'OT Hours (Summary)', numeric: true, numericValue: (r) => r.otHoursSource, render: (r) => r.otHoursSource.toFixed(2) },
    {
      key: 'otHoursFromDaysSource',
      label: 'OT Hours (Per-Day Sum)',
      numeric: true,
      numericValue: (r) => r.otHoursFromDaysSource,
      render: (r) => (
        <>
          {r.otHoursFromDaysSource.toFixed(2)}
          {r.otHoursSource > 0 && Math.abs(r.otHoursSource - r.otHoursFromDaysSource) > 0.01 && (
            <span className="ml-1 text-xs" style={{ color: 'var(--color-warning)' }}>⚠</span>
          )}
        </>
      ),
    },
    { key: 'otAmountComputed', label: 'OT Amount (Payroll)', numeric: true, numericValue: (r) => r.otAmountComputed, render: (r) => <span className="font-medium">{money(r.otAmountComputed)}</span> },
    { key: 'otIncentiveAmountComputed', label: 'OT Incentive (Payroll)', numeric: true, numericValue: (r) => r.otIncentiveAmountComputed, render: (r) => money(r.otIncentiveAmountComputed) },
    {
      key: 'matchedSlabCode',
      label: 'Slab Matched',
      render: (r) => (r.matchedSlabCode ? (
        <span className="text-xs">
          {r.matchedSlabCode}
          {r.matchedSlabType === 'FLAT_BONUS' && r.matchedSlabFlatBonus != null && ` (₹${r.matchedSlabFlatBonus})`}
          {r.matchedSlabType === 'MULTIPLIER' && r.matchedSlabMultiplier != null && ` (${r.matchedSlabMultiplier}x)`}
        </span>
      ) : '—'),
    },
    { key: 'lineStatus', label: 'Line Status', render: (r) => <StatusBadge tone={r.lineStatus === 'OK' ? 'success' : 'danger'}>{r.lineStatus}</StatusBadge> },
  ], [expandedRows]);

  const renderDetail = (r: OtRow) => (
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
  );

  const exportUrl = (detail: boolean) => {
    const params = new URLSearchParams({ year: String(year), month: String(month), format: 'csv' });
    if (detail) params.set('detail', '1');
    return `/api/reports/payroll/ot?${params.toString()}`;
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
            <PreviewButton
              label="Preview Summary"
              source={xlsxPreviewSource(exportUrl(false), { title: `OT Summary — ${month}/${year}`, fileName: `payroll-ot-summary-${year}-${month}.xlsx`, filters: tableFilters.active, match: exportMatch(data?.rows ?? [], shownRows) })}
              title={`OT Summary — ${month}/${year}`}
              fileName={`payroll-ot-summary-${year}-${month}.xlsx`}
            />
            <ExportExcelButton
              source={exportUrl(false)}
              title={`OT Summary — ${month}/${year}`}
              fileName={`payroll-ot-summary-${year}-${month}.xlsx`}
              variant="primary"
              size="sm"
              label="Export Summary"
              filters={tableFilters.active}
              match={exportMatch(data?.rows ?? [], shownRows)}
            />
            <PreviewButton
              label="Preview Detail"
              source={xlsxPreviewSource(exportUrl(true), { title: `OT Detail — ${month}/${year}`, fileName: `payroll-ot-detail-${year}-${month}.xlsx` })}
              title={`OT Detail — ${month}/${year}`}
              fileName={`payroll-ot-detail-${year}-${month}.xlsx`}
            />
            <ExportExcelButton
              source={exportUrl(true)}
              title={`OT Detail — ${month}/${year}`}
              fileName={`payroll-ot-detail-${year}-${month}.xlsx`}
              variant="secondary"
              size="sm"
              label="Export Detail"
            />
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
            <DataTable
              columns={columns}
              data={shownRows}
              rowKey={(r) => r.id}
              filters={tableFilters.controls}
              clientPaging
              zebra
              onRowClick={(r) => { if (r.dailyOtDays > 0) toggleRow(r.id); }}
              renderExpandedRow={(r) => (expandedRows.has(r.id) && r.dailyBreakdown.length > 0 ? <div className="px-3 py-2">{renderDetail(r)}</div> : null)}
              emptyMessage={data.rows.length === 0 ? 'No employees found for this period.' : 'No employees match the selected filters.'}
            />
            {data.rows.length > 0 && (
              <div className="flex flex-wrap justify-end gap-6 border-t px-4 py-3 text-sm font-semibold tabular-nums" style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}>
                <span>OT Hours (Summary): {data.totals.otHoursSource.toFixed(2)}</span>
                <span>OT Hours (Per-Day Sum): {data.totals.otHoursFromDaysSource.toFixed(2)}</span>
                <span>OT Amount: {money(data.totals.otAmountComputed)}</span>
                <span>OT Incentive: {money(data.totals.otIncentiveAmountComputed)}</span>
              </div>
            )}
          </SectionCard>
        </div>
      ) : null}
    </div>
  );
}
