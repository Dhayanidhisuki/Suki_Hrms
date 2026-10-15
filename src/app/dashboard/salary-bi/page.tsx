/**
 * Dashboard — Salary
 *
 * Our build of the legacy "HRMS (Salary Details)" Power BI report. Everything
 * comes from one call to /api/dashboard/salary-bi, so the slicers resolve
 * without a refetch and no two visuals can disagree about the same period.
 *
 * Two deliberate departures from the legacy report, both noted on the page:
 *  - salary bands count distinct employees, not payslip rows
 *  - the canteen card is labelled by the component's own type
 */

'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Banknote, Clock, PlayCircle, TrendingUp, UtensilsCrossed, Wallet } from 'lucide-react';
import { PageHeader, Spinner } from '@/components/ui';
import {
  ReportAreaChart,
  ReportBarChart,
  ReportChartCard,
  ReportDonutChart,
} from '@/components/ui/ReportCharts';
import { ModuleKpiRow } from '@/components/ui/ModuleKpiRow';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { orgFilterDefs } from '@/components/payroll/orgFilterDefs';
import { MONTH_NAMES, inr, inrShort } from '@/lib/payrollSummaryTypes';

interface DeptRow {
  department: string;
  gross: number;
  earnings?: number;
  deductions?: number;
  employer?: number;
  holdEmployees?: number;
  ot: number;
  performance: number;
  net: number;
  employees: number;
}

interface EmpRow {
  employeeCode: string;
  name: string;
  department: string;
  gross: number;
  earnings?: number;
  monthlyEarnings?: number;
  pf: number;
  esi: number;
  professionalTax: number;
  tds?: number;
  otherDeductions?: number;
  totalDeductions: number;
  net: number;
  onHold?: boolean;
  band?: string | null;
  runStatus: string | null;
}

interface ActivityItem {
  label: string;
  timestamp: string;
  status: string | null;
}

const RUN_STATUS_TONE: Record<string, { bg: string; fg: string }> = {
  DRAFT: { bg: '#f3f4f6', fg: '#4b5563' },
  CALCULATED: { bg: '#e0e7ff', fg: '#3730a3' },
  VALIDATED: { bg: '#dbeafe', fg: '#1e40af' },
  SUBMITTED: { bg: '#fef9c3', fg: '#854d0e' },
  APPROVED: { bg: '#dcfce7', fg: '#166534' },
  LOCKED: { bg: '#ede9fe', fg: '#5b21b6' },
  POSTED: { bg: '#dcfce7', fg: '#166534' },
};

function timeAgo(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(iso).toLocaleDateString('en-IN');
}

interface SalaryBi {
  period: { year: number; month: number | null; includeLeavers: boolean };
  units: string[];
  departments: string[];
  cards: {
    totalGross: number;
    totalEarnings?: number;
    totalDeductions?: number;
    employerContributions?: number;
    employees?: number;
    holdEmployees?: number;
    totalNet: number;
    overtime: number;
    performance: number;
    highestPaidDepartment: { department: string; amount: number } | null;
    lowestPaidDepartment: { department: string; amount: number } | null;
    canteen: { name: string; type: string; amount: number } | null;
  };
  byDepartment: DeptRow[];
  bands: Array<{ label: string; employees: number }>;
  bandLabels?: string[];
  topEmployees: EmpRow[];
  breakdown: EmpRow[];
  byYear: Array<{ year: string; gross: number; earnings?: number }>;
  components: Array<{ name: string; type: string; amount: number }>;
  monthlyTrend: Array<{ label: string; year: number; month: number; gross: number; earnings?: number }>;
  composition: {
    net: number;
    pf: number;
    esi: number;
    professionalTax: number;
    tds: number;
    other: number;
    otherOfWhich?: { lom: number; lwf: number; healthInsurance: number; lic: number };
    employer?: { pf: number; eps: number; esi: number };
  } | null;
  recentActivity: ActivityItem[];
}

const OT_COLORS = ['#6d4aff', '#38bdf8', '#a3e635', '#f59e0b', '#f43f5e'];
const SELECT_CLASS =
  'h-9 cursor-pointer rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 text-[12px] font-semibold text-[var(--text-secondary)] outline-none focus:border-[var(--primary)]';

