/**
 * Payroll Summary Report — company-level totals by component type,
 * headcount, gross/net, statutory breakdown for a selected period.
 */

'use client';

import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { Alert, Button, KPICard, KPIGrid, PageHeader, SearchableSelect, SectionCard, useToast } from '@/components/ui';
import { ReportChartCard, ReportStackedBarChart } from '@/components/ui/ReportCharts';
import { ReportRankedList } from '@/components/ui/ReportRanked';
import Icon from '@/components/layout/NavIcons';
import { downloadUrl } from '@/lib/downloadUrl';
import { empId, EMP_ID_LABEL } from '@/lib/employeeId';

interface ReportData {
  run: { id: number; year: number; month: number; status: string };
  headcount: { total: number; ok: number; hold: number; other?: number };
  totals: Record<string, number>;
  holdTotals?: { totalEarnings: number; employeeDeductions: number; netSalary: number };
  byDepartment: Array<{ department: string; count: number; gross: number; net: number; earnings?: number; deductions?: number }>;
  holdReasons: Array<{ employeeCode: string; oldEmployeeCode?: string | null; name: string; holdReason: string | null }>;
}

/**
 * KPI definitions (same on every payroll dashboard; amounts = OK lines only):
 *   Total Earnings      = grossEarnings + otherEarnings (OT is inside otherEarnings)
 *   Employee Deductions = PF ee + ESI ee + PT + TDS + otherDeductions
 *                         (LOM/LWF/health/LIC already inside otherDeductions)
 *   Net                 = Σ netSalary ≈ Earnings − Deductions
 *   Employer cost       = PF er + EPS er + ESI er
 */
const n = (v: number | undefined) => v ?? 0;
const earningsOf = (t: Record<string, number>) => n(t.grossEarnings) + n(t.otherEarnings);
const deductionsOf = (t: Record<string, number>) =>
  n(t.pfEmployee) + n(t.esiEmployee) + n(t.professionalTax) + n(t.tds) + n(t.otherDeductions);
const employerOf = (t: Record<string, number>) => n(t.pfEmployer) + n(t.epsEmployer) + n(t.esiEmployer);
const fmt = (v: number) => v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Ordered so the table reconciles: earnings − deductions = net. "of which"
// rows are already inside the line above them and are not added again.
const TOTAL_ROWS: Array<{ label: string; value: (t: Record<string, number>) => number; indent?: boolean; strong?: boolean }> = [
  { label: 'Gross Earnings', value: (t) => n(t.grossEarnings) },
  { label: 'Other Earnings', value: (t) => n(t.otherEarnings) },
  { label: 'of which Overtime', value: (t) => n(t.otAmount), indent: true },
  { label: 'Total Earnings', value: earningsOf, strong: true },
  { label: 'PF (employee)', value: (t) => n(t.pfEmployee) },
  { label: 'ESI (employee)', value: (t) => n(t.esiEmployee) },
  { label: 'Professional Tax', value: (t) => n(t.professionalTax) },
  { label: 'TDS', value: (t) => n(t.tds) },
  { label: 'Other Deductions', value: (t) => n(t.otherDeductions) },
  { label: 'of which LOM', value: (t) => n(t.lomAmount), indent: true },
  { label: 'of which LWF', value: (t) => n(t.lwfAmount), indent: true },
  { label: 'of which Health Insurance', value: (t) => n(t.healthInsurance), indent: true },
  { label: 'of which LIC', value: (t) => n(t.licAmount), indent: true },
  { label: 'Employee Deductions', value: deductionsOf, strong: true },
  { label: 'Net Salary', value: (t) => n(t.netSalary), strong: true },
  { label: 'PF (employer)', value: (t) => n(t.pfEmployer) },
  { label: 'EPS (employer)', value: (t) => n(t.epsEmployer) },
  { label: 'ESI (employer)', value: (t) => n(t.esiEmployer) },
  { label: 'Employer Contributions', value: employerOf, strong: true },
];

const MONTH_OPTIONS = Array.from({ length: 12 }, (_, i) => i + 1).map((m) => ({
  value: m,
  label: new Date(2000, m - 1, 1).toLocaleString('default', { month: 'long' }),
}));

