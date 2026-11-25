'use client';

/**
 * Payroll Overview — one page. The payroll run of every salary month the
 * global dates touch, whole (payroll is worked out per month, never per day —
 * the Per Day Salary section below does that), for the employees matching the
 * org filters: what it cost, what went to statutory heads, and where each
 * salary stands. Held employees are counted, never added to the amounts. The
 * full former pages (Processing, Salary Cost, Salary BI, Statutory, Pending)
 * open from "Full details".
 *
 * Data: /api/payroll/runs (filtered counts and the salary cycle) and one
 * /api/reports/payroll-summary per run (filtered lines).
 */

import { useEffect, useMemo, useState } from 'react';
import { Banknote, Building2, CheckCircle2, Clock, Landmark, PauseCircle, PieChart, TrendingUp, Wallet } from 'lucide-react';
import { Alert, Button, Spinner } from '@/components/ui';
import { ReportAreaChart, ReportBarChart, ReportDonutChart, ReportStackedBarChart } from '@/components/ui/ReportCharts';
import { DashSection, HideableChartCard, HideableKpiRow } from '@/components/dashboard/hide/Hideable';
import { chartDrill, inrCol } from '@/components/dashboard/drill/DrillDialog';
import { isoDate, orgQuery, useDashboardFilters, type DashboardFilters } from '@/components/dashboard/filters/useDashboardFilters';
import { PAY_STAGES, PAY_STAGE_LABEL, type PayStage } from '@/lib/payroll/payStage';
import { countReasons, salaryMonthsBetween, type SalaryMonth, type StageTotal } from '@/lib/payroll/salaryMonths';
import { empId, EMP_ID_LABEL } from '@/lib/employeeId';
import { inr, inrShort, type PayrollSummaryReport } from '@/lib/payrollSummaryTypes';
import { salaryCycle, type CycleRule } from '@/lib/salaryCycle';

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
}

interface Loaded {
  /** The salary months of the dates picked. */
  months: SalaryMonth[];
  /** Their runs, oldest first. */
  slices: MonthSlice[];
  /** Months left out because only the newest MAX_MONTHS are added up. */
  dropped: number;
  /** The newest run before those months, offered when they have nothing calculated. */
  previous: { label: string; from: string; to: string } | null;
}

const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** At most this many run months are summarised (newest kept). */
const MAX_MONTHS = 12;

const STAGE_ICON: Record<PayStage, typeof Wallet> = { PENDING: Clock, HOLD: PauseCircle, IN_PROGRESS: Clock, PAY_HOLD: PauseCircle, CREDITED: CheckCircle2 };

const monthName = (m: { year: number; month: number }) => `${SHORT[m.month - 1]} ${m.year}`;
/** The dates of a run's salary month. */
const salaryMonthOf = (run: { year: number; month: number }, rule: CycleRule | null) => {
  const c = salaryCycle(run.year, run.month, rule);
  return { from: c.start.toISOString().slice(0, 10), to: c.end.toISOString().slice(0, 10) };
};
const people = (n: number) => `${n} employee${n === 1 ? '' : 's'}`;
const sentence = (s: string) => s.charAt(0) + s.slice(1).toLowerCase();

