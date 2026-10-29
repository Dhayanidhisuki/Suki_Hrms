'use client';

/**
 * Payroll Overview — one page. Every payroll run whose month falls in the
 * global range, for the employees matching the org filters: what it cost,
 * what went to statutory heads, and what is still on hold. The full former
 * pages (Processing, Salary Cost, Salary BI, Statutory, Pending) open from
 * "Full details".
 *
 * Data: /api/payroll/runs (filtered counts) and one
 * /api/reports/payroll-summary per run month in the range (filtered lines).
 */

import { useEffect, useMemo, useState } from 'react';
import { Banknote, Building2, Landmark, PauseCircle, PieChart, PlayCircle, TrendingUp, Wallet } from 'lucide-react';
import { Alert, Spinner } from '@/components/ui';
import { ReportAreaChart, ReportBarChart, ReportDonutChart, ReportStackedBarChart } from '@/components/ui/ReportCharts';
import { DashSection, HideableChartCard, HideableKpiRow } from '@/components/dashboard/hide/Hideable';
import { chartDrill, inrCol } from '@/components/dashboard/drill/DrillDialog';
import { orgQuery, type DashboardFilters } from '@/components/dashboard/filters/useDashboardFilters';
import { inr, inrShort, type PayrollSummaryReport } from '@/lib/payrollSummaryTypes';

interface RunRow {
  id: number;
  year: number;
  month: number;
  status: string;
  _count: { lines: number };
  holdCount?: number;
}

type Totals = PayrollSummaryReport['totals'] & { epsEmployer?: number };
interface MonthSlice {
  label: string;
  run: RunRow;
  report: PayrollSummaryReport & { totals: Totals };
  /** Days of this run's month inside the range, when that's only part of it (amounts are pro-rata). */
  partial?: { days: number; of: number };
}

const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** At most this many run months are summarised (newest kept). */
const MAX_MONTHS = 12;

/**
 * A run covers a whole month, so a range that takes only part of it (a day,
 * a week, 01–15 Sep) gets the run pro-rata: days of the month inside the
 * range ÷ days in the month. A full month is 1 — unchanged.
 */
function monthShare(year: number, month: number, from: string, to: string): { factor: number; days: number; of: number } {
  const of = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const first = `${year}-${String(month).padStart(2, '0')}-01`;
  const last = `${year}-${String(month).padStart(2, '0')}-${String(of).padStart(2, '0')}`;
  const start = from > first ? from : first;
  const end = to < last ? to : last;
  const days = end < start ? 0 : Math.round((Date.parse(end) - Date.parse(start)) / 86_400_000) + 1;
  return { factor: days / of, days, of };
}

/** The report with every money figure scaled by `factor` (headcounts untouched). */
function scaleReport(report: MonthSlice['report'], factor: number): MonthSlice['report'] {
  if (factor === 1) return report;
  const totals = Object.fromEntries(
    Object.entries(report.totals).map(([k, v]) => [k, typeof v === 'number' ? v * factor : v]),
  ) as Totals;
  const byDepartment = report.byDepartment.map((d) => {
    const ext = d as typeof d & { earnings?: number };
    return { ...d, gross: d.gross * factor, net: d.net * factor, ...(ext.earnings !== undefined ? { earnings: ext.earnings * factor } : {}) };
  });
  return { ...report, totals, byDepartment };
}