export default function PayrollSummaryReportPage() {
  const [year, setYear] = useState(new Date().getFullYear());
  const [month, setMonth] = useState(new Date().getMonth() + 1);
  const [data, setData] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  // Discards a stale response rather than letting it clobber a later one —
  // React dev-mode's StrictMode double-invoke otherwise fires two real
  // requests on mount. Same fetchSeqRef pattern as Daily Attendance.
  const fetchSeqRef = useRef(0);
  const fetchData = useCallback(async () => {
    const seq = ++fetchSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/reports/payroll-summary?year=${year}&month=${month}`);
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error ?? 'Failed');
      if (seq !== fetchSeqRef.current) return;
      setData(json);
    } catch (err) {
      if (seq !== fetchSeqRef.current) return;
      const message = err instanceof Error ? err.message : 'Error';
      setError(message);
      toast.error(message);
    } finally {
      if (seq === fetchSeqRef.current) setLoading(false);
    }
  }, [year, month, toast]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const handleExport = () => { downloadUrl(`/api/reports/payroll-summary?year=${year}&month=${month}&format=csv`); };

  const deptCostChartData = useMemo(
    () => (data?.byDepartment ?? []).map((d) => ({
      department: d.department,
      Net: d.net,
      // Real employee deductions from the API; older responses fall back to earnings − net.
      Deductions: d.deductions ?? Math.max((d.earnings ?? d.gross) - d.net, 0),
    })),
    [data]
  );
  const costCompositionData = useMemo(() => {
    if (!data) return [];
    const t = data.totals;
    // Employee side (sums to Total Earnings), then employer cost on top.
    return [
      { name: 'Net Salary', count: n(t.netSalary) },
      { name: 'PF (employee)', count: n(t.pfEmployee) },
      { name: 'ESI (employee)', count: n(t.esiEmployee) },
      { name: 'Professional Tax', count: n(t.professionalTax) },
      { name: 'TDS', count: n(t.tds) },
      { name: 'Other Deductions', count: n(t.otherDeductions) },
      { name: 'Employer PF+EPS+ESI', count: employerOf(t) },
    ];
  }, [data]);

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Reports"
        title="Payroll Summary Report"
        description="Company-level totals by component type, headcount, gross/net, and statutory breakdown."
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
            <div className="w-24">
              <input type="number" step="any" value={year} onChange={(e) => setYear(Number(e.target.value))} className="form-control" aria-label="Year" />
            </div>
            <Button variant="primary" size="sm" onClick={handleExport} leftIcon={<Icon name="export" size={14} />}>
              Export CSV
            </Button>
          </>
        }
      />
      {loading ? <div className="text-sm" style={{ color: 'var(--text-muted)' }}>Loading…</div> : error ? (
        <Alert tone="danger">{error}</Alert>
      ) : data ? (
        <div className="space-y-4">
          <KPIGrid columns={3}>
            <KPICard
              label="Total Employees"
              value={data.headcount.total}
              tone="info"
              subtitle={`${data.headcount.ok} OK · ${data.headcount.hold} HOLD${n(data.headcount.other) > 0 ? ` · ${data.headcount.other} other` : ''}`}
            />
            <KPICard label="OK (paid)" value={data.headcount.ok} tone="success" subtitle="Amounts below are for these lines" />
            <KPICard
              label="HOLD"
              value={data.headcount.hold}
              tone="danger"
              subtitle={data.holdTotals && data.headcount.hold > 0 ? `₹${fmt(data.holdTotals.netSalary)} net withheld (not in totals)` : 'Not included in totals'}
            />
            <KPICard label="Total Earnings" value={`₹${fmt(earningsOf(data.totals))}`} tone="info" subtitle="Gross + other earnings (incl. OT)" />
            <KPICard label="Employee Deductions" value={`₹${fmt(deductionsOf(data.totals))}`} tone="danger" subtitle="PF + ESI + PT + TDS + other" />
            <KPICard label="Net Salary" value={`₹${fmt(n(data.totals.netSalary))}`} tone="success" subtitle={`Employer cost ₹${fmt(employerOf(data.totals))} on top`} />
          </KPIGrid>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <ReportChartCard title="Net vs Deductions by Department">
              <ReportStackedBarChart
                data={deptCostChartData}
                xKey="department"
                series={[
                  { key: 'Net', name: 'Net Salary', color: '#10b981' },
                  { key: 'Deductions', name: 'Deductions', color: '#f43f5e' },
                ]}
              />
            </ReportChartCard>
            <ReportChartCard title="Cost Composition">
              <ReportRankedList data={costCompositionData} labelKey="name" valueKey="count" />
            </ReportChartCard>
          </div>
          <SectionCard title="Totals (paid / OK lines)" flush>
            <table className="w-full text-sm">
              <tbody>
                {TOTAL_ROWS.map((row, i) => (
                  <tr key={row.label} style={{ borderTop: '1px solid var(--border-main)', backgroundColor: i % 2 === 1 ? 'var(--bg-subtle)' : undefined }}>
                    <td
                      className={`py-2 ${row.indent ? 'pl-10 pr-4 text-xs' : 'px-4'} ${row.strong ? 'font-semibold' : ''}`}
                      style={{ color: row.strong ? 'var(--text-primary)' : row.indent ? 'var(--text-muted)' : 'var(--text-secondary)' }}
                    >
                      {row.label}
                    </td>
                    <td
                      className={`px-4 py-2 text-right tabular-nums ${row.strong ? 'font-semibold' : row.indent ? 'text-xs' : 'font-medium'}`}
                      style={{ color: row.indent ? 'var(--text-muted)' : 'var(--text-primary)' }}
                    >
                      {fmt(row.value(data.totals))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </SectionCard>
          <SectionCard title="By Department" count={data.byDepartment.length} flush>
            <table className="w-full text-sm">
              <thead>
                <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
                  <th className="px-4 py-2.5 text-left text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>Department</th>
                  <th className="px-4 py-2.5 text-right text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>Count</th>
                  <th className="px-4 py-2.5 text-right text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>Earnings</th>
                  <th className="px-4 py-2.5 text-right text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>Net</th>
                </tr>
              </thead>
              <tbody>
                {data.byDepartment.map((d, i) => (
                  <tr key={d.department} style={{ borderTop: '1px solid var(--border-main)', backgroundColor: i % 2 === 1 ? 'var(--bg-subtle)' : undefined }}>
                    <td className="px-4 py-2" style={{ color: 'var(--text-primary)' }}>{d.department}</td>
                    <td className="px-4 py-2 text-right tabular-nums" style={{ color: 'var(--text-secondary)' }}>{d.count}</td>
                    <td className="px-4 py-2 text-right tabular-nums" style={{ color: 'var(--text-secondary)' }}>{fmt(d.earnings ?? d.gross)}</td>
                    <td className="px-4 py-2 text-right font-medium tabular-nums" style={{ color: 'var(--text-primary)' }}>{fmt(d.net)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </SectionCard>
          {data.holdReasons.length > 0 && (
            <SectionCard title="Hold Reasons" count={data.holdReasons.length} flush>
              <table className="w-full text-sm">
                <thead>
                  <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
                    <th className="px-4 py-2.5 text-left text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>{EMP_ID_LABEL}</th>
                    <th className="px-4 py-2.5 text-left text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>Name</th>
                    <th className="px-4 py-2.5 text-left text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {data.holdReasons.map((h, i) => (
                    <tr key={i} style={{ borderTop: '1px solid var(--border-main)', backgroundColor: i % 2 === 1 ? 'var(--bg-subtle)' : undefined }}>
                      <td className="px-4 py-2" style={{ color: 'var(--text-primary)' }}>{empId(h)}</td>
                      <td className="px-4 py-2" style={{ color: 'var(--text-primary)' }}>{h.name}</td>
                      <td className="px-4 py-2" style={{ color: 'var(--color-danger)' }}>{h.holdReason ?? 'N/A'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </SectionCard>
          )}
        </div>
      ) : null}
    </div>
  );
}