export function PayrollOnePage({ filters }: { filters: DashboardFilters }) {
  const { setRange } = useDashboardFilters();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const oq = orgQuery(filters);
  const { from, to } = filters;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        setLoaded(null);
        setError(null);
        const res = await fetch(`/api/payroll/runs${oq ? `?${oq}` : ''}`);
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
        const all: RunRow[] = json.data ?? [];
        const rule: CycleRule | null = json.cycleRule ?? null;
        const months = salaryMonthsBetween(from, to, rule);
        const wanted = new Set(months.map((m) => `${m.year}-${m.month}`));
        const matching = all
          .filter((r) => wanted.has(`${r.year}-${r.month}`))
          .sort((a, b) => a.year * 12 + a.month - (b.year * 12 + b.month));
        const runs = matching.slice(-MAX_MONTHS);
        const slices = await Promise.all(
          runs.map(async (run): Promise<MonthSlice> => {
            const r = await fetch(`/api/reports/payroll-summary?year=${run.year}&month=${run.month}${oq ? `&${oq}` : ''}`);
            const report = await r.json().catch(() => ({}));
            // A month that fails to load must not quietly shrink the totals.
            if (!r.ok) throw new Error(report.error ?? `Could not load ${monthName(run)}`);
            return { label: monthName(run), run, report };
          }),
        );
        const first = months[0];
        const before = all
          .filter((r) => r.year * 12 + r.month < first.year * 12 + first.month && r._count.lines > (r.holdCount ?? 0))
          .sort((a, b) => b.year * 12 + b.month - (a.year * 12 + a.month))[0];
        const at = before ? salaryMonthOf(before, rule) : null;
        if (cancelled) return;
        setLoaded({
          months,
          slices,
          dropped: matching.length - runs.length,
          previous: before && at ? { label: monthName(before), from: at.from, to: at.to } : null,
        });
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Could not load Payroll Overview');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [oq, from, to]);

  const slices = loaded?.slices ?? null;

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
        status: sentence(m.run.status),
        employees: m.report.headcount.ok,
        credited: (m.report.stages ?? []).find((x) => x.stage === 'CREDITED')?.employees ?? 0,
        hold: m.report.headcount.hold,
        earnings: t.grossEarnings + t.otherEarnings,
        deductions: t.pfEmployee + t.esiEmployee + t.professionalTax + t.tds + t.otherDeductions,
        net: t.netSalary,
        employer: t.pfEmployer + (t.epsEmployer ?? 0) + t.esiEmployer,
      };
    });
    const stageMap = new Map<PayStage, StageTotal>();
    for (const m of s) {
      for (const t of m.report.stages ?? []) {
        const e = stageMap.get(t.stage) ?? { stage: t.stage, employees: 0, earnings: 0, net: 0 };
        e.employees += t.employees;
        e.earnings += t.earnings;
        e.net += t.net;
        stageMap.set(t.stage, e);
      }
    }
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
      stages: PAY_STAGES.filter((x) => stageMap.has(x)).map((x) => stageMap.get(x)!),
      calculated: s.reduce((a, m) => a + m.report.headcount.ok, 0),
      hold: s.reduce((a, m) => a + m.report.headcount.hold, 0),
      lines: s.reduce((a, m) => a + m.report.headcount.total, 0),
      holdReasons: countReasons(s.flatMap((m) => m.report.holdReasons.map((h) => h.holdReason))),
      holdRows: s.flatMap((m) => m.report.holdReasons.map((h) => ({ month: m.label, code: empId(h), name: h.name, reason: h.holdReason ?? '' }))),
      departments: [...dept.values()].filter((d) => d.earnings > 0).sort((a, b) => b.earnings - a.earnings),
    };
  }, [slices]);

  if (error) return <Alert tone="danger">{error}</Alert>;
  if (!loaded || !slices) return <div className="flex min-h-[30vh] items-center justify-center"><Spinner /></div>;

  const { months, previous } = loaded;
  const latest = slices[slices.length - 1]?.run ?? null;
  const manyRuns = slices.length > 1;
  const rangeLabel = months.length === 1 ? monthName(months[0]) : `${monthName(months[0])} – ${monthName(months[months.length - 1])}`;
  const cycleText = months.length === 1 ? ` (${months[0].dates})` : '';
  const today = isoDate(new Date());
  // In a several-month range one person counts once per month.
  const lineWord = (n: number) => (manyRuns ? `${n} salaries` : people(n));
  const openPrevious = previous && (
    <Button variant="secondary" size="sm" onClick={() => setRange(previous.from, previous.to > today ? today : previous.to)}>
      Show {previous.label}
    </Button>
  );
  const monthDrill = chartDrill('', agg.months, [
    { key: 'label', label: 'Month' },
    { key: 'status', label: 'Run' },
    { key: 'employees', label: 'Calculated', align: 'right' },
    { key: 'credited', label: 'Credited', align: 'right' },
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

  const holdDrill = chartDrill('', agg.holdRows, [
    { key: 'month', label: 'Month' },
    { key: 'code', label: EMP_ID_LABEL },
    { key: 'name', label: 'Employee' },
    { key: 'reason', label: 'Reason' },
  ]);

  if (agg.lines === 0) {
    return (
      <Alert tone="info">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>
            {slices.length ? `No salary in the ${rangeLabel} payroll for the current filters.` : `No payroll run for ${rangeLabel}${cycleText} yet.`}
          </span>
          {openPrevious}
        </div>
      </Alert>
    );
  }

  return (
    <div className="space-y-5">
      <p className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
        Payroll of {rangeLabel}{cycleText} · full month{manyRuns ? 's' : ''} · {manyRuns ? `${slices.length} runs · ` : ''}{agg.calculated} of {lineWord(agg.lines)} calculated
        {loaded.dropped > 0 ? ` · only the newest ${MAX_MONTHS} months are added up` : ''}
      </p>
      {agg.hold > 0 && (
        <Alert tone="warning">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              {lineWord(agg.hold)} on hold and not included in the amounts — {agg.holdReasons.slice(0, 3).map((r) => `${r.reason}${agg.hold > 1 ? ` (${r.employees})` : ''}`).join(', ')}
              {agg.holdReasons.length > 3 ? ', …' : ''}.
            </span>
            {agg.calculated === 0 && openPrevious}
          </div>
        </Alert>
      )}

      <HideableKpiRow
        className="mb-0"
        columns={5}
        wrapSubtext
        drill={(item) => (item.id === 'statutory' ? headDrill : monthDrill)}
        items={[
          { id: 'earnings', label: 'Total Earnings', value: inrShort(agg.earnings), icon: Wallet, subtext: `Gross + other earnings · ${lineWord(agg.calculated)}` },
          { id: 'net', label: 'Net Payable', value: inrShort(agg.net), icon: Banknote, subtext: `${inrShort(agg.earnings - agg.net)} employee deductions` },
          { id: 'employer', label: 'Employer Contributions', value: inrShort(agg.employer), icon: Building2, subtext: 'PF + EPS + ESI (employer)' },
          { id: 'statutory', label: 'Statutory Remittance', value: inrShort(agg.statutory), icon: Landmark, subtext: 'PF, ESI (both shares) · PT, TDS, LWF (employee)' },
          {
            id: 'status',
            label: manyRuns ? 'Latest Run' : 'Payroll Run',
            value: latest ? sentence(latest.status) : '—',
            icon: PieChart,
            subtext: latest ? `${monthName(latest)} · ${people(latest._count.lines)}` : '',
          },
        ]}
      />

      <DashSection title="Salary Status" hint="Where each salary stands — the same statuses as Salary Processing" icon={CheckCircle2}>
        <HideableKpiRow
          className="mb-0"
          columns={5}
          wrapSubtext
          drill={(item) => (item.id === 'HOLD' ? holdDrill : null)}
          items={agg.stages.map((t) => ({
            id: t.stage,
            label: PAY_STAGE_LABEL[t.stage],
            value: t.employees,
            icon: STAGE_ICON[t.stage],
            subtext: t.stage === 'HOLD' ? (t.net > 0 ? `Net ${inrShort(t.net)} held back` : 'Not calculated yet') : `Net ${inrShort(t.net)}`,
          }))}
        />
      </DashSection>

      {agg.calculated > 0 && (
      <>
      <DashSection title="Cost" hint="What the payroll runs come to, month by month" icon={TrendingUp}>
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
              { name: 'Net payable', value: Math.round(agg.net), color: '#10b981' },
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
      </>
      )}
    </div>
  );
}
