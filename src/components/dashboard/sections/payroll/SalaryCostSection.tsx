/**
 * Payroll Overview → Salary Cost (was /dashboard/salary-cost)
 *
 * Visual read of GET /api/reports/payroll-summary for one payroll run, or
 * every run in the year when the global Date is "Whole year". Only OK lines
 * are aggregated by that endpoint, so HOLD employees are reported separately
 * rather than silently inflating the cost. The org filters are passed to the
 * endpoint, so every figure covers only the matching employees.
 */

'use client';

import { chartDrill, inrCol } from '@/components/dashboard/drill/DrillDialog';
import { HideableChartCard, HideableKpiRow } from '@/components/dashboard/hide/Hideable';
import { useCallback, useEffect, useState } from 'react';
import { Banknote, Building2, Clock, TrendingDown, TrendingUp, Users, Wallet } from 'lucide-react';
import { Alert, SectionCard, Spinner } from '@/components/ui';
import { FilterScopeNote } from '@/components/dashboard/filters/DashboardFilterBar';
import { ALL_FILTERS, orgQuery } from '@/components/dashboard/filters/useDashboardFilters';
import type { DashboardSectionProps } from '@/components/dashboard/filters/DashboardSectionsPage';
import {
  ReportBarChart,
  ReportDonutChart,
} from '@/components/ui/ReportCharts';
import {
  MONTH_NAMES,
  fetchPayrollYear,
  inr,
  inrShort,
  sumPayrollField,
  type PayrollMonthSlice,
  type PayrollSummaryReport,
} from '@/lib/payrollSummaryTypes';

// payroll-summary now also returns these (additive); the shared type in
// payrollSummaryTypes.ts predates them, so they're optional here.
type SalaryCostReport = PayrollSummaryReport & {
  totals: PayrollSummaryReport['totals'] & { epsEmployer?: number };
  holdTotals?: { totalEarnings: number; employeeDeductions: number; netSalary: number };
};

