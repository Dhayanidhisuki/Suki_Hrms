/**
 * Complete Payroll Report — source + computed data side-by-side.
 *
 * Summary view: one row per employee with gross, OT, other earnings,
 * PF, ESI, PT, TDS, other deductions, net.
 * Toggle to full detail: all PayrollLineComponent rows (earning +
 * deduction) with source salary components and attendance data.
 */

'use client';

import { Fragment, useState, useEffect, useCallback, useRef, useMemo } from 'react';
import {
  Alert, Button, KPICard, KPIGrid, PageHeader, SearchableSelect, SectionCard, Spinner,
  StatusBadge, useToast,
} from '@/components/ui';
import { ReportChartCard, ReportDonutChart } from '@/components/ui/ReportCharts';
import Icon from '@/components/layout/NavIcons';
import { downloadUrl } from '@/lib/downloadUrl';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { empId, EMP_ID_LABEL } from '@/lib/employeeId';
import { usePersistedState } from '@/hooks/usePersistedState';

interface SourceSalaryComponent {
  code: string;
  name: string;
  type: string;
  amount: number;
  includeInPf: boolean;
  includeInEsi: boolean;
  includeInGross: boolean;
  grossTier: string;
}

interface ComputedComponent {
  id: number;
  code: string;
  name: string;
  type: string;
  amount: number;
  isAdhoc: boolean;
}

interface PayrollRow {
  id: number;
  employeeId: number;
  employeeCode: string;
  oldEmployeeCode: string | null;
  employeeName: string;
  department: string;
  designation: string;
  wageType: string;
  lineStatus: string;
  holdReason: string | null;
  attendanceStatus: string;
  totalWorkingDays: number;
  payableDays: number;
  lopDays: number;
  presentDays: number;
  otMinutesSource: number;
  lateMinutesSource: number;
  earlyOutMinutesSource: number;
  sourceGrossSalary: number;
  sourceSalaryComponents: SourceSalaryComponent[];
  totalWorkingDaysComputed: number;
  payableDaysComputed: number;
  lopDaysComputed: number;
  grossEarnings: number;
  fixedGross: number;
  additionalGross: number;
  performanceIncentive: number;
  otAmount: number;
  otIncentiveAmount: number;
  otherEarningsTotal: number;
  pfEmployee: number;
  pfEmployer: number;
  epsEmployer: number;
  esiEmployee: number;
  esiEmployer: number;
  professionalTax: number;
  tds: number;
  otherDeductionsTotal: number;
  lomAmount: number;
  lwfAmount: number;
  healthInsurance: number;
  licAmount: number;
  netSalary: number;
  pfApplicable: boolean;
  esiApplicable: boolean;
  ptApplicable: boolean;
  computedComponents: ComputedComponent[];
  earningsComponents: ComputedComponent[];
  deductionComponents: ComputedComponent[];
  sourceEarningsTotal: number;
  computedGrossEarnings: number;
  grossMatch: boolean;
}

interface ReportData {
  run: { id: number; year: number; month: number; status: string };
  headcount: { total: number; ok: number; hold: number };
  rows: PayrollRow[];
  totals: Record<string, number>;
}

const money = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const MONTH_OPTIONS = Array.from({ length: 12 }, (_, i) => i + 1).map((m) => ({
  value: m,
  label: new Date(2000, m - 1, 1).toLocaleString('default', { month: 'long' }),
}));