export function PayrollOnePage({ filters }: { filters: DashboardFilters }) {
  const [slices, setSlices] = useState<MonthSlice[] | null>(null);
  const [runsInRange, setRunsInRange] = useState<RunRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  /** Set when the range had no paid run and the latest earlier paid run is shown instead. */
  const [fallback, setFallback] = useState<string | null>(null);
  const oq = orgQuery(filters);
  const { from, to } = filters;
  const monthsKey = filters.months.map((m) => `${m.year}-${m.month}`).join(',');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        setSlices(null);
        const res = await fetch(`/api/payroll/runs${oq ? `?${oq}` : ''}`);
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? `HTTP ${res.status}`);
        const all: RunRow[] = (await res.json()).data ?? [];
        const wanted = new Set(monthsKey.split(','));
        const runs = all
          .filter((r) => wanted.has(`${r.year}-${r.month}`))
          .sort((a, b) => a.year * 12 + a.month - (b.year * 12 + b.month))
          .slice(-MAX_MONTHS);
        const summarise = async (run: RunRow) => {
          const r = await fetch(`/api/reports/payroll-summary?year=${run.year}&month=${run.month}${oq ? `&${oq}` : ''}`);
          if (!r.ok) return null;
          return { label: `${SHORT[run.month - 1]} ${run.year}`, run, report: await r.json() } as MonthSlice;
        };
        // Runs inside the range are pro-rata to the days of their month it covers.
        const prorate = (slice: MonthSlice): MonthSlice => {
          const share = monthShare(slice.run.year, slice.run.month, from, to);
          return share.factor === 1
            ? slice
            : { ...slice, report: scaleReport(slice.report, share.factor), partial: { days: share.days, of: share.of } };
        };
        let got = (await Promise.all(runs.map(summarise))).filter((x): x is MonthSlice => x !== null);
        // The fallback below looks at headcount, not money, so prorating first is safe;
        // a fallback run (outside the range) is shown whole.
        got = got.map(prorate);
        let shown = runs;
        let note: string | null = null;
        // Nothing paid in the range (e.g. this month's run is still a draft):
        // show the latest earlier run that has paid lines, and say so.
        if (!got.some((x) => x.report.headcount.ok > 0)) {
          const [ey, em] = (monthsKey.split(',').pop() ?? '0-0').split('-').map(Number);
          const endKey = ey * 100 + em;
          const earlier = all
            .filter((r) => r.year * 100 + r.month <= endKey && !runs.some((x) => x.id === r.id))
            .sort((a, b) => b.year * 12 + b.month - (a.year * 12 + a.month))
            .slice(0, 6);
          for (const run of earlier) {
            const slice = await summarise(run);
            if (slice && slice.report.headcount.ok > 0) {
              got = [slice];
              shown = [run];
              note = slice.label;
              break;
            }
          }
        }
        if (cancelled) return;
        setRunsInRange(shown);
        setSlices(got);
        setFallback(note);
        setError(null);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Could not load Payroll Overview');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [oq, monthsKey, from, to]);

  const agg = useMemo(() => {
    const s = slices ?? [];
    const sum = (f: (t: Totals) => number) => s.reduce((a, m) => a + (Number(f(m.report.totals)) || 0), 0);
    const earnings = sum((t) => t.grossEarnings + t.otherEarnings);
    const net = sum((t) => t.netSalary);
    const pfEe = sum((t) => t.pfEmployee);
    const pfEr = sum((t) => t.pfEmployer + (t.epsEmployer ?? 0));
    const esiEe = sum((t) => t.esiEmployee);
    const esiEr = sum((t) => t.esiEmployer);
    const pt = sum((t) => t.professionalTax);
    const tds = sum((t) => t.tds);
    const other = sum((t) => t.otherDeductions);
    const lwf = sum((t) => t.lwfAmount);
    const dept = new Map<string, { department: string; employees: number; earnings: number; net: number }>();
    for (const m of s) {
      for (const d of m.report.byDepartment) {
        const ext = d as typeof d & { earnings?: number };
        const e = dept.get(d.department) ?? { department: d.department, employees: 0, earnings: 0, net: 0 };
        e.employees = Math.max(e.employees, d.count);
        e.earnings += ext.earnings ?? d.gross;
        e.net += d.net;
        dept.set(d.department, e);
      }
    }
    const months = s.map((m) => {
      const t = m.report.totals;
      return {
        label: m.label,
        status: m.run.status,
        employees: m.report.headcount.ok,
        hold: m.report.headcount.hold,
        earnings: t.grossEarnings + t.otherEarnings,
        deductions: t.pfEmployee + t.esiEmployee + t.professionalTax + t.tds + t.otherDeductions,
        net: t.netSalary,
        employer: t.pfEmployer + (t.epsEmployer ?? 0) + t.esiEmployer,
      };
    });
    const heads = [
      { head: 'Provident Fund', employee: pfEe, employer: pfEr },
      { head: 'ESI', employee: esiEe, employer: esiEr },
      { head: 'Professional Tax', employee: pt, employer: 0 },
      { head: 'TDS', employee: tds, employer: 0 },
      { head: 'LWF', employee: lwf, employer: 0 },
    ];
    return {
      earnings, net, employer: pfEr + esiEr, statutory: heads.reduce((a, h) => a + h.employee + h.employer, 0),
      pfEe, esiEe, pt, tds, other, heads, months,
      departments: [...dept.values()].filter((d) => d.earnings > 0).sort((a, b) => b.earnings - a.earnings),
    };
  }, [slices]);

  if (error) return <Alert tone="danger">{error}</Alert>;
  if (!slices) return <div className="flex min-h-[30vh] items-center justify-center"><Spinner /></div>;

  const latest = runsInRange[runsInRange.length - 1] ?? null;
  const latestSlice = slices[slices.length - 1] ?? null;
  const partial = slices.filter((s) => s.partial);
  // Under the fallback the charts show that run, not the (empty) range.
  const rangeLabel = fallback ?? `${filters.from} → ${filters.to}`;
  const monthDrill = chartDrill('', agg.months, [
    { key: 'label', label: 'Month' },
    { key: 'status', label: 'Run' },
    { key: 'employees', label: 'Paid', align: 'right' },
    { key: 'hold', label: 'On Hold', align: 'right' },
    { key: 'earnings', label: 'Earnings', format: inrCol, align: 'right' },
    { key: 'deductions', label: 'Deductions', format: inrCol, align: 'right' },
    { key: 'net', label: 'Net', format: inrCol, align: 'right' },
    { key: 'employer', label: 'Employer', format: inrCol, align: 'right' },
  ]);
  const headDrill = chartDrill('', agg.heads.map((h) => ({ ...h, total: h.employee + h.employer })), [
    { key: 'head', label: 'Head' },
    { key: 'employee', label: 'Employee', format: inrCol, align: 'right' },
    { key: 'employer', label: 'Employer', format: inrCol, align: 'right' },
    { key: 'total', label: 'Total', format: inrCol, align: 'right' },
  ]);

  if (!runsInRange.length) {
    return <Alert tone="info">No paid payroll run up to {filters.to} for the current filters.</Alert>;
  }

  return (
    <div className="space-y-5">
      {fallback ? (
        <Alert tone="info">
          No payroll was paid between {filters.from} and {filters.to}, so this shows the latest paid run — {fallback}.
        </Alert>
      ) : (
        <p className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
          {runsInRange.length} payroll run{runsInRange.length === 1 ? '' : 's'} in {rangeLabel} · paid lines of the filtered employees
        </p>
      )}
      {partial.length > 0 && (
        <Alert tone="info">
          Pro-rata: payroll is calculated per month, so amounts are scaled to the days in the range —{' '}
          {partial.map((s) => `${s.label}: ${s.partial!.days} of ${s.partial!.of} days`).join(', ')}.
        </Alert>
      )}

      <HideableKpiRow
        className="mb-0"
        columns={5}
        wrapSubtext
        drill={(item) => (item.id === 'statutory' ? headDrill : monthDrill)}
        items={[
          { id: 'earnings', label: 'Total Earnings', value: inrShort(agg.earnings), icon: Wallet, subtext: `Gross + other earnings · ${slices.length} run${slices.length === 1 ? '' : 's'}` },
          { id: 'net', label: 'Net Payable', value: inrShort(agg.net), icon: Banknote, subtext: `${inrShort(agg.earnings - agg.net)} employee deductions` },
          { id: 'employer', label: 'Employer Contributions', value: inrShort(agg.employer), icon: Building2, subtext: 'PF + EPS + ESI (employer)' },
          { id: 'statutory', label: 'Statutory Remittance', value: inrShort(agg.statutory), icon: Landmark, subtext: 'PF, ESI, PT, TDS, LWF · both shares' },
          {
            id: 'status',
            label: 'Latest Run',
            value: latest ? latest.status : '—',
            icon: latestSlice?.report.headcount.hold ? PauseCircle : PlayCircle,
            subtext: latest ? `${SHORT[latest.month - 1]} ${latest.year} · ${latest._count.lines} employees` : '',
            badge: latest && (latest.holdCount ?? 0) > 0 ? { label: `${latest.holdCount} on hold`, type: 'warning' } : undefined,
          },
        ]}
      />

      <DashSection title="Cost" hint="What the runs paid out, month by month" icon={TrendingUp}>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <HideableChartCard title="Earnings by Month" subtitle={`Gross + other earnings per run · ${rangeLabel}`} className="mb-0" height={300} drill={monthDrill}>
          {agg.months.length > 1 ? (
            <ReportAreaChart data={agg.months} xKey="label" yKey="earnings" seriesName="Earnings" valueFormatter={inr} axisFormatter={inrShort} />
          ) : (
            <ReportBarChart data={agg.months} xKey="label" yKey="earnings" seriesName="Earnings" valueFormatter={inr} axisFormatter={inrShort} />
          )}
        </HideableChartCard>
        <HideableChartCard title="Where the Earnings Go" subtitle="Net vs employee deductions" className="mb-0" height={300}>
          <ReportDonutChart
            data={[
              { name: 'Net paid', value: Math.round(agg.net), color: '#10b981' },
              { name: 'PF (employee)', value: Math.round(agg.pfEe), color: '#6d4aff' },
              { name: 'ESI (employee)', value: Math.round(agg.esiEe), color: '#38bdf8' },
              { name: 'Prof. tax', value: Math.round(agg.pt), color: '#f59e0b' },
              { name: 'TDS', value: Math.round(agg.tds), color: '#f43f5e' },
              { name: 'Other deductions', value: Math.round(agg.other), color: '#94a3b8' },
            ]}
            centerLabel={inrShort(agg.earnings)}
            centerSubtext="earnings"
            showBadges={false}
          />
        </HideableChartCard>
      </div>
      </DashSection>

      <DashSection title="Distribution & Statutory" hint="Where the money went and what is owed to authorities" icon={PieChart}>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <HideableChartCard title="Earnings by Department" subtitle="Summed across the runs in the range" className="mb-0" height={300}>
          <ReportBarChart data={agg.departments} xKey="department" yKey="earnings" horizontal categoryWidth={150} seriesName="Earnings" valueFormatter={inr} axisFormatter={inrShort} />
        </HideableChartCard>
        <HideableChartCard title="Statutory by Head" subtitle="Employee vs employer share" className="mb-0" height={300} drill={headDrill}>
          <ReportStackedBarChart
            data={agg.heads}
            xKey="head"
            series={[
              { key: 'employee', name: 'Employee', color: '#6d4aff' },
              { key: 'employer', name: 'Employer', color: '#a3e635' },
            ]}
          />
        </HideableChartCard>
      </div>
      </DashSection>
    </div>
  );
}