export function SalaryCostSection({ filters }: DashboardSectionProps) {
  const year = filters.year;
  // 'all' = the whole-year view: every payroll run in `year`, aggregated
  // client-side from the per-month endpoint.
  const month: number | 'all' = filters.month ?? 'all';
  const [data, setData] = useState<SalaryCostReport | null>(null);
  const [yearMonths, setYearMonths] = useState<PayrollMonthSlice[] | null>(null);
  const [loading, setLoading] = useState(true);
  const oq = orgQuery(filters);
  const [error, setError] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      if (month === 'all') {
        const slices = await fetchPayrollYear(year, oq);
        setYearMonths(slices);
        setData(null);
        setError(slices.length ? null : `No payroll runs in ${year}.`);
        return;
      }
      const res = await fetch(`/api/reports/payroll-summary?year=${year}&month=${month}${oq ? `&${oq}` : ''}`);
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error ?? `Request failed (${res.status})`);
      }
      setData(await res.json());
      setYearMonths(null);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load salary cost');
      setData(null);
      setYearMonths(null);
    } finally {
      setLoading(false);
    }
  }, [year, month, oq]);

  useEffect(() => {
    // The fetch flips `loading` on entry, which is the point: that state is
    // what drives the spinner.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fetchData();
  }, [fetchData]);

  const t = data?.totals;

  // KPI definitions (same on every payroll dashboard; OK/paid lines only):
  //   Total Earnings      = grossEarnings + otherEarnings (OT is inside otherEarnings)
  //   Employee Deductions = PF ee + ESI ee + PT + TDS + otherDeductions
  //                         (LOM/LWF/health/LIC already inside otherDeductions)
  //   Net                 = Σ netSalary ≈ Earnings − Deductions
  //   Employer cost       = PF er + EPS er + ESI er (not deducted from pay)
  const totalEarnings = t ? t.grossEarnings + t.otherEarnings : 0;
  const totalDeductions = t ? t.pfEmployee + t.esiEmployee + t.professionalTax + t.tds + t.otherDeductions : 0;
  const employerCost = t ? t.pfEmployer + (t.epsEmployer ?? 0) + t.esiEmployer : 0;

  // Departments ranked by total earnings (gross + other earnings incl. OT).
  const deptRows = (data?.byDepartment ?? []).map((d) => {
    const ext = d as typeof d & { earnings?: number };
    return { ...d, earnings: ext.earnings ?? d.gross };
  });
  const paidDepartments = [...deptRows]
    .filter((d) => d.earnings > 0)
    .sort((a, b) => b.earnings - a.earnings);
  const highestPaid = paidDepartments[0] ?? null;
  const lowestPaid = paidDepartments[paidDepartments.length - 1] ?? null;
  const perHead = t && data && data.headcount.ok > 0 ? totalEarnings / data.headcount.ok : 0;

  return (
    <div className="space-y-6">
      <FilterScopeNote filters={filters} applies={ALL_FILTERS} monthly />
      <p className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
        {month === 'all' ? `All months · ${year}` : `${MONTH_NAMES[month - 1]} ${year}`}
      </p>

      {loading ? (
        <div className="flex min-h-[40vh] items-center justify-center"><Spinner /></div>
      ) : month === 'all' ? (
        !yearMonths?.length ? (
          <Alert tone="danger">{error ?? `No payroll runs in ${year}.`}</Alert>
        ) : (
          <AllMonthsView months={yearMonths} year={year} />
        )
      ) : error || !data || !t ? (
        <Alert tone="danger">{error ?? 'No payroll run for this period.'}</Alert>
      ) : (
        <>
          <HideableKpiRow
            drill={chartDrill('', paidDepartments, [{ key: 'department', label: 'Department' }, { key: 'count', label: 'Employees', align: 'right' }, { key: 'earnings', label: 'Earnings', format: inrCol, align: 'right' }, { key: 'gross', label: 'Gross', format: inrCol, align: 'right' }, { key: 'net', label: 'Net', format: inrCol, align: 'right' }])}
            className="mb-0"
            items={[
              {
                id: 'gross',
                label: 'Total Earnings',
                value: inrShort(totalEarnings),
                icon: Wallet,
                subtext: `Gross ${inrShort(t.grossEarnings)} + other ${inrShort(t.otherEarnings)} · Run #${data.run.id} · ${data.run.status}`,
              },
              {
                id: 'net',
                label: 'Net Payable',
                value: inrShort(t.netSalary),
                icon: Banknote,
                subtext: `${inrShort(totalDeductions)} employee deductions`,
              },
              {
                id: 'ot',
                label: 'Overtime',
                value: inrShort(t.otAmount),
                icon: Clock,
                subtext: 'Part of other earnings',
              },
              {
                id: 'highest',
                label: 'Highest Paid Department',
                value: highestPaid ? inrShort(highestPaid.earnings) : '—',
                icon: TrendingUp,
                subtext: highestPaid?.department ?? 'No department has payroll',
              },
              {
                id: 'lowest',
                label: 'Lowest Paid Department',
                value: lowestPaid ? inrShort(lowestPaid.earnings) : '—',
                icon: TrendingDown,
                subtext: lowestPaid?.department ?? 'No department has payroll',
              },
              {
                id: 'headcount',
                label: 'Employees Calculated',
                value: data.headcount.ok,
                icon: Users,
                subtext: perHead > 0 ? `${inrShort(perHead)} average earnings` : 'Nothing calculated',
                badge: data.headcount.hold > 0
                  ? { label: `${data.headcount.hold} on hold`, type: 'warning' }
                  : undefined,
              },
              {
                id: 'employer',
                label: 'Employer Contributions',
                value: inrShort(employerCost),
                icon: Building2,
                subtext: `PF ${inrShort(t.pfEmployer)} · EPS ${inrShort(t.epsEmployer ?? 0)} · ESI ${inrShort(t.esiEmployer)}`,
              },
            ]}
          />

          <div className="grid gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
            <HideableChartCard
              title="Earnings by Department"
              subtitle={`${deptRows.length} department${deptRows.length === 1 ? '' : 's'} · gross + other earnings · calculated lines only`}
              className="mb-0"
              height={300}
            >
              <ReportBarChart
                data={deptRows}
                xKey="department"
                yKey="earnings"
                horizontal
                categoryWidth={150}
                seriesName="Earnings"
                valueFormatter={inr}
                axisFormatter={inrShort}
              />
            </HideableChartCard>

            <HideableChartCard
              title="Where the Earnings Go"
              subtitle="Net vs employee deductions (calculated lines)"
              className="mb-0"
              height={300}
            >
              <ReportDonutChart
                data={[
                  { name: 'Net payable', value: Math.round(t.netSalary), color: '#10b981' },
                  { name: 'PF (employee)', value: Math.round(t.pfEmployee), color: '#6d4aff' },
                  { name: 'ESI (employee)', value: Math.round(t.esiEmployee), color: '#38bdf8' },
                  { name: 'Prof. tax', value: Math.round(t.professionalTax), color: '#f59e0b' },
                  { name: 'TDS', value: Math.round(t.tds), color: '#f43f5e' },
                  // otherDeductions already includes LOM/LWF/health/LIC/loan/canteen.
                  { name: 'Other deductions', value: Math.round(t.otherDeductions), color: '#94a3b8' },
                ]}
                centerLabel={inrShort(totalEarnings)}
                centerSubtext="earnings"
                showBadges={false}
              />
            </HideableChartCard>
          </div>

          <HideableChartCard
            title="Headcount by Department"
            subtitle={data.headcount.hold > 0 ? `Calculated employees · ${data.headcount.hold} on hold not shown` : 'Calculated employees in this run'}
            className="mb-0"
          >
            <ReportBarChart
              data={data.byDepartment}
              xKey="department"
              yKey="count"
              seriesName="Employees"
            />
          </HideableChartCard>
        </>
      )}
    </div>
  );
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * "All Months" view — every payroll run in the year aggregated from the
 * per-month summaries. KPIs and department chart sum across months;
 * headcount is reported as an average per run (summing would count the same
 * employee once per month).
 */
