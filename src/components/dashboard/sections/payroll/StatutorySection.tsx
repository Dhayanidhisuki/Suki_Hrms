/**
 * Payroll Overview → Statutory (was /dashboard/statutory-summary)
 *
 * The employer's statutory liability for one payroll run, read from
 * GET /api/reports/payroll-summary. Employee and employer shares are kept
 * apart throughout: only their sum is remitted, but only the employer share is
 * a cost to the company, and collapsing them hides which is which.
 *
 * The org filters go to both endpoints, so the totals and the per-employee
 * breakdown cover the same matching employees.
 */

'use client';

import { chartDrill, inrCol } from '@/components/dashboard/drill/DrillDialog';
import { HideableChartCard, HideableKpiRow } from '@/components/dashboard/hide/Hideable';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Landmark, PiggyBank, ReceiptIndianRupee, ShieldPlus } from 'lucide-react';
import { Alert, SectionCard, Spinner } from '@/components/ui';
import { FilterScopeNote } from '@/components/dashboard/filters/DashboardFilterBar';
import { ALL_FILTERS, orgQuery } from '@/components/dashboard/filters/useDashboardFilters';
import type { DashboardSectionProps } from '@/components/dashboard/filters/DashboardSectionsPage';
import {
  ReportDonutChart,
  ReportStackedBarChart,
} from '@/components/ui/ReportCharts';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { empId, EMP_ID_LABEL } from '@/lib/employeeId';
import { orgFilterDefs } from '@/components/payroll/orgFilterDefs';
import {
  MONTH_NAMES,
  fetchPayrollYear,
  inr,
  inrShort,
  sumPayrollField,
  type PayrollMonthSlice,
  type PayrollSummaryReport,
} from '@/lib/payrollSummaryTypes';

/** One row of the per-employee statutory breakdown — the legacy "Breakage". */
interface BreakdownRow {
  employeeCode: string;
  oldEmployeeCode?: string | null;
  name: string;
  department: string;
  gross: number;
  /** gross + other earnings (added to salary-bi; absent on older responses). */
  earnings?: number;
  pf: number;
  esi: number;
  professionalTax: number;
  totalDeductions: number;
  net: number;
}

// Department comes on the row; Designation / Employee Type are added from the directory (by employee code).
const BREAKDOWN_DEPT_DEF: FilterDef<BreakdownRow> = { key: 'department', label: 'Departments', get: (e) => e.department };

const EMPLOYEE_COLOR = '#6d4aff';
const EMPLOYER_COLOR = '#a3e635';

