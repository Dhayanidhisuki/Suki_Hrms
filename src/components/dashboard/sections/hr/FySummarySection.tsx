/**
 * HR Overview → FY Summary (was /dashboard/fy-summary)
 *
 * The cross-tab view the legacy SUKI ERP HRMS dashboard is built around:
 * every measure by department across the 12 months of an Indian financial
 * year (April → March), each grid paired with its chart.
 *
 * All seven measures come from one call to /api/dashboard/fy-crosstab, so the
 * measure tabs and the unit filter resolve client-side without a refetch.
 *
 * Global filters: Date picks the FY that contains the chosen month; Unit and
 * Department filter on the row's own unit/department. Shift and Employee need
 * employee-grain rows, so while either is set the data is fetched grouped by
 * employee and rolled back up to the chosen grouping client-side.
 */

'use client';

import { HideableChartCard } from '@/components/dashboard/hide/Hideable';
import { useCallback, useEffect, useState } from 'react';
import { Spinner } from '@/components/ui';
import { FilterScopeNote } from '@/components/dashboard/filters/DashboardFilterBar';
import { singleMonth, useOrgMatcher } from '@/components/dashboard/filters/useDashboardFilters';
import type { DashboardSectionProps } from '@/components/dashboard/filters/DashboardSectionsPage';
import { CrossTabTable } from '@/components/ui/CrossTabTable';
import { ReportAreaChart, ReportGroupedBarChart } from '@/components/ui/ReportCharts';
import { inr, inrShort } from '@/lib/payrollSummaryTypes';
import { usePersistedState } from '@/hooks/usePersistedState';

type GroupBy = 'department' | 'unit' | 'employee';

interface CrossTabRow {
  label: string;
  department: string;
  unit: string;
  employee: string;
  values: number[];
}

interface FyCrossTab {
  fy: number;
  fyLabel: string;
  groupBy: GroupBy;
  months: string[];
  departments: string[];
  units: string[];
  // paidEmployees (OK lines only) is additive — absent on older responses.
  measures: Record<MeasureKey, CrossTabRow[]> & { paidEmployees?: CrossTabRow[] };
}

type MeasureKey =
  | 'salary'
  | 'employees'
  | 'overtime'
  | 'leave'
  | 'pf'
  | 'esi'
  | 'salaryPerEmployee';

const nf = (n: number) => (n === 0 ? '0' : n.toLocaleString('en-IN'));

const MEASURES: Array<{
  key: MeasureKey;
  title: string;
  subtitle: string;
  money: boolean;
}> = [
  // Total Salary = Total Earnings (gross + other earnings incl. OT), paid (OK) lines only.
  { key: 'salary', title: 'Total Salary by Department', subtitle: 'Total earnings (gross + other incl. OT) per month · paid lines', money: true },
  { key: 'employees', title: 'No. of Employees by Department', subtitle: 'Employees in each month’s payroll run (incl. on hold)', money: false },
  { key: 'overtime', title: 'Overtime Amount by Department', subtitle: 'OT paid per month · paid lines', money: true },
  { key: 'leave', title: 'No. of Leave by Department', subtitle: 'Approved leave applications per month', money: false },
  { key: 'pf', title: 'Employee PF by Department', subtitle: 'Employee share only', money: true },
  { key: 'esi', title: 'Employee ESI by Department', subtitle: 'Employee share only', money: true },
  { key: 'salaryPerEmployee', title: 'Salary vs Employee by Department', subtitle: 'Average earnings per paid employee per month', money: true },
];

const ALL = 'All';

const LABEL_HEADER: Record<GroupBy, string> = {
  department: 'Department',
  unit: 'Unit',
  employee: 'Employee',
};

/** Employee-grain rows label the employee as "CODE · Name". */
const codeOf = (r: CrossTabRow) => r.employee.split(' · ')[0];