function AllMonthsView({ months, year }: { months: PayrollMonthSlice[]; year: number }) {
  const totalEarnings = sumPayrollField(months, 'grossEarnings') + sumPayrollField(months, 'otherEarnings');
  const net = sumPayrollField(months, 'netSalary');
  const ot = sumPayrollField(months, 'otAmount');
  const deductions =
    sumPayrollField(months, 'pfEmployee') + sumPayrollField(months, 'esiEmployee') +
    sumPayrollField(months, 'professionalTax') + sumPayrollField(months, 'tds') +
    sumPayrollField(months, 'otherDeductions');
  const employer =
    sumPayrollField(months, 'pfEmployer') + sumPayrollField(months, 'epsEmployer') +
    sumPayrollField(months, 'esiEmployer');
  const avgPaid = Math.round(months.reduce((s, m) => s + m.report.headcount.ok, 0) / months.length);
  const holds = months.reduce((s, m) => s + m.report.headcount.hold, 0);

  const monthRows = months.map((s) => {
    const t = s.report.totals;
    return {
      label: SHORT_MONTHS[s.month - 1],
      employees: s.report.headcount.ok,
      earnings: Number(t.grossEarnings) + Number(t.otherEarnings),
      deductions:
        Number(t.pfEmployee) + Number(t.esiEmployee) + Number(t.professionalTax) +
        Number(t.tds) + Number(t.otherDeductions),
      ot: Number(t.otAmount),
      net: Number(t.netSalary),
      status: s.report.run.status,
    };
  });

  // Departments ranked by earnings summed across every run in the year.
  const deptEarnings = new Map<string, number>();
  for (const s of months) {
    for (const d of s.report.byDepartment) {
      const ext = d as typeof d & { earnings?: number };
      deptEarnings.set(d.department, (deptEarnings.get(d.department) ?? 0) + (ext.earnings ?? d.gross));
    }
  }
  const deptRows = [...deptEarnings.entries()]
    .map(([department, earnings]) => ({ department, earnings }))
    .filter((d) => d.earnings > 0)
    .sort((a, b) => b.earnings - a.earnings);
  const highestPaid = deptRows[0] ?? null;
  const lowestPaid = deptRows[deptRows.length - 1] ?? null;

  const pfEe = sumPayrollField(months, 'pfEmployee');
  const esiEe = sumPayrollField(months, 'esiEmployee');
  const pt = sumPayrollField(months, 'professionalTax');
  const tds = sumPayrollField(months, 'tds');
  const otherDed = sumPayrollField(months, 'otherDeductions');

  return (
    <>
      <HideableKpiRow
        drill={chartDrill('', monthRows, [{ key: 'label', label: 'Month' }, { key: 'status', label: 'Run' }, { key: 'employees', label: 'Employees', align: 'right' }, { key: 'earnings', label: 'Earnings', format: inrCol, align: 'right' }, { key: 'deductions', label: 'Deductions', format: inrCol, align: 'right' }, { key: 'ot', label: 'OT', format: inrCol, align: 'right' }, { key: 'net', label: 'Net', format: inrCol, align: 'right' }])}
        className="mb-0"
        items={[
          {
            id: 'gross',
            label: 'Total Earnings',
            value: inrShort(totalEarnings),
            icon: Wallet,
            subtext: `${months.length} payroll run${months.length === 1 ? '' : 's'} in ${year}`,
          },
          {
            id: 'net',
            label: 'Net Payable',
            value: inrShort(net),
            icon: Banknote,
            subtext: `${inrShort(deductions)} employee deductions`,
          },
          {
            id: 'ot',
            label: 'Overtime',
            value: inrShort(ot),
            icon: Clock,
            subtext: 'Part of other earnings',
          },
          {
            id: 'highest',
            label: 'Highest Paid Department',
            value: highestPaid ? inrShort(highestPaid.earnings) : '—',
            icon: TrendingUp,
            subtext: highestPaid?.department ?? 'No department has payroll',
          },
          {
            id: 'lowest',
            label: 'Lowest Paid Department',
            value: lowestPaid ? inrShort(lowestPaid.earnings) : '—',
            icon: TrendingDown,
            subtext: lowestPaid?.department ?? 'No department has payroll',
          },
          {
            id: 'headcount',
            label: 'Employees Calculated',
            value: avgPaid,
            icon: Users,
            subtext: `Average OK lines per run${holds > 0 ? ` · ${holds} hold line${holds === 1 ? '' : 's'} in the year` : ''}`,
            badge: holds > 0 ? { label: `${holds} hold lines`, type: 'warning' } : undefined,
          },
          {
            id: 'employer',
            label: 'Employer Contributions',
            value: inrShort(employer),
            icon: Building2,
            subtext: `PF ${inrShort(sumPayrollField(months, 'pfEmployer'))} · EPS ${inrShort(sumPayrollField(months, 'epsEmployer'))} · ESI ${inrShort(sumPayrollField(months, 'esiEmployer'))}`,
          },
        ]}
      />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <HideableChartCard
          title="Earnings by Month"
          subtitle={`gross + other earnings per payroll run · ${year}`}
          className="mb-0"
          height={300}
        >
          <ReportBarChart
            data={monthRows}
            xKey="label"
            yKey="earnings"
            seriesName="Earnings"
            valueFormatter={inr}
            axisFormatter={inrShort}
          />
        </HideableChartCard>

        <HideableChartCard
          title="Where the Earnings Go"
          subtitle="Net vs employee deductions · year to date"
          className="mb-0"
          height={300}
        >
          <ReportDonutChart
            data={[
              { name: 'Net payable', value: Math.round(net), color: '#10b981' },
              { name: 'PF (employee)', value: Math.round(pfEe), color: '#6d4aff' },
              { name: 'ESI (employee)', value: Math.round(esiEe), color: '#38bdf8' },
              { name: 'Prof. tax', value: Math.round(pt), color: '#f59e0b' },
              { name: 'TDS', value: Math.round(tds), color: '#f43f5e' },
              { name: 'Other deductions', value: Math.round(otherDed), color: '#94a3b8' },
            ]}
            centerLabel={inrShort(totalEarnings)}
            centerSubtext="earnings"
            showBadges={false}
          />
        </HideableChartCard>
      </div>

      <HideableChartCard
        title="Earnings by Department"
        subtitle={`${deptRows.length} department${deptRows.length === 1 ? '' : 's'} · summed across ${months.length} run${months.length === 1 ? '' : 's'}`}
        className="mb-0"
      >
        <ReportBarChart
          data={deptRows}
          xKey="department"
          yKey="earnings"
          horizontal
          categoryWidth={150}
          seriesName="Earnings"
          valueFormatter={inr}
          axisFormatter={inrShort}
        />
      </HideableChartCard>

      <SectionCard title="Monthly Breakdown" flush>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
                {['Month', 'Run', 'Employees', 'Earnings', 'Deductions', 'OT', 'Net Payable'].map((h, i) => (
                  <th
                    key={h}
                    className={`px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wider ${i >= 2 ? 'text-right' : 'text-left'}`}
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-main)]">
              {monthRows.map((m, i) => (
                <tr key={m.label} className="transition-colors hover:bg-[var(--bg-hover)]">
                  <td className="px-3 py-2.5 text-xs font-medium" style={{ color: 'var(--text-primary)' }}>{m.label} {year}</td>
                  <td className="px-3 py-2.5 text-xs" style={{ color: 'var(--text-secondary)' }}>{months[i].report.run.status}</td>
                  <td className="px-3 py-2.5 text-right text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>{m.employees}</td>
                  <td className="px-3 py-2.5 text-right text-xs tabular-nums" style={{ color: 'var(--text-primary)' }}>{inr(m.earnings)}</td>
                  <td className="px-3 py-2.5 text-right text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>{inr(m.deductions)}</td>
                  <td className="px-3 py-2.5 text-right text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>{inr(m.ot)}</td>
                  <td className="px-3 py-2.5 text-right text-xs font-semibold tabular-nums" style={{ color: 'var(--text-primary)' }}>{inr(m.net)}</td>
                </tr>
              ))}
              <tr>
                <td className="px-3 pt-3 text-xs font-bold" style={{ color: 'var(--text-primary)' }}>Year total</td>
                <td className="px-3 pt-3" />
                <td className="px-3 pt-3 text-right text-xs tabular-nums" style={{ color: 'var(--text-muted)' }}>avg {avgPaid}</td>
                <td className="px-3 pt-3 text-right text-xs font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{inr(totalEarnings)}</td>
                <td className="px-3 pt-3 text-right text-xs font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{inr(deductions)}</td>
                <td className="px-3 pt-3 text-right text-xs font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{inr(ot)}</td>
                <td className="px-3 pt-3 text-right text-xs font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{inr(net)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </SectionCard>
    </>
  );
}