export default function SalaryBiPage() {
  const now = useMemo(() => new Date(), []);
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState<number | ''>('');
  const [includeLeavers, setIncludeLeavers] = useState(false);
  const [department, setDepartment] = useState('All');
  const [data, setData] = useState<SalaryBi | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ year: String(year) });
      if (month) params.set('month', String(month));
      if (includeLeavers) params.set('exit', 'include');
      const res = await fetch(`/api/dashboard/salary-bi?${params}`);
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error ?? `Request failed (${res.status})`);
      }
      setData(await res.json());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load the salary dashboard');
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [year, month, includeLeavers]);

  useEffect(() => {
    // The fetch flips `loading` on entry, which is the point: that state is
    // what drives the spinner.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fetchData();
  }, [fetchData]);

  // KPI definitions (same on every payroll dashboard; amounts = OK/paid lines):
  //   Total Earnings      = gross + other earnings (OT is inside other earnings)
  //   Employee Deductions = PF ee + ESI ee + PT + TDS + other deductions
  //                         (LOM/LWF/health/LIC already inside other deductions)
  //   Net                 = Σ net salary ≈ Earnings − Deductions
  //   Employer cost       = PF er + EPS er + ESI er
  // Department is a client-side scope filter, so switching it costs no request
  // — and the KPI cards, donut and bands are recomputed from the filtered rows
  // so every visual follows it.
  const scoped = useMemo(() => {
    if (!data) return null;
    const norm = <T extends DeptRow>(d: T) => ({ ...d, earnings: d.earnings ?? d.gross });
    if (department === 'All') {
      return { ...data, byDepartment: data.byDepartment.map(norm), departmentScoped: false };
    }
    const depts = data.byDepartment.filter((d) => d.department === department).map(norm);
    const emps = data.breakdown.filter((e) => e.department === department);
    const sum = (f: (d: (typeof depts)[number]) => number | undefined) => depts.reduce((s, d) => s + (f(d) ?? 0), 0);
    const top = depts[0] ?? null;
    const labels = data.bandLabels ?? data.bands.map((b) => b.label);
    const bandCounts = new Map<string, number>();
    for (const e of emps) if (e.band) bandCounts.set(e.band, (bandCounts.get(e.band) ?? 0) + 1);
    const esum = (f: (e: EmpRow) => number | undefined) => emps.reduce((s, e) => s + (f(e) ?? 0), 0);
    return {
      ...data,
      departmentScoped: true,
      cards: {
        ...data.cards,
        totalGross: sum((d) => d.gross),
        totalEarnings: sum((d) => d.earnings),
        totalDeductions: sum((d) => d.deductions),
        employerContributions: sum((d) => d.employer),
        totalNet: sum((d) => d.net),
        overtime: sum((d) => d.ot),
        performance: sum((d) => d.performance),
        employees: emps.length,
        holdEmployees: emps.filter((e) => e.onHold).length,
        highestPaidDepartment: top && top.earnings > 0 ? { department: top.department, amount: top.earnings } : null,
        lowestPaidDepartment: top && top.earnings > 0 ? { department: top.department, amount: top.earnings } : null,
      },
      byDepartment: depts,
      bands: data.bandLabels || emps.some((e) => e.band !== undefined)
        ? labels.map((label) => ({ label, employees: bandCounts.get(label) ?? 0 })).filter((b) => b.employees > 0)
        : data.bands,
      composition: data.composition && emps.every((e) => e.tds !== undefined)
        ? {
            net: esum((e) => e.net),
            pf: esum((e) => e.pf),
            esi: esum((e) => e.esi),
            professionalTax: esum((e) => e.professionalTax),
            tds: esum((e) => e.tds),
            other: esum((e) => e.otherDeductions),
          }
        : data.composition,
      topEmployees: emps.slice(0, 10),
      breakdown: emps,
    };
  }, [data, department]);

  const periodLabel = month ? `${MONTH_NAMES[Number(month) - 1]} ${year}` : `${year}`;

  const filters = (
    <div className="flex flex-wrap items-center gap-2">
      <select value={year} onChange={(e) => setYear(Number(e.target.value))} aria-label="Year" className={SELECT_CLASS}>
        {[0, 1, 2, 3].map((back) => {
          const y = now.getFullYear() - back;
          return <option key={y} value={y}>{y}</option>;
        })}
      </select>

      <select
        value={month}
        onChange={(e) => setMonth(e.target.value === '' ? '' : Number(e.target.value))}
        aria-label="Month"
        className={SELECT_CLASS}
      >
        <option value="">Whole year</option>
        {MONTH_NAMES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
      </select>

      <select
        value={department}
        onChange={(e) => setDepartment(e.target.value)}
        aria-label="Department"
        className={SELECT_CLASS}
      >
        <option value="All">All Departments</option>
        {(data?.departments ?? []).map((d) => <option key={d} value={d}>{d}</option>)}
      </select>

      <button
        type="button"
        onClick={() => setIncludeLeavers((v) => !v)}
        aria-pressed={includeLeavers}
        className={`h-9 cursor-pointer rounded-lg border px-3 text-[12px] font-semibold transition-colors ${
          includeLeavers
            ? 'border-[var(--primary)] bg-[var(--primary)] text-white'
            : 'border-[var(--border-main)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
        }`}
      >
        Include leavers
      </button>

      <Link
        href="/payroll/processing/salary"
        className="flex h-9 items-center gap-1.5 rounded-lg px-3 text-[12px] font-semibold text-white transition hover:opacity-90"
        style={{ backgroundColor: 'var(--primary)' }}
      >
        <PlayCircle size={14} />
        Run Payroll
      </Link>
    </div>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Salary Dashboard"
        description={`${periodLabel} · ${includeLeavers ? 'active and past employees' : 'active employees'}`}
        eyebrow="Dashboard"
        actions={filters}
      />

      {loading ? (
        <div className="flex min-h-[40vh] items-center justify-center"><Spinner /></div>
      ) : error || !scoped ? (
        <div className="card p-6">
          <p className="text-sm text-[var(--text-muted)]">{error ?? 'No payroll data for this period.'}</p>
        </div>
      ) : (
        <>
          <ModuleKpiRow
            className="mb-0"
            columns={5}
            items={[
              {
                id: 'gross',
                label: 'Total Earnings',
                value: inrShort(scoped.cards.totalEarnings ?? scoped.cards.totalGross),
                icon: Wallet,
                subtext: `${inrShort(scoped.cards.totalNet)} net paid · ${inrShort(scoped.cards.totalDeductions ?? 0)} deducted`
                  + (scoped.cards.holdEmployees ? ` · ${scoped.cards.holdEmployees} on hold excluded` : ''),
              },
              {
                id: 'highest',
                label: 'Highest Paid Department',
                value: scoped.cards.highestPaidDepartment
                  ? inrShort(scoped.cards.highestPaidDepartment.amount)
                  : '—',
                icon: TrendingUp,
                subtext: scoped.departmentScoped
                  ? `${department} (filtered)`
                  : scoped.cards.highestPaidDepartment?.department ?? 'No payroll',
              },
              {
                id: 'lowest',
                label: 'Lowest Paid Department',
                value: scoped.cards.lowestPaidDepartment
                  ? inrShort(scoped.cards.lowestPaidDepartment.amount)
                  : '—',
                icon: Banknote,
                subtext: scoped.departmentScoped
                  ? `${department} (filtered)`
                  : scoped.cards.lowestPaidDepartment?.department ?? 'No payroll',
              },
              {
                id: 'ot',
                label: 'Overtime',
                value: inrShort(scoped.cards.overtime),
                icon: Clock,
                subtext: `${inrShort(scoped.cards.performance)} performance incentive`,
              },
              {
                id: 'canteen',
                label: scoped.cards.canteen?.name ?? 'Canteen',
                value: scoped.cards.canteen ? inrShort(scoped.cards.canteen.amount) : '—',
                icon: UtensilsCrossed,
                // Labelled from the component's own type rather than assumed:
                // the master holds both a canteen earning and a canteen
                // deduction, and only one of them is in use.
                subtext: scoped.cards.canteen
                  ? `Salary component · ${scoped.cards.canteen.type}${scoped.departmentScoped ? ' · all departments' : ''}`
                  : 'No canteen component posted',
              },
            ]}
          />

          <div className="grid gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
            <ReportChartCard
              title="Payroll Trend (Last 6 Months)"
              subtitle={`Total earnings · all departments · ${includeLeavers ? 'incl. leavers' : 'active employees'}`}
              className="mb-0"
              height={260}
            >
              <ReportAreaChart
                data={scoped.monthlyTrend.map((m) => ({ ...m, earnings: m.earnings ?? m.gross }))}
                xKey="label"
                yKey="earnings"
                seriesName="Earnings"
                valueFormatter={inr}
                axisFormatter={inrShort}
              />
            </ReportChartCard>

            <ReportChartCard
              title="Salary Breakdown"
              subtitle={`${periodLabel} · net vs employee deductions`}
              className="mb-0"
              height={260}
            >
              {scoped.composition ? (
                <ReportDonutChart
                  data={[
                    { name: 'Net Salary', value: Math.round(scoped.composition.net), color: '#10b981' },
                    { name: 'PF', value: Math.round(scoped.composition.pf), color: '#6d4aff' },
                    { name: 'ESI', value: Math.round(scoped.composition.esi), color: '#38bdf8' },
                    { name: 'Prof. Tax', value: Math.round(scoped.composition.professionalTax), color: '#f59e0b' },
                    { name: 'TDS', value: Math.round(scoped.composition.tds), color: '#f43f5e' },
                    // Includes LOM/LWF/health/LIC — not added again.
                    { name: 'Other Deductions', value: Math.round(scoped.composition.other), color: '#94a3b8' },
                  ]}
                  centerLabel={inrShort(scoped.cards.totalEarnings ?? scoped.cards.totalGross)}
                  centerSubtext="earnings"
                  showBadges={false}
                />
              ) : null}
            </ReportChartCard>
          </div>

          <div className="grid gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
            <ReportChartCard
              title="Earnings by Department"
              subtitle={`${periodLabel} · gross + other earnings`}
              className="mb-0"
              height={300}
            >
              <ReportBarChart
                data={scoped.byDepartment}
                xKey="department"
                yKey="earnings"
                horizontal
                categoryWidth={150}
                seriesName="Earnings"
                valueFormatter={inr}
                axisFormatter={inrShort}
              />
            </ReportChartCard>

            <ReportChartCard
              title="Top Departments by Overtime"
              subtitle="Share of OT paid"
              className="mb-0"
              height={300}
            >
              <ReportDonutChart
                data={[...scoped.byDepartment]
                  .filter((d) => d.ot > 0)
                  .sort((a, b) => b.ot - a.ot)
                  .slice(0, 5)
                  .map((d, i) => ({ name: d.department, value: Math.round(d.ot), color: OT_COLORS[i] }))}
                centerLabel={inrShort(scoped.cards.overtime)}
                centerSubtext="overtime"
                showBadges={false}
              />
            </ReportChartCard>
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <ReportChartCard
              title="Employees by Salary Band"
              // Stated on the card because it is the one figure that will not
              // tie back to the legacy report, which counts payslip rows.
              subtitle={month ? 'Distinct employees, not payslips · monthly earnings' : 'Distinct employees · average monthly earnings'}
              className="mb-0"
            >
              <ReportBarChart
                data={scoped.bands}
                xKey="label"
                yKey="employees"
                horizontal
                categoryWidth={150}
                seriesName="Employees"
              />
            </ReportChartCard>

            <ReportChartCard title="Earnings by Year" subtitle="All payroll runs · all departments" className="mb-0">
              <ReportBarChart
                data={scoped.byYear.map((y) => ({ ...y, earnings: y.earnings ?? y.gross }))}
                xKey="year"
                yKey="earnings"
                seriesName="Earnings"
                valueFormatter={inr}
                axisFormatter={inrShort}
                yAxisWidth={62}
              />
            </ReportChartCard>
          </div>

          <div className="card p-5">
            <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">Top 10 Employees by Earnings</h2>
              <span className="text-xs text-[var(--text-muted)]">{periodLabel}</span>
            </div>
            <SalaryTable rows={scoped.topEmployees} compact />
          </div>

          <div className="grid gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
            <div className="card p-5">
              <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">Salary Breakdown</h2>
                <span className="text-xs text-[var(--text-muted)]">
                  {scoped.breakdown.length} employee{scoped.breakdown.length === 1 ? '' : 's'}
                </span>
              </div>
              <SalaryTable rows={scoped.breakdown} showStatus={!!month} filterable />
            </div>

            <div className="card p-5">
              <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">Recent Activity</h2>
              </div>
              {scoped.recentActivity.length === 0 ? (
                <p className="py-6 text-center text-sm text-[var(--text-muted)]">No recent activity.</p>
              ) : (
                <ul className="space-y-3">
                  {scoped.recentActivity.map((a, i) => {
                    const tone = a.status ? RUN_STATUS_TONE[a.status] : null;
                    return (
                      <li key={i} className="flex items-start justify-between gap-3 border-b border-[var(--border-main)] pb-3 last:border-0 last:pb-0">
                        <span className="text-xs text-[var(--text-secondary)]">{a.label}</span>
                        <div className="flex shrink-0 flex-col items-end gap-1">
                          {tone && (
                            <span className="rounded-full px-2 py-0.5 text-[10px] font-medium" style={{ backgroundColor: tone.bg, color: tone.fg }}>
                              {a.status}
                            </span>
                          )}
                          <span className="text-[11px] text-[var(--text-muted)]">{timeAgo(a.timestamp)}</span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

const BAND_DEF: FilterDef<EmpRow> = { key: 'band', label: 'Salary Bands', width: 'w-52', get: (e) => e.band };
const HOLD_DEF: FilterDef<EmpRow> = {
  key: 'hold',
  label: 'Hold',
  width: 'w-40',
  options: [
    { value: 'hold', label: 'On hold', test: (e) => !!e.onHold },
    { value: 'clear', label: 'Not on hold', test: (e) => !e.onHold },
  ],
};

/**
 * The legacy report's "Breakage": gross through to net, per employee. With
 * `filterable`, the table gets its own Designation / Employee Type / Band / Hold
 * dropdowns; they narrow only this table — the KPI cards and charts above keep
 * following the page slicers.
 */
function SalaryTable({ rows, compact = false, showStatus = false, filterable = false }: { rows: EmpRow[]; compact?: boolean; showStatus?: boolean; filterable?: boolean }) {
  const dir = useEmployeeDirectory();
  const hasBand = useMemo(() => rows.some((e) => e.band), [rows]);
  const hasHold = useMemo(() => rows.some((e) => e.onHold), [rows]);
  const filterDefs = useMemo(
    () => [
      ...orgFilterDefs<EmpRow>(dir, (e) => dir.byCode.get(e.employeeCode), ['designation', 'employeeType']),
      ...(hasBand ? [BAND_DEF] : []),
      ...(hasHold ? [HOLD_DEF] : []),
    ],
    [dir, hasBand, hasHold],
  );
  const f = useTableFilters(rows, filterDefs, { enabled: filterable });
  const shownRows = f.filtered;
  const cols = compact
    ? ['Emp Code', 'Employee', 'Department', 'Earnings']
    : ['Emp Code', 'Employee', 'Department', 'Earnings', 'PF', 'ESI', 'Prof. Tax', 'Total Ded.', 'Net'];
  if (!compact && showStatus) cols.push('Status');

  return (
    <div className="overflow-x-auto">
      {filterable && filterDefs.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          {f.controls}
          {f.activeCount > 0 && <span className="text-xs text-[var(--text-muted)]">{shownRows.length} of {rows.length}</span>}
        </div>
      )}
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-[var(--border-main)] bg-[var(--bg-subtle)]">
            {cols.map((c, i) => (
              <th
                key={c}
                className={`px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)] ${i >= 3 && c !== 'Status' ? 'text-right' : i === cols.length - 1 && c === 'Status' ? 'text-center' : 'text-left'}`}
              >
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--border-main)]">
          {shownRows.map((e) => {
            const tone = e.runStatus ? RUN_STATUS_TONE[e.runStatus] : null;
            return (
              <tr key={e.employeeCode + e.name} className="transition-colors hover:bg-[var(--bg-hover)]">
                <td className="px-3 py-2.5 font-mono text-xs text-[var(--text-secondary)]">{e.employeeCode}</td>
                <td className="px-3 py-2.5 text-xs text-[var(--text-primary)]">{e.name}</td>
                <td className="px-3 py-2.5 text-xs text-[var(--text-secondary)]">{e.department}</td>
                <td className="px-3 py-2.5 text-right text-xs font-semibold tabular-nums text-[var(--text-primary)]">{inr(e.earnings ?? e.gross)}</td>
                {!compact && (
                  <>
                    <td className="px-3 py-2.5 text-right text-xs tabular-nums text-[var(--text-secondary)]">{inr(e.pf)}</td>
                    <td className="px-3 py-2.5 text-right text-xs tabular-nums text-[var(--text-secondary)]">{inr(e.esi)}</td>
                    <td className="px-3 py-2.5 text-right text-xs tabular-nums text-[var(--text-secondary)]">{inr(e.professionalTax)}</td>
                    <td className="px-3 py-2.5 text-right text-xs tabular-nums text-[var(--text-secondary)]">{inr(e.totalDeductions)}</td>
                    <td className="px-3 py-2.5 text-right text-xs font-semibold tabular-nums text-[var(--text-primary)]">{inr(e.net)}</td>
                    {showStatus && (
                      <td className="px-3 py-2.5 text-center">
                        {tone ? (
                          <span className="rounded-full px-2 py-0.5 text-[10px] font-medium" style={{ backgroundColor: tone.bg, color: tone.fg }}>
                            {e.runStatus}
                          </span>
                        ) : (
                          <span className="text-xs text-[var(--text-muted)]">—</span>
                        )}
                      </td>
                    )}
                  </>
                )}
              </tr>
            );
          })}
          {shownRows.length === 0 && (
            <tr>
              <td colSpan={cols.length} className="py-10 text-center text-sm text-[var(--text-muted)]">
                No payroll lines for this selection.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