export function StatutorySection({ filters }: DashboardSectionProps) {
  const year = filters.year;
  // 'all' = every payroll run in `year`, aggregated from the per-month
  // endpoint (the per-employee breakdown uses salary-bi's year mode).
  const month: number | 'all' = filters.month ?? 'all';
  const oq = orgQuery(filters);
  const amp = oq ? `&${oq}` : '';
  const [data, setData] = useState<PayrollSummaryReport | null>(null);
  const [yearMonths, setYearMonths] = useState<PayrollMonthSlice[] | null>(null);
  // A1: the company-wide totals above answer "what do we remit"; this answers
  // "who did it come from". Read from the salary dashboard's endpoint rather
  // than adding a second per-employee aggregation.
  const [breakdown, setBreakdown] = useState<BreakdownRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      if (month === 'all') {
        // Whole-year mode: all runs of the year client-side, plus the
        // salary-bi breakdown with `month` omitted (its documented year mode).
        const [slices, bdRes] = await Promise.all([
          fetchPayrollYear(year, oq),
          fetch(`/api/dashboard/salary-bi?year=${year}&exit=include${amp}`),
        ]);
        setYearMonths(slices);
        setData(null);
        setBreakdown(bdRes.ok ? ((await bdRes.json()).breakdown ?? []) : []);
        setError(slices.length ? null : `No payroll runs in ${year}.`);
        return;
      }
      const res = await fetch(`/api/reports/payroll-summary?year=${year}&month=${month}${amp}`);
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error ?? `Request failed (${res.status})`);
      }
      setData(await res.json());
      setYearMonths(null);
      setError(null);

      // exit=include so leavers are in, like payroll-summary; salary-bi amounts
      // are OK (paid) lines only — so the rows add up to the totals above.
      const bdRes = await fetch(`/api/dashboard/salary-bi?year=${year}&month=${month}&exit=include${amp}`);
      // A missing breakdown must not blank the statutory totals, which are the
      // point of the page — so this failure is swallowed to an empty table.
      setBreakdown(bdRes.ok ? ((await bdRes.json()).breakdown ?? []) : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load statutory summary');
      setData(null);
      setYearMonths(null);
    } finally {
      setLoading(false);
    }
  }, [year, month, oq, amp]);

  useEffect(() => {
    // The fetch flips `loading` on entry, which is the point: that state is
    // what drives the spinner.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fetchData();
  }, [fetchData]);

  // epsEmployer is returned by payroll-summary (additive field).
  const t = data?.totals as (PayrollSummaryReport['totals'] & { epsEmployer?: number }) | undefined;
  const eps = t?.epsEmployer ?? 0;

  // PF remitted = employee PF + employer EPF + employer EPS (pfEmployer
  // excludes EPS, which the engine stores in its own column).
  const heads = t
    ? [
        { head: 'Provident Fund', employee: t.pfEmployee, employer: t.pfEmployer + eps },
        { head: 'ESI', employee: t.esiEmployee, employer: t.esiEmployer },
        { head: 'Professional Tax', employee: t.professionalTax, employer: 0 },
        { head: 'TDS', employee: t.tds, employer: 0 },
        { head: 'LWF', employee: t.lwfAmount, employer: 0 },
      ]
    : [];

  const employeeTotal = heads.reduce((s, h) => s + h.employee, 0);
  const employerTotal = heads.reduce((s, h) => s + h.employer, 0);
  const grandTotal = employeeTotal + employerTotal;

  return (
    <div className="space-y-6">
      <FilterScopeNote filters={filters} applies={ALL_FILTERS} />
      <p className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
        {month === 'all' ? `All months · ${year} · payable to authorities` : `${MONTH_NAMES[month - 1]} ${year} · payable to authorities`}
      </p>

      {loading ? (
        <div className="flex min-h-[40vh] items-center justify-center"><Spinner /></div>
      ) : month === 'all' ? (
        !yearMonths?.length ? (
          <Alert tone="danger">{error ?? `No payroll runs in ${year}.`}</Alert>
        ) : (
          <AllMonthsStatutoryView months={yearMonths} year={year} breakdown={breakdown} />
        )
      ) : error || !data || !t ? (
        <Alert tone="danger">{error ?? 'No payroll run for this period.'}</Alert>
      ) : (
        <>
          <HideableKpiRow
            drill={chartDrill('', breakdown.map((e) => ({ ...e, empId: empId(e) })), [{ key: 'empId', label: EMP_ID_LABEL }, { key: 'name', label: 'Employee' }, { key: 'department', label: 'Department' }, { key: 'pf', label: 'PF', format: inrCol, align: 'right' }, { key: 'esi', label: 'ESI', format: inrCol, align: 'right' }, { key: 'professionalTax', label: 'Prof. Tax', format: inrCol, align: 'right' }, { key: 'totalDeductions', label: 'Total Ded.', format: inrCol, align: 'right' }])}
            className="mb-0"
            items={[
              {
                id: 'total',
                label: 'Total Remittance',
                value: inrShort(grandTotal),
                icon: Landmark,
                subtext: `Run #${data.run.id} · ${data.run.status} · calculated lines${data.headcount.hold > 0 ? ` · ${data.headcount.hold} on hold excluded` : ''}`,
              },
              {
                id: 'pf',
                label: 'Provident Fund',
                value: inrShort(t.pfEmployee + t.pfEmployer + eps),
                icon: PiggyBank,
                subtext: `${inrShort(t.pfEmployee)} employee · ${inrShort(t.pfEmployer)} EPF + ${inrShort(eps)} EPS employer`,
              },
              {
                id: 'esi',
                label: 'ESI',
                value: inrShort(t.esiEmployee + t.esiEmployer),
                icon: ShieldPlus,
                subtext: `${inrShort(t.esiEmployee)} employee · ${inrShort(t.esiEmployer)} employer`,
              },
              {
                id: 'tax',
                label: 'PT + TDS',
                value: inrShort(t.professionalTax + t.tds),
                icon: ReceiptIndianRupee,
                subtext: `${inrShort(t.professionalTax)} PT · ${inrShort(t.tds)} TDS`,
              },
            ]}
          />

          <div className="grid gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
            <HideableChartCard
              title="Employee vs Employer Share"
              subtitle="Stacked per statutory head"
              className="mb-0"
              height={300}
            >
              <ReportStackedBarChart
                data={heads}
                xKey="head"
                series={[
                  { key: 'employee', name: 'Employee', color: EMPLOYEE_COLOR },
                  { key: 'employer', name: 'Employer', color: EMPLOYER_COLOR },
                ]}
              />
            </HideableChartCard>

            <HideableChartCard
              title="Share of Total"
              subtitle="Who bears the liability"
              className="mb-0"
              height={300}
            >
              <ReportDonutChart
                data={[
                  { name: 'Employee', value: Math.round(employeeTotal), color: EMPLOYEE_COLOR },
                  { name: 'Employer', value: Math.round(employerTotal), color: EMPLOYER_COLOR },
                ]}
                centerLabel={inrShort(grandTotal)}
                centerSubtext="remittance"
                showBadges={false}
              />
            </HideableChartCard>
          </div>

          <SectionCard
            title="Per-Employee Breakdown"
            actions={
              <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                {breakdown.length} employee{breakdown.length === 1 ? '' : 's'}
              </span>
            }
            flush
          >
            <BreakdownTable rows={breakdown} emptyText="No per-employee lines for this period." />
          </SectionCard>

          <SectionCard title="Statutory Heads">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
                  <th className="px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>Head</th>
                  {['Employee', 'Employer', 'Total'].map((h) => (
                    <th key={h} className="px-3 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-main)]">
                {heads.map((h) => (
                  <tr key={h.head} className="transition-colors hover:bg-[var(--bg-hover)]">
                    <td className="px-3 py-2.5 text-xs" style={{ color: 'var(--text-secondary)' }}>{h.head}</td>
                    <td className="px-3 py-2.5 text-right text-xs tabular-nums" style={{ color: 'var(--text-primary)' }}>{inr(h.employee)}</td>
                    {/* An em dash, not ₹0: these heads have no employer share at all. */}
                    <td className="px-3 py-2.5 text-right text-xs tabular-nums" style={{ color: 'var(--text-primary)' }}>
                      {h.employer > 0 ? inr(h.employer) : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right text-xs font-semibold tabular-nums" style={{ color: 'var(--text-primary)' }}>{inr(h.employee + h.employer)}</td>
                  </tr>
                ))}
                <tr>
                  <td className="px-3 pt-3 text-xs font-bold" style={{ color: 'var(--text-primary)' }}>Total</td>
                  <td className="px-3 pt-3 text-right text-xs font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{inr(employeeTotal)}</td>
                  <td className="px-3 pt-3 text-right text-xs font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{inr(employerTotal)}</td>
                  <td className="px-3 pt-3 text-right text-xs font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{inr(grandTotal)}</td>
                </tr>
              </tbody>
            </table>
          </SectionCard>
        </>
      )}
    </div>
  );
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * "All Months" view — statutory liability summed across every payroll run in
 * the year. The per-employee breakdown reuses salary-bi's documented year
 * mode (`month` omitted), so its PF/ESI/PT/Net columns are yearly sums.
 */
function AllMonthsStatutoryView({ months, year, breakdown }: { months: PayrollMonthSlice[]; year: number; breakdown: BreakdownRow[] }) {
  const pfEe = sumPayrollField(months, 'pfEmployee');
  const pfEr = sumPayrollField(months, 'pfEmployer') + sumPayrollField(months, 'epsEmployer');
  const esiEe = sumPayrollField(months, 'esiEmployee');
  const esiEr = sumPayrollField(months, 'esiEmployer');
  const pt = sumPayrollField(months, 'professionalTax');
  const tds = sumPayrollField(months, 'tds');
  const lwf = sumPayrollField(months, 'lwfAmount');

  const heads = [
    { head: 'Provident Fund', employee: pfEe, employer: pfEr },
    { head: 'ESI', employee: esiEe, employer: esiEr },
    { head: 'Professional Tax', employee: pt, employer: 0 },
    { head: 'TDS', employee: tds, employer: 0 },
    { head: 'LWF', employee: lwf, employer: 0 },
  ];
  const employeeTotal = heads.reduce((s, h) => s + h.employee, 0);
  const employerTotal = heads.reduce((s, h) => s + h.employer, 0);
  const grandTotal = employeeTotal + employerTotal;

  const monthRows = months.map((s) => {
    const t = s.report.totals;
    return {
      label: `${SHORT_MONTHS[s.month - 1]} ${year}`,
      employee:
        Number(t.pfEmployee) + Number(t.esiEmployee) + Number(t.professionalTax) +
        Number(t.tds) + Number(t.lwfAmount),
      employer:
        Number(t.pfEmployer) + Number((t as Record<string, unknown>).epsEmployer ?? 0) + Number(t.esiEmployer),
    };
  });

  return (
    <>
      <HideableKpiRow
        drill={chartDrill('', breakdown.map((e) => ({ ...e, empId: empId(e) })), [{ key: 'empId', label: EMP_ID_LABEL }, { key: 'name', label: 'Employee' }, { key: 'department', label: 'Department' }, { key: 'pf', label: 'PF', format: inrCol, align: 'right' }, { key: 'esi', label: 'ESI', format: inrCol, align: 'right' }, { key: 'professionalTax', label: 'Prof. Tax', format: inrCol, align: 'right' }, { key: 'totalDeductions', label: 'Total Ded.', format: inrCol, align: 'right' }])}
        className="mb-0"
        items={[
          {
            id: 'total',
            label: 'Total Remittance',
            value: inrShort(grandTotal),
            icon: Landmark,
            subtext: `${months.length} payroll run${months.length === 1 ? '' : 's'} in ${year} · calculated lines only`,
          },
          {
            id: 'pf',
            label: 'Provident Fund',
            value: inrShort(pfEe + pfEr),
            icon: PiggyBank,
            subtext: `${inrShort(pfEe)} employee · ${inrShort(pfEr)} employer (EPF + EPS)`,
          },
          {
            id: 'esi',
            label: 'ESI',
            value: inrShort(esiEe + esiEr),
            icon: ShieldPlus,
            subtext: `${inrShort(esiEe)} employee · ${inrShort(esiEr)} employer`,
          },
          {
            id: 'tax',
            label: 'PT + TDS',
            value: inrShort(pt + tds),
            icon: ReceiptIndianRupee,
            subtext: `${inrShort(pt)} PT · ${inrShort(tds)} TDS`,
          },
        ]}
      />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <HideableChartCard
          title="Employee vs Employer Share"
          subtitle={`Stacked per statutory head · ${year}`}
          className="mb-0"
          height={300}
        >
          <ReportStackedBarChart
            data={heads}
            xKey="head"
            series={[
              { key: 'employee', name: 'Employee', color: EMPLOYEE_COLOR },
              { key: 'employer', name: 'Employer', color: EMPLOYER_COLOR },
            ]}
          />
        </HideableChartCard>

        <HideableChartCard
          title="Share of Total"
          subtitle="Who bears the liability · year to date"
          className="mb-0"
          height={300}
        >
          <ReportDonutChart
            data={[
              { name: 'Employee', value: Math.round(employeeTotal), color: EMPLOYEE_COLOR },
              { name: 'Employer', value: Math.round(employerTotal), color: EMPLOYER_COLOR },
            ]}
            centerLabel={inrShort(grandTotal)}
            centerSubtext="remittance"
            showBadges={false}
          />
        </HideableChartCard>
      </div>

      <HideableChartCard
        title="Monthly Remittance"
        subtitle={`Employee + employer share per payroll run · ${year}`}
        className="mb-0"
      >
        <ReportStackedBarChart
          data={monthRows}
          xKey="label"
          series={[
            { key: 'employee', name: 'Employee', color: EMPLOYEE_COLOR },
            { key: 'employer', name: 'Employer', color: EMPLOYER_COLOR },
          ]}
        />
      </HideableChartCard>

      <SectionCard
        title="Per-Employee Breakdown"
        actions={
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
            {breakdown.length} employee{breakdown.length === 1 ? '' : 's'} · yearly sums
          </span>
        }
        flush
      >
        <BreakdownTable rows={breakdown} emptyText="No per-employee lines for this year." />
      </SectionCard>

      <SectionCard title="Statutory Heads">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
              <th className="px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>Head</th>
              {['Employee', 'Employer', 'Total'].map((h) => (
                <th key={h} className="px-3 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-main)]">
            {heads.map((h) => (
              <tr key={h.head} className="transition-colors hover:bg-[var(--bg-hover)]">
                <td className="px-3 py-2.5 text-xs" style={{ color: 'var(--text-secondary)' }}>{h.head}</td>
                <td className="px-3 py-2.5 text-right text-xs tabular-nums" style={{ color: 'var(--text-primary)' }}>{inr(h.employee)}</td>
                <td className="px-3 py-2.5 text-right text-xs tabular-nums" style={{ color: 'var(--text-primary)' }}>
                  {h.employer > 0 ? inr(h.employer) : '—'}
                </td>
                <td className="px-3 py-2.5 text-right text-xs font-semibold tabular-nums" style={{ color: 'var(--text-primary)' }}>{inr(h.employee + h.employer)}</td>
              </tr>
            ))}
            <tr>
              <td className="px-3 pt-3 text-xs font-bold" style={{ color: 'var(--text-primary)' }}>Total</td>
              <td className="px-3 pt-3 text-right text-xs font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{inr(employeeTotal)}</td>
              <td className="px-3 pt-3 text-right text-xs font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{inr(employerTotal)}</td>
              <td className="px-3 pt-3 text-right text-xs font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{inr(grandTotal)}</td>
            </tr>
          </tbody>
        </table>
      </SectionCard>
    </>
  );
}

/**
 * Per-employee breakdown table with its own Department / Designation / Employee
 * Type dropdowns. They narrow only this table — the totals, charts and Statutory
 * Heads above and below stay whole-run, since those are what gets remitted.
 */
function BreakdownTable({ rows, emptyText }: { rows: BreakdownRow[]; emptyText: string }) {
  const dir = useEmployeeDirectory();
  const filterDefs = useMemo(
    () => [BREAKDOWN_DEPT_DEF, ...orgFilterDefs<BreakdownRow>(dir, (e) => dir.byCode.get(e.employeeCode), ['designation', 'employeeType'])],
    [dir],
  );
  const f = useTableFilters(rows, filterDefs);

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 px-3 py-2">
        {f.controls}
        {f.activeCount > 0 && (
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>{f.filtered.length} of {rows.length}</span>
        )}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
              {[EMP_ID_LABEL, 'Employee', 'Department', 'Earnings', 'PF', 'ESI', 'Prof. Tax', 'Total Ded.', 'Net'].map((h, i) => (
                <th
                  key={h}
                  className={`px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wider ${i >= 3 ? 'text-right' : 'text-left'}`}
                  style={{ color: 'var(--text-muted)' }}
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-main)]">
            {f.filtered.map((e) => (
              <tr key={e.employeeCode + e.name} className="transition-colors hover:bg-[var(--bg-hover)]">
                <td className="px-3 py-2.5 font-mono text-xs" style={{ color: 'var(--text-secondary)' }}>{empId(e)}</td>
                <td className="px-3 py-2.5 text-xs" style={{ color: 'var(--text-primary)' }}>{e.name}</td>
                <td className="px-3 py-2.5 text-xs" style={{ color: 'var(--text-secondary)' }}>{e.department}</td>
                <td className="px-3 py-2.5 text-right text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>{inr(e.earnings ?? e.gross)}</td>
                <td className="px-3 py-2.5 text-right text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>{inr(e.pf)}</td>
                <td className="px-3 py-2.5 text-right text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>{inr(e.esi)}</td>
                <td className="px-3 py-2.5 text-right text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>{inr(e.professionalTax)}</td>
                <td className="px-3 py-2.5 text-right text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>{inr(e.totalDeductions)}</td>
                <td className="px-3 py-2.5 text-right text-xs font-semibold tabular-nums" style={{ color: 'var(--text-primary)' }}>{inr(e.net)}</td>
              </tr>
            ))}
            {f.filtered.length === 0 && (
              <tr>
                <td colSpan={9} className="py-10 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
                  {rows.length === 0 ? emptyText : 'No employees match these filters.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