export default function PayrollDetailReportPage() {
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
      const res = await fetch(`/api/reports/payroll/detail?year=${year}&month=${month}`);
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

  // Department / designation / wage type / status come from the row; employee
  // type from the employee directory.
  const directory = useEmployeeDirectory();
  const filterDefs = useMemo<FilterDef<PayrollRow>[]>(() => [
    { key: 'department', label: 'Departments', get: (r) => r.department },
    { key: 'designation', label: 'Designations', get: (r) => r.designation },
    ...(directory.byId.size > 0
      ? ([{ key: 'employeeType', label: 'Employee Types', get: (r) => directory.byId.get(r.employeeId)?.employeeType }] as FilterDef<PayrollRow>[])
      : []),
    { key: 'wageType', label: 'Wage Types', get: (r) => r.wageType },
    { key: 'lineStatus', label: 'Statuses', get: (r) => r.lineStatus },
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
    setExpandedRows(new Set(shownRows.map((r) => r.id)));
  };

  const collapseAll = () => {
    setExpandedRows(new Set());
  };

  const handleExport = (full: boolean) => {
    const params = new URLSearchParams({ year: String(year), month: String(month), format: 'csv' });
    if (full) params.set('view', 'full');
    downloadUrl(`/api/reports/payroll/detail?${params.toString()}`);
  };

  const costChartData = useMemo(() => {
    if (!data) return [];
    const t = data.totals;
    return [
      { name: 'Net Salary', value: t.netSalary ?? 0, color: '#10b981' },
      {
        name: 'Deductions',
        value: (t.pfEmployee ?? 0) + (t.esiEmployee ?? 0) + (t.professionalTax ?? 0) + (t.tds ?? 0) + (t.otherDeductionsTotal ?? 0),
        color: '#f43f5e',
      },
    ];
  }, [data]);

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Reports"
        title="Complete Payroll Report"
        description="Per-employee source salary components and attendance alongside the payroll-computed earnings, deductions and net for the run."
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
              Export Full CSV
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
          {/* Headcount + Totals Cards */}
          <KPIGrid columns={3}>
            <KPICard label="Total Employees" value={data.headcount.total} tone="info" />
            <KPICard label="OK" value={data.headcount.ok} tone="success" />
            <KPICard label="HOLD" value={data.headcount.hold} tone="danger" />
          </KPIGrid>

          <ReportChartCard title="Net vs Deductions" subtitle="Company totals, OK lines only" height={260}>
            <ReportDonutChart
              data={costChartData}
              centerLabel={money(costChartData.reduce((s, d) => s + d.value, 0))}
              centerSubtext="net + deductions"
            />
          </ReportChartCard>

          {/* Totals Summary */}
          <SectionCard title="Company Totals (OK lines only)">
            <div className="grid grid-cols-2 gap-4 md:grid-cols-4 lg:grid-cols-6">
              <div><div className="text-xs" style={{ color: 'var(--text-muted)' }}>Gross Earnings</div><div className="text-sm font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(data.totals.grossEarnings ?? 0)}</div></div>
              <div><div className="text-xs" style={{ color: 'var(--text-muted)' }}>OT Amount</div><div className="text-sm font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(data.totals.otAmount ?? 0)}</div></div>
              <div><div className="text-xs" style={{ color: 'var(--text-muted)' }}>Other Earnings</div><div className="text-sm font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(data.totals.otherEarningsTotal ?? 0)}</div></div>
              <div><div className="text-xs" style={{ color: 'var(--text-muted)' }}>PF Employee</div><div className="text-sm font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(data.totals.pfEmployee ?? 0)}</div></div>
              <div><div className="text-xs" style={{ color: 'var(--text-muted)' }}>ESI Employee</div><div className="text-sm font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(data.totals.esiEmployee ?? 0)}</div></div>
              <div><div className="text-xs" style={{ color: 'var(--text-muted)' }}>Professional Tax</div><div className="text-sm font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(data.totals.professionalTax ?? 0)}</div></div>
              <div><div className="text-xs" style={{ color: 'var(--text-muted)' }}>TDS</div><div className="text-sm font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(data.totals.tds ?? 0)}</div></div>
              <div><div className="text-xs" style={{ color: 'var(--text-muted)' }}>LOM Amount</div><div className="text-sm font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(data.totals.lomAmount ?? 0)}</div></div>
              <div><div className="text-xs" style={{ color: 'var(--text-muted)' }}>LWF Amount</div><div className="text-sm font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(data.totals.lwfAmount ?? 0)}</div></div>
              <div><div className="text-xs" style={{ color: 'var(--text-muted)' }}>Health Insurance</div><div className="text-sm font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(data.totals.healthInsurance ?? 0)}</div></div>
              <div><div className="text-xs" style={{ color: 'var(--text-muted)' }}>Other Deductions</div><div className="text-sm font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(data.totals.otherDeductionsTotal ?? 0)}</div></div>
              <div><div className="text-xs" style={{ color: 'var(--text-muted)' }}>Net Salary</div><div className="text-sm font-bold tabular-nums" style={{ color: 'var(--color-success)' }}>{money(data.totals.netSalary ?? 0)}</div></div>
            </div>
          </SectionCard>

          {/* Summary Table */}
          <SectionCard
            title="Per-Employee Payroll"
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
                    <th className="px-3 py-3 text-center font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Payable</th>
                    <th className="px-3 py-3 text-center font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>LOP</th>
                    <th className="px-3 py-3 text-right font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Source Gross</th>
                    <th className="px-3 py-3 text-right font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Computed Gross</th>
                    <th className="px-3 py-3 text-right font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>OT</th>
                    <th className="px-3 py-3 text-right font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Other Earn</th>
                    <th className="px-3 py-3 text-right font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>PF</th>
                    <th className="px-3 py-3 text-right font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>ESI</th>
                    <th className="px-3 py-3 text-right font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>PT</th>
                    <th className="px-3 py-3 text-right font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>TDS</th>
                    <th className="px-3 py-3 text-right font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Other Ded</th>
                    <th className="px-3 py-3 text-right font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Net Salary</th>
                    <th className="px-3 py-3 text-center font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {shownRows.length === 0 ? (
                    <tr>
                      <td colSpan={17} className="px-4 py-8 text-center" style={{ color: 'var(--text-muted)' }}>
                        {data.rows.length === 0 ? 'No payroll lines for this period.' : 'No employees match the selected filters.'}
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
                          onClick={() => toggleRow(r.id)}
                        >
                          <td className="px-3 py-3 text-center">
                            <Icon
                              name={expandedRows.has(r.id) ? 'chevron-down' : 'chevron'}
                              size={14}
                              strokeWidth={2}
                              className="inline-block"
                              style={{ color: 'var(--primary)' }}
                            />
                          </td>
                          <td className="px-3 py-3 font-medium" style={{ color: 'var(--text-primary)' }}>{empId(r)}</td>
                          <td className="px-3 py-3" style={{ color: 'var(--text-primary)' }}>{r.employeeName}</td>
                          <td className="px-3 py-3" style={{ color: 'var(--text-primary)' }}>{r.department}</td>
                          <td className="px-3 py-3 text-center tabular-nums" style={{ color: 'var(--text-primary)' }}>{r.payableDays}</td>
                          <td className="px-3 py-3 text-center tabular-nums" style={{ color: 'var(--text-primary)' }}>{r.lopDays}</td>
                          <td className="px-3 py-3 text-right tabular-nums" style={{ color: 'var(--text-muted)' }}>{money(r.sourceGrossSalary)}</td>
                          <td className="px-3 py-3 text-right font-medium tabular-nums" style={{ color: 'var(--text-primary)' }}>
                            {money(r.grossEarnings)}
                            {!r.grossMatch && (
                              <span
                                className="ml-1 inline-flex align-middle"
                                title={`Source: ${r.sourceEarningsTotal.toFixed(2)}, Computed: ${r.computedGrossEarnings.toFixed(2)}`}
                              >
                                <Icon name="alert-circle" size={13} strokeWidth={2} style={{ color: 'var(--color-warning)' }} />
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-3 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(r.otAmount)}</td>
                          <td className="px-3 py-3 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(r.otherEarningsTotal)}</td>
                          <td className="px-3 py-3 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(r.pfEmployee)}</td>
                          <td className="px-3 py-3 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(r.esiEmployee)}</td>
                          <td className="px-3 py-3 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(r.professionalTax)}</td>
                          <td className="px-3 py-3 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(r.tds)}</td>
                          <td className="px-3 py-3 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(r.otherDeductionsTotal)}</td>
                          <td className="px-3 py-3 text-right font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(r.netSalary)}</td>
                          <td className="px-3 py-3 text-center">
                            <StatusBadge tone={r.lineStatus === 'OK' ? 'success' : 'danger'}>
                              {r.lineStatus}
                            </StatusBadge>
                          </td>
                        </tr>
                        {expandedRows.has(r.id) && (
                          <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
                            <td colSpan={17} className="px-6 py-4">
                              <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
                                {/* Source: Salary Components */}
                                <div>
                                  <h3 className="mb-2 text-xs font-semibold uppercase" style={{ color: 'var(--text-secondary)' }}>
                                    Source: Salary Components (Revision)
                                  </h3>
                                  <table className="min-w-full text-xs">
                                    <thead>
                                      <tr style={{ borderBottom: '1px solid var(--border-main)' }}>
                                        <th className="px-2 py-1 text-left font-semibold" style={{ color: 'var(--text-secondary)' }}>Code</th>
                                        <th className="px-2 py-1 text-left font-semibold" style={{ color: 'var(--text-secondary)' }}>Name</th>
                                        <th className="px-2 py-1 text-left font-semibold" style={{ color: 'var(--text-secondary)' }}>Type</th>
                                        <th className="px-2 py-1 text-right font-semibold" style={{ color: 'var(--text-secondary)' }}>Amount</th>
                                        <th className="px-2 py-1 text-center font-semibold" style={{ color: 'var(--text-secondary)' }}>PF</th>
                                        <th className="px-2 py-1 text-center font-semibold" style={{ color: 'var(--text-secondary)' }}>ESI</th>
                                        <th className="px-2 py-1 text-center font-semibold" style={{ color: 'var(--text-secondary)' }}>Gross</th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {r.sourceSalaryComponents.map((c, i) => (
                                        <tr key={i} style={{ borderTop: '1px solid var(--border-main)', backgroundColor: i % 2 === 1 ? 'var(--bg-subtle)' : undefined }}>
                                          <td className="px-2 py-1" style={{ color: 'var(--text-primary)' }}>{c.code}</td>
                                          <td className="px-2 py-1" style={{ color: 'var(--text-primary)' }}>{c.name}</td>
                                          <td className="px-2 py-1" style={{ color: c.type === 'earning' ? 'var(--color-success)' : 'var(--color-danger)' }}>{c.type}</td>
                                          <td className="px-2 py-1 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(c.amount)}</td>
                                          <td className="px-2 py-1 text-center" style={{ color: c.includeInPf ? 'var(--color-success)' : 'var(--text-muted)' }}>{c.includeInPf ? '✓' : '—'}</td>
                                          <td className="px-2 py-1 text-center" style={{ color: c.includeInEsi ? 'var(--color-success)' : 'var(--text-muted)' }}>{c.includeInEsi ? '✓' : '—'}</td>
                                          <td className="px-2 py-1 text-center" style={{ color: c.includeInGross ? 'var(--color-success)' : 'var(--text-muted)' }}>{c.includeInGross ? '✓' : '—'}</td>
                                        </tr>
                                      ))}
                                      <tr style={{ borderTop: '2px solid var(--border-main)' }}>
                                        <td colSpan={3} className="px-2 py-1 text-right font-bold" style={{ color: 'var(--text-primary)' }}>Source Gross Total:</td>
                                        <td className="px-2 py-1 text-right font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(r.sourceEarningsTotal)}</td>
                                        <td colSpan={3}></td>
                                      </tr>
                                    </tbody>
                                  </table>
                                  {/* Attendance source */}
                                  <div className="mt-3 space-y-1 text-xs">
                                    <div style={{ color: 'var(--text-muted)' }}>
                                      Attendance: <span style={{ color: 'var(--text-primary)' }}>{r.attendanceStatus}</span>
                                      {' · '}Payable: <span style={{ color: 'var(--text-primary)' }}>{r.payableDays}</span>
                                      {' · '}LOP: <span style={{ color: 'var(--text-primary)' }}>{r.lopDays}</span>
                                      {' · '}Wage Type: <span style={{ color: 'var(--text-primary)' }}>{r.wageType}</span>
                                    </div>
                                    {r.holdReason && (
                                      <div style={{ color: 'var(--color-danger)' }}>Hold: {r.holdReason}</div>
                                    )}
                                  </div>
                                </div>

                                {/* Computed: Earnings Components */}
                                <div>
                                  <h3 className="mb-2 text-xs font-semibold uppercase" style={{ color: 'var(--color-success)' }}>
                                    Computed: Earnings (PayrollLineComponent)
                                  </h3>
                                  <table className="min-w-full text-xs">
                                    <thead>
                                      <tr style={{ borderBottom: '1px solid var(--border-main)' }}>
                                        <th className="px-2 py-1 text-left font-semibold" style={{ color: 'var(--text-secondary)' }}>Code</th>
                                        <th className="px-2 py-1 text-left font-semibold" style={{ color: 'var(--text-secondary)' }}>Name</th>
                                        <th className="px-2 py-1 text-right font-semibold" style={{ color: 'var(--text-secondary)' }}>Amount</th>
                                        <th className="px-2 py-1 text-center font-semibold" style={{ color: 'var(--text-secondary)' }}>Adhoc</th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {r.earningsComponents.map((c, i) => (
                                        <tr key={i} style={{ borderTop: '1px solid var(--border-main)', backgroundColor: i % 2 === 1 ? 'var(--bg-subtle)' : undefined }}>
                                          <td className="px-2 py-1" style={{ color: 'var(--text-primary)' }}>{c.code}</td>
                                          <td className="px-2 py-1" style={{ color: 'var(--text-primary)' }}>{c.name}</td>
                                          <td className="px-2 py-1 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(c.amount)}</td>
                                          <td className="px-2 py-1 text-center" style={{ color: c.isAdhoc ? 'var(--color-warning)' : 'var(--text-muted)' }}>{c.isAdhoc ? '✓' : '—'}</td>
                                        </tr>
                                      ))}
                                      <tr style={{ borderTop: '2px solid var(--border-main)' }}>
                                        <td colSpan={2} className="px-2 py-1 text-right font-bold" style={{ color: 'var(--text-primary)' }}>Total Earnings:</td>
                                        <td className="px-2 py-1 text-right font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(r.earningsComponents.reduce((s, c) => s + c.amount, 0))}</td>
                                        <td></td>
                                      </tr>
                                    </tbody>
                                  </table>
                                </div>

                                {/* Computed: Deductions Components */}
                                <div>
                                  <h3 className="mb-2 text-xs font-semibold uppercase" style={{ color: 'var(--color-danger)' }}>
                                    Computed: Deductions (PayrollLineComponent)
                                  </h3>
                                  <table className="min-w-full text-xs">
                                    <thead>
                                      <tr style={{ borderBottom: '1px solid var(--border-main)' }}>
                                        <th className="px-2 py-1 text-left font-semibold" style={{ color: 'var(--text-secondary)' }}>Code</th>
                                        <th className="px-2 py-1 text-left font-semibold" style={{ color: 'var(--text-secondary)' }}>Name</th>
                                        <th className="px-2 py-1 text-right font-semibold" style={{ color: 'var(--text-secondary)' }}>Amount</th>
                                        <th className="px-2 py-1 text-center font-semibold" style={{ color: 'var(--text-secondary)' }}>Adhoc</th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {r.deductionComponents.map((c, i) => (
                                        <tr key={i} style={{ borderTop: '1px solid var(--border-main)', backgroundColor: i % 2 === 1 ? 'var(--bg-subtle)' : undefined }}>
                                          <td className="px-2 py-1" style={{ color: 'var(--text-primary)' }}>{c.code}</td>
                                          <td className="px-2 py-1" style={{ color: 'var(--text-primary)' }}>{c.name}</td>
                                          <td className="px-2 py-1 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(c.amount)}</td>
                                          <td className="px-2 py-1 text-center" style={{ color: c.isAdhoc ? 'var(--color-warning)' : 'var(--text-muted)' }}>{c.isAdhoc ? '✓' : '—'}</td>
                                        </tr>
                                      ))}
                                      {/* Statutory deductions not in PayrollLineComponent */}
                                      {r.pfEmployee > 0 && (
                                        <tr style={{ borderTop: '1px solid var(--border-main)' }}>
                                          <td className="px-2 py-1" style={{ color: 'var(--text-primary)' }}>PF</td>
                                          <td className="px-2 py-1" style={{ color: 'var(--text-primary)' }}>Provident Fund (Employee)</td>
                                          <td className="px-2 py-1 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(r.pfEmployee)}</td>
                                          <td className="px-2 py-1 text-center" style={{ color: 'var(--text-muted)' }}>—</td>
                                        </tr>
                                      )}
                                      {r.esiEmployee > 0 && (
                                        <tr style={{ borderTop: '1px solid var(--border-main)' }}>
                                          <td className="px-2 py-1" style={{ color: 'var(--text-primary)' }}>ESI</td>
                                          <td className="px-2 py-1" style={{ color: 'var(--text-primary)' }}>ESI (Employee)</td>
                                          <td className="px-2 py-1 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(r.esiEmployee)}</td>
                                          <td className="px-2 py-1 text-center" style={{ color: 'var(--text-muted)' }}>—</td>
                                        </tr>
                                      )}
                                      {r.professionalTax > 0 && (
                                        <tr style={{ borderTop: '1px solid var(--border-main)' }}>
                                          <td className="px-2 py-1" style={{ color: 'var(--text-primary)' }}>PT</td>
                                          <td className="px-2 py-1" style={{ color: 'var(--text-primary)' }}>Professional Tax</td>
                                          <td className="px-2 py-1 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(r.professionalTax)}</td>
                                          <td className="px-2 py-1 text-center" style={{ color: 'var(--text-muted)' }}>—</td>
                                        </tr>
                                      )}
                                      {r.tds > 0 && (
                                        <tr style={{ borderTop: '1px solid var(--border-main)' }}>
                                          <td className="px-2 py-1" style={{ color: 'var(--text-primary)' }}>TDS</td>
                                          <td className="px-2 py-1" style={{ color: 'var(--text-primary)' }}>Tax Deducted at Source</td>
                                          <td className="px-2 py-1 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(r.tds)}</td>
                                          <td className="px-2 py-1 text-center" style={{ color: 'var(--text-muted)' }}>—</td>
                                        </tr>
                                      )}
                                      <tr style={{ borderTop: '2px solid var(--border-main)' }}>
                                        <td colSpan={2} className="px-2 py-1 text-right font-bold" style={{ color: 'var(--text-primary)' }}>Total Deductions:</td>
                                        <td className="px-2 py-1 text-right font-bold tabular-nums" style={{ color: 'var(--color-danger)' }}>
                                          {money(r.pfEmployee + r.esiEmployee + r.professionalTax + r.tds + r.otherDeductionsTotal)}
                                        </td>
                                        <td></td>
                                      </tr>
                                    </tbody>
                                  </table>
                                </div>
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
                      <td colSpan={4}></td>
                      <td className="px-3 py-3 text-center font-bold" style={{ color: 'var(--text-primary)' }}>{data.totals.grossEarnings ? '' : ''}</td>
                      <td colSpan={2}></td>
                      <td className="px-3 py-3 text-right font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(data.totals.grossEarnings ?? 0)}</td>
                      <td className="px-3 py-3 text-right font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(data.totals.otAmount ?? 0)}</td>
                      <td className="px-3 py-3 text-right font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(data.totals.otherEarningsTotal ?? 0)}</td>
                      <td className="px-3 py-3 text-right font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(data.totals.pfEmployee ?? 0)}</td>
                      <td className="px-3 py-3 text-right font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(data.totals.esiEmployee ?? 0)}</td>
                      <td className="px-3 py-3 text-right font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(data.totals.professionalTax ?? 0)}</td>
                      <td className="px-3 py-3 text-right font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(data.totals.tds ?? 0)}</td>
                      <td className="px-3 py-3 text-right font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(data.totals.otherDeductionsTotal ?? 0)}</td>
                      <td className="px-3 py-3 text-right font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(data.totals.netSalary ?? 0)}</td>
                      <td></td>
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