export function FySummarySection({ filters }: DashboardSectionProps) {
  // The FY (April → March) that contains the globally selected month.
  const fy = singleMonth(filters) >= 4 ? filters.year : filters.year - 1;
  const org = useOrgMatcher(filters);
  // The cross-tab rows carry unit / department names; the filters hold ids.
  const nameOf = (id: string, pick: 'unit' | 'department') => {
    if (!id) return ALL;
    for (const e of org.dir.byId.values()) {
      if (String(pick === 'unit' ? e.unitId : e.departmentId) === id) return pick === 'unit' ? e.unit : e.department;
    }
    return ALL;
  };
  const unit = nameOf(filters.unit, 'unit');
  const department = nameOf(filters.department, 'department');
  // Shift / Employee can only be matched on employee-grain rows.
  const needsEmployeeGrain = filters.shift !== '' || filters.employee !== '';

  const [groupBy, setGroupBy] = useState<GroupBy>('department');
  const fetchGroup: GroupBy = needsEmployeeGrain ? 'employee' : groupBy;
  const [includeLeavers, setIncludeLeavers] = useState(false);
  const [fromMonth, setFromMonth] = usePersistedState('fromMonth', 0);
  const [toMonth, setToMonth] = usePersistedState('toMonth', 11);
  const [data, setData] = useState<FyCrossTab | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ fy: String(fy), groupBy: fetchGroup });
      if (includeLeavers) params.set('exit', 'include');
      const res = await fetch(`/api/dashboard/fy-crosstab?${params}`);
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error ?? `Request failed (${res.status})`);
      }
      setData(await res.json());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load the financial year summary');
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [fy, fetchGroup, includeLeavers]);

  useEffect(() => {
    // The fetch flips `loading` on entry, which is the point: that state is
    // what drives the spinner.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fetchData();
  }, [fetchData]);

  const lo = Math.min(fromMonth, toMonth);
  const hi = Math.max(fromMonth, toMonth);
  const months = data?.months.slice(lo, hi + 1) ?? [];

  /** Collapse the unit dimension and clip to the chosen month window. */
  const shape = useCallback(
    (rows: CrossTabRow[] | undefined) => {
      if (!rows) return [];
      const byLabel = new Map<string, number[]>();
      for (const r of rows) {
        if (unit !== ALL && r.unit !== unit) continue;
        if (department !== ALL && r.department !== department) continue;
        if (needsEmployeeGrain && !org.matchCode(codeOf(r))) continue;
        // Employee-grain rows fetched only for the Shift / Employee filters
        // roll back up to the grouping the user picked.
        const label = needsEmployeeGrain && groupBy !== 'employee'
          ? (groupBy === 'unit' ? r.unit : r.department)
          : r.label;
        const existing = byLabel.get(label) ?? Array(12).fill(0);
        r.values.forEach((v, i) => { existing[i] += v; });
        byLabel.set(label, existing);
      }
      return Array.from(byLabel.entries())
        .map(([label, values]) => ({ label, values: values.slice(lo, hi + 1) }))
        // A row that is zero across the whole window is noise on a chart with
        // one series per row, so it is dropped rather than drawn flat.
        .filter((r) => r.values.some((v) => v !== 0))
        .sort((a, b) => a.label.localeCompare(b.label));
    },
    [unit, department, lo, hi, needsEmployeeGrain, org, groupBy]
  );

  /**
   * salaryPerEmployee is a ratio: merging rows (a department across units, or
   * the company total) must be Σ salary ÷ Σ paid employees, never a sum of
   * per-row averages. So it is re-derived here from the two base measures.
   */
  const shapeRatio = useCallback(
    (d: FyCrossTab) => {
      const sal = new Map(shape(d.measures.salary).map((r) => [r.label, r.values]));
      const heads = shape(d.measures.paidEmployees ?? d.measures.employees);
      return heads
        .map((h) => {
          const sv = sal.get(h.label) ?? [];
          return { label: h.label, values: h.values.map((n, i) => (n > 0 ? Math.round((sv[i] ?? 0) / n) : 0)) };
        })
        .filter((r) => r.values.some((v) => v !== 0));
    },
    [shape]
  );

  /**
   * Company-wide (or current-filter-wide) monthly total — sums every row
   * `shape()` returns, element-wise, into one series. Reuses `shape()` so it
   * automatically respects whatever unit/department filter and month window
   * is active, same as the table and per-row chart below it.
   */
  const aggregateTrend = useCallback(
    (rows: CrossTabRow[] | undefined) => {
      const shaped = shape(rows);
      const totals = Array(hi - lo + 1).fill(0);
      shaped.forEach((r) => r.values.forEach((v, i) => { totals[i] += v; }));
      return totals;
    },
    [shape, lo, hi]
  );

  const localControls = (
    <div className="flex flex-wrap items-center gap-2">
      <div className="inline-flex rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] p-0.5">
        {(['department', 'unit', 'employee'] as const).map((g) => (
          <button
            key={g}
            type="button"
            onClick={() => setGroupBy(g)}
            className={`cursor-pointer rounded-md px-3 py-1.5 text-[11px] font-semibold capitalize transition-colors ${
              groupBy === g
                ? 'bg-[var(--primary)] text-white'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            {g}
          </button>
        ))}
      </div>

      <select
        value={fromMonth}
        onChange={(e) => setFromMonth(Number(e.target.value))}
        aria-label="From month"
        className="h-9 cursor-pointer rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 text-[12px] font-semibold text-[var(--text-secondary)] outline-none focus:border-[var(--primary)]"
      >
        {(data?.months ?? []).map((m, i) => <option key={m} value={i}>{`From ${m}`}</option>)}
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

      <select
        value={toMonth}
        onChange={(e) => setToMonth(Number(e.target.value))}
        aria-label="To month"
        className="h-9 cursor-pointer rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-3 text-[12px] font-semibold text-[var(--text-secondary)] outline-none focus:border-[var(--primary)]"
      >
        {(data?.months ?? []).map((m, i) => <option key={m} value={i}>{`To ${m}`}</option>)}
      </select>
    </div>
  );

  return (
    <div className="space-y-6">
      <FilterScopeNote filters={filters} applies={['date', 'unit', 'department', 'shift', 'employee']} monthly />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
          {data
            ? `${data.fyLabel} · by ${groupBy}${department === ALL ? '' : ` · ${department}`}${unit === ALL ? '' : ` · ${unit}`} · ${includeLeavers ? 'active and past employees' : 'active employees'}`
            : 'Month-wise cross-tab by department'}
        </p>
        {localControls}
      </div>

      {loading ? (
        <div className="flex min-h-[40vh] items-center justify-center"><Spinner /></div>
      ) : error || !data ? (
        <div className="card p-6">
          <p className="text-sm text-[var(--text-muted)]">{error ?? 'No data returned.'}</p>
        </div>
      ) : (
        MEASURES.map((m) => {
          const rows = m.key === 'salaryPerEmployee' ? shapeRatio(data) : shape(data.measures[m.key]);
          const fmt = m.money ? inr : nf;

          // Company-wide monthly trend — a plain sum for every measure except
          // salaryPerEmployee, which is a derived ratio: summing per-department
          // ratios would give a multiple of the true figure, not a company-wide
          // one, so it is recomputed here as total salary ÷ total headcount.
          const trendTotals =
            m.key === 'salaryPerEmployee'
              ? (() => {
                  const salaryTotals = aggregateTrend(data.measures.salary);
                  const employeeTotals = aggregateTrend(data.measures.paidEmployees ?? data.measures.employees);
                  return salaryTotals.map((s, i) => (employeeTotals[i] > 0 ? Math.round(s / employeeTotals[i]) : 0));
                })()
              : aggregateTrend(data.measures[m.key]);
          const trendData = months.map((mo, i) => ({ label: mo, value: trendTotals[i] ?? 0 }));
          const scopeLabel = [department !== ALL ? department : null, unit !== ALL ? unit : null]
            .filter(Boolean)
            .join(' · ') || 'Company-wide';

          // A2: the legacy report has a "Top 3 Dept by OT Allowance" visual.
          // Rather than a separate chart, every measure names its leading rows
          // over the selected window — the same answer, on the card that
          // already shows the data.
          // Headcount and the per-employee ratio are not additive across
          // months: headcount ranks by average per month (months with payroll),
          // the ratio by Σ salary ÷ Σ paid employees over the window.
          const salaryByLabel = m.key === 'salaryPerEmployee'
            ? new Map(shape(data.measures.salary).map((r) => [r.label, r.values.reduce((a, v) => a + v, 0)]))
            : null;
          const paidByLabel = m.key === 'salaryPerEmployee'
            ? new Map(shape(data.measures.paidEmployees ?? data.measures.employees).map((r) => [r.label, r.values.reduce((a, v) => a + v, 0)]))
            : null;
          const ranked = [...rows]
            .map((r) => {
              const sum = r.values.reduce((acc, v) => acc + v, 0);
              if (m.key === 'employees') {
                const active = r.values.filter((v) => v > 0).length;
                return { label: r.label, total: active > 0 ? Math.round(sum / active) : 0 };
              }
              if (salaryByLabel && paidByLabel) {
                const n = paidByLabel.get(r.label) ?? 0;
                return { label: r.label, total: n > 0 ? Math.round((salaryByLabel.get(r.label) ?? 0) / n) : 0 };
              }
              return { label: r.label, total: sum };
            })
            .filter((r) => r.total > 0)
            .sort((a, b) => b.total - a.total);
          const topThree = ranked.slice(0, 3);
          const topSuffix = m.key === 'employees' ? ' avg / month' : m.key === 'salaryPerEmployee' ? ' per employee / month' : '';
          return (
            <section key={m.key} className="space-y-4">
              <HideableChartCard
                title={`${m.title} — monthly trend`}
                subtitle={scopeLabel}
                className="mb-0"
                height={220}
              >
                <ReportAreaChart
                  data={trendData}
                  seriesName={m.title}
                  valueFormatter={m.money ? inr : undefined}
                  axisFormatter={m.money ? inrShort : undefined}
                />
              </HideableChartCard>

              <div className="card p-5">
                <div className="mb-4">
                  <h2 className="text-sm font-semibold text-[var(--text-primary)]">{m.title}</h2>
                  <p className="mt-0.5 text-xs text-[var(--text-muted)]">{m.subtitle}</p>
                  {topThree.length > 0 && (
                    <p className="mt-1 text-xs text-[var(--text-secondary)]">
                      Top {topThree.length}{topSuffix ? ` (${topSuffix.trim()})` : ''}:{' '}
                      {topThree.map((r, i) => (
                        <span key={r.label}>
                          {i > 0 && ' · '}
                          <span className="font-semibold">{r.label}</span> {fmt(r.total)}
                        </span>
                      ))}
                    </p>
                  )}
                </div>
                <CrossTabTable
                  columns={months}
                  rows={rows}
                  formatValue={fmt}
                  labelHeader={LABEL_HEADER[groupBy]}
                />
              </div>

              <HideableChartCard
                title={`${m.title} — by ${groupBy}`}
                subtitle={`One series per ${groupBy}`}
                className="mb-0"
                height={320}
              >
                <ReportGroupedBarChart
                  columns={months}
                  series={rows.map((r) => ({ name: r.label, values: r.values }))}
                  valueFormatter={m.money ? inr : undefined}
                  axisFormatter={m.money ? inrShort : undefined}
                />
              </HideableChartCard>
            </section>
          );
        })
      )}
    </div>
  );
}
