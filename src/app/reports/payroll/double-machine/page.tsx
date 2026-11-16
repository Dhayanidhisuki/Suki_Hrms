/**
 * Complete Double Machine Report — source + computed data side-by-side.
 *
 * Monthly summary per employee with expandable per-day detail.
 * Shows source (DoubleMachineEntry per-day entries, DoubleMachineIncentive
 * legacy manual HR entry) vs computed (PayrollLineComponent DM_INCENTIVE)
 * with reconciliation match/mismatch indicators.
 */

'use client';

import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import {
  Alert, Button, DataTable, KPICard, KPIGrid, PageHeader, PreviewButton, SearchableSelect, SectionCard, Spinner,
  StatusBadge, statusTone, useToast, ExportExcelButton, xlsxPreviewSource, type BadgeTone, type Column,
} from '@/components/ui';
import { ReportChartCard } from '@/components/ui/ReportCharts';
import { ReportLollipopChart } from '@/components/ui/ReportVariety';
import Icon from '@/components/layout/NavIcons';
import { exportMatch } from '@/lib/reportXlsx';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { empId, EMP_ID_LABEL } from '@/lib/employeeId';
import { usePersistedState } from '@/hooks/usePersistedState';

interface DmDailyRow {
  id: number;
  date: string;
  machine1: string;
  machine2: string;
  numMachines: number;
  workingHours: number;
  incentiveRate: number;
  calculatedIncentive: number;
  status: string;
  hrRemarks: string | null;
  approvedAt: string | null;
}

interface DmRow {
  id: number;
  employeeCode: string;
  oldEmployeeCode: string | null;
  employeeName: string;
  department: string;
  designation: string;
  totalEntries: number;
  approvedEntries: number;
  pendingEntries: number;
  rejectedEntries: number;
  totalWorkingHours: number;
  totalApprovedWorkingHours: number;
  totalCalculatedIncentive: number;
  totalApprovedIncentive: number;
  legacyDoubleMachine: number;
  legacyAttendanceBonus: number;
  legacyShiftIncentive: number;
  legacyOtWeeklyInc: number;
  legacyEmployeeR: number;
  legacyStatus: string;
  computedDmIncentive: number;
  computedIsAdhoc: boolean;
  sourceVsComputedDiff: number;
  sourceVsComputedMatch: boolean;
  dailyBreakdown: DmDailyRow[];
}

interface ReportData {
  run: { id: number; year: number; month: number; status: string } | null;
  rows: DmRow[];
  totals: {
    totalEntries: number;
    approvedEntries: number;
    totalWorkingHours: number;
    totalApprovedWorkingHours: number;
    totalCalculatedIncentive: number;
    totalApprovedIncentive: number;
    computedDmIncentive: number;
    legacyDoubleMachine: number;
  };
}

const money = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const MONTH_OPTIONS = Array.from({ length: 12 }, (_, i) => i + 1).map((m) => ({
  value: m,
  label: new Date(2000, m - 1, 1).toLocaleString('default', { month: 'long' }),
}));

const legacyStatusTone: Record<string, BadgeTone> = {
  draft: 'neutral',
  process: 'warning',
  hold: 'danger',
  complete: 'success',
};

export default function DoubleMachineReportPage() {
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
      const res = await fetch(`/api/reports/payroll/double-machine?year=${year}&month=${month}`);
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

  // Department / designation / legacy status come from the row; employee type
  // from the employee directory.
  const directory = useEmployeeDirectory();
  const filterDefs = useMemo<FilterDef<DmRow>[]>(() => [
    { key: 'department', label: 'Departments', get: (r) => r.department },
    { key: 'designation', label: 'Designations', get: (r) => r.designation },
    ...(directory.byCode.size > 0
      ? ([{ key: 'employeeType', label: 'Employee Types', get: (r) => directory.byCode.get(r.employeeCode)?.employeeType }] as FilterDef<DmRow>[])
      : []),
    {
      key: 'match',
      label: 'Reconciliation',
      options: [
        { value: 'match', label: 'Match', test: (r) => (r.totalApprovedIncentive > 0 || r.computedDmIncentive > 0) && r.sourceVsComputedMatch },
        { value: 'mismatch', label: 'Mismatch', test: (r) => (r.totalApprovedIncentive > 0 || r.computedDmIncentive > 0) && !r.sourceVsComputedMatch },
      ],
    },
    { key: 'legacyStatus', label: 'Legacy Status', get: (r) => r.legacyStatus },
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
    setExpandedRows(new Set(shownRows.filter((r) => r.totalEntries > 0).map((r) => r.id)));
  };

  const collapseAll = () => {
    setExpandedRows(new Set());
  };

  const columns = useMemo<Column<DmRow>[]>(() => [
    {
      key: 'expand',
      label: '',
      icon: false,
      className: 'w-8',
      render: (r) => (r.totalEntries > 0 ? <Icon name={expandedRows.has(r.id) ? 'chevron-down' : 'chevron'} size={14} strokeWidth={2} style={{ color: 'var(--primary)' }} /> : null),
    },
    { key: 'employeeCode', label: EMP_ID_LABEL, sortable: true, render: (r) => <span className="font-medium">{empId(r)}</span> },
    { key: 'employeeName', label: 'Name', sortable: true },
    { key: 'department', label: 'Dept', sortable: true },
    { key: 'totalEntries', label: 'Entries', numeric: true, numericValue: (r) => r.totalEntries },
    { key: 'approvedEntries', label: 'Approved', numeric: true, numericValue: (r) => r.approvedEntries, render: (r) => <span className="text-xs font-medium" style={{ color: 'var(--color-success)' }}>{r.approvedEntries}</span> },
    { key: 'pendingEntries', label: 'Pending', numeric: true, numericValue: (r) => r.pendingEntries, render: (r) => <span className="text-xs font-medium" style={{ color: r.pendingEntries > 0 ? 'var(--color-warning)' : 'var(--text-muted)' }}>{r.pendingEntries}</span> },
    { key: 'totalWorkingHours', label: 'Work Hrs', numeric: true, numericValue: (r) => r.totalWorkingHours, render: (r) => r.totalWorkingHours.toFixed(2) },
    { key: 'totalCalculatedIncentive', label: 'Calc Incentive (Source)', numeric: true, numericValue: (r) => r.totalCalculatedIncentive, render: (r) => money(r.totalCalculatedIncentive) },
    { key: 'totalApprovedIncentive', label: 'Approved Incentive (Source)', numeric: true, numericValue: (r) => r.totalApprovedIncentive, render: (r) => <span className="font-medium">{money(r.totalApprovedIncentive)}</span> },
    { key: 'computedDmIncentive', label: 'DM Incentive (Payroll)', numeric: true, numericValue: (r) => r.computedDmIncentive, render: (r) => <span className="font-medium">{money(r.computedDmIncentive)}</span> },
    {
      key: 'match',
      label: 'Match',
      render: (r) => (r.totalApprovedIncentive > 0 || r.computedDmIncentive > 0 ? (
        <StatusBadge tone={r.sourceVsComputedMatch ? 'success' : 'danger'}>
          <Icon name={r.sourceVsComputedMatch ? 'check' : 'close'} size={12} strokeWidth={2.5} />
          {r.sourceVsComputedMatch ? 'Match' : 'Mismatch'}
        </StatusBadge>
      ) : (
        <span className="text-xs" style={{ color: 'var(--text-muted)' }}>—</span>
      )),
    },
    { key: 'legacyDoubleMachine', label: 'Legacy DM', numeric: true, numericValue: (r) => r.legacyDoubleMachine, render: (r) => (r.legacyDoubleMachine > 0 ? money(r.legacyDoubleMachine) : '—') },
    {
      key: 'legacyStatus',
      label: 'Legacy Status',
      render: (r) => (r.legacyStatus !== '—' ? (
        <StatusBadge tone={legacyStatusTone[r.legacyStatus] ?? 'neutral'}>{r.legacyStatus}</StatusBadge>
      ) : (
        <span className="text-xs" style={{ color: 'var(--text-muted)' }}>—</span>
      )),
    },
  ], [expandedRows]);

  const renderDetail = (r: DmRow) => (
    <>
    <div className="overflow-x-auto rounded-lg border" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
      <table className="min-w-full text-xs">
        <thead>
          <tr style={{ borderBottom: '1px solid var(--border-main)' }}>
            <th className="px-2 py-2 text-left font-semibold" style={{ color: 'var(--text-secondary)' }}>Date</th>
            <th className="px-2 py-2 text-left font-semibold" style={{ color: 'var(--text-secondary)' }}>Machine 1</th>
            <th className="px-2 py-2 text-left font-semibold" style={{ color: 'var(--text-secondary)' }}>Machine 2</th>
            <th className="px-2 py-2 text-center font-semibold" style={{ color: 'var(--text-secondary)' }}>Num Machines</th>
            <th className="px-2 py-2 text-right font-semibold" style={{ color: 'var(--text-secondary)' }}>Working Hours</th>
            <th className="px-2 py-2 text-right font-semibold" style={{ color: 'var(--text-secondary)' }}>Incentive Rate</th>
            <th className="px-2 py-2 text-right font-semibold" style={{ color: 'var(--text-secondary)' }}>Calculated Incentive</th>
            <th className="px-2 py-2 text-center font-semibold" style={{ color: 'var(--text-secondary)' }}>Status</th>
            <th className="px-2 py-2 text-left font-semibold" style={{ color: 'var(--text-secondary)' }}>HR Remarks</th>
          </tr>
        </thead>
        <tbody>
          {r.dailyBreakdown.map((d, i) => (
            <tr key={i} style={{ borderTop: '1px solid var(--border-main)', backgroundColor: i % 2 === 1 ? 'var(--bg-subtle)' : undefined }}>
              <td className="px-2 py-2 tabular-nums" style={{ color: 'var(--text-primary)' }}>{d.date}</td>
              <td className="px-2 py-2" style={{ color: 'var(--text-primary)' }}>{d.machine1}</td>
              <td className="px-2 py-2" style={{ color: 'var(--text-primary)' }}>{d.machine2}</td>
              <td className="px-2 py-2 text-center tabular-nums" style={{ color: 'var(--text-primary)' }}>{d.numMachines}</td>
              <td className="px-2 py-2 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{d.workingHours.toFixed(2)}</td>
              <td className="px-2 py-2 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(d.incentiveRate)}</td>
              <td className="px-2 py-2 text-right font-medium tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(d.calculatedIncentive)}</td>
              <td className="px-2 py-2 text-center">
                <StatusBadge tone={statusTone(d.status)}>
                  {d.status}
                </StatusBadge>
              </td>
              <td className="px-2 py-2" style={{ color: 'var(--text-muted)' }}>{d.hrRemarks ?? '—'}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr style={{ borderTop: '2px solid var(--border-main)' }}>
            <td colSpan={4} className="px-2 py-2 text-right font-bold" style={{ color: 'var(--text-primary)' }}>Totals:</td>
            <td className="px-2 py-2 text-right font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{r.totalWorkingHours.toFixed(2)}</td>
            <td></td>
            <td className="px-2 py-2 text-right font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(r.totalCalculatedIncentive)}</td>
            <td colSpan={2}></td>
          </tr>
        </tfoot>
      </table>
    </div>
    {/* Legacy entry info */}
    {r.legacyDoubleMachine > 0 && (
      <div className="mt-3 rounded-lg border p-3 text-xs" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
        <div className="font-semibold mb-1" style={{ color: 'var(--text-primary)' }}>Legacy DoubleMachineIncentive Entry (Manual HR)</div>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-5" style={{ color: 'var(--text-primary)' }}>
          <div>DM: <span className="font-medium tabular-nums">{money(r.legacyDoubleMachine)}</span></div>
          <div>Att Bonus: <span className="font-medium tabular-nums">{money(r.legacyAttendanceBonus)}</span></div>
          <div>Shift Inc: <span className="font-medium tabular-nums">{money(r.legacyShiftIncentive)}</span></div>
          <div>OT Weekly: <span className="font-medium tabular-nums">{money(r.legacyOtWeeklyInc)}</span></div>
          <div>Employee R: <span className="font-medium tabular-nums">{money(r.legacyEmployeeR)}</span></div>
        </div>
        <div className="mt-1" style={{ color: 'var(--text-muted)' }}>Status: {r.legacyStatus}</div>
      </div>
    )}
    </>
  );

  const exportUrl = (detail: boolean) => {
    const params = new URLSearchParams({ year: String(year), month: String(month), format: 'csv' });
    if (detail) params.set('detail', '1');
    return `/api/reports/payroll/double-machine?${params.toString()}`;
  };

  const sourceComputedDiff = data ? Math.abs(data.totals.totalApprovedIncentive - data.totals.computedDmIncentive) : 0;
  const topIncentiveChartData = useMemo(
    () =>
      (data?.rows ?? [])
        .slice()
        .sort((a, b) => b.computedDmIncentive - a.computedDmIncentive)
        .filter((r) => r.computedDmIncentive > 0)
        .slice(0, 10)
        .map((r) => ({ name: empId(r), amount: r.computedDmIncentive })),
    [data]
  );

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Reports"
        title="Complete Double Machine Report"
        description="Per-employee double-machine incentive — source day entries and legacy manual HR entries reconciled against the payroll-computed DM incentive."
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
              source={xlsxPreviewSource(exportUrl(false), { title: `Double Machine Summary — ${month}/${year}`, fileName: `double-machine-summary-${year}-${month}.xlsx`, filters: tableFilters.active, match: exportMatch(data?.rows ?? [], shownRows) })}
              title={`Double Machine Summary — ${month}/${year}`}
              fileName={`double-machine-summary-${year}-${month}.xlsx`}
            />
            <ExportExcelButton
              source={exportUrl(false)}
              title={`Double Machine Summary — ${month}/${year}`}
              fileName={`double-machine-summary-${year}-${month}.xlsx`}
              variant="primary"
              size="sm"
              label="Export Summary"
              filters={tableFilters.active}
              match={exportMatch(data?.rows ?? [], shownRows)}
            />
            <PreviewButton
              label="Preview Detail"
              source={xlsxPreviewSource(exportUrl(true), { title: `Double Machine Detail — ${month}/${year}`, fileName: `double-machine-detail-${year}-${month}.xlsx` })}
              title={`Double Machine Detail — ${month}/${year}`}
              fileName={`double-machine-detail-${year}-${month}.xlsx`}
            />
            <ExportExcelButton
              source={exportUrl(true)}
              title={`Double Machine Detail — ${month}/${year}`}
              fileName={`double-machine-detail-${year}-${month}.xlsx`}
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
          {/* Summary Cards */}
          <KPIGrid columns={4}>
            <KPICard label="Employees with DM Entries" value={data.rows.length} tone="info" />
            <KPICard label="Total Approved Incentive (Source)" value={money(data.totals.totalApprovedIncentive)} tone="success" />
            <KPICard label="Computed DM Incentive (Payroll)" value={money(data.totals.computedDmIncentive)} tone="accent" />
            <KPICard label="Source vs Computed Diff" value={money(sourceComputedDiff)} tone={sourceComputedDiff > 1 ? 'danger' : 'success'} />
          </KPIGrid>

          <ReportChartCard title="Top 10 Computed DM Incentive (Payroll)" height={280}>
            <ReportLollipopChart data={topIncentiveChartData} xKey="name" yKey="amount" seriesName="Amount" valueFormatter={(n) => money(n)} axisFormatter={(n) => new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 1 }).format(n)} />
          </ReportChartCard>

          {/* Monthly Summary Table */}
          <SectionCard
            title="Per-Employee Double Machine"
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
              onRowClick={(r) => { if (r.totalEntries > 0) toggleRow(r.id); }}
              renderExpandedRow={(r) => (expandedRows.has(r.id) && r.dailyBreakdown.length > 0 ? <div className="px-3 py-2">{renderDetail(r)}</div> : null)}
              emptyMessage={data.rows.length === 0 ? 'No double machine entries found for this period.' : 'No employees match the selected filters.'}
            />
            {data.rows.length > 0 && (
              <div className="flex flex-wrap justify-end gap-6 border-t px-4 py-3 text-sm font-semibold tabular-nums" style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}>
                <span>Entries: {data.totals.totalEntries}</span>
                <span style={{ color: 'var(--color-success)' }}>Approved: {data.totals.approvedEntries}</span>
                <span>Work Hrs: {data.totals.totalWorkingHours.toFixed(2)}</span>
                <span>Calc Incentive: {money(data.totals.totalCalculatedIncentive)}</span>
                <span>Approved Incentive: {money(data.totals.totalApprovedIncentive)}</span>
                <span>DM Incentive: {money(data.totals.computedDmIncentive)}</span>
              </div>
            )}
          </SectionCard>
        </div>
      ) : null}
    </div>
  );
}
