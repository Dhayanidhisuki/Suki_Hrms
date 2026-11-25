import type { StageTotal } from './payroll/salaryMonths';

/**
 * Response of GET /api/reports/payroll-summary.
 *
 * Shared by the Salary Cost and Statutory Summary dashboards, which are two
 * readings of the same payroll run rather than two separate aggregations.
 */
export interface PayrollSummaryReport {
  run: { id: number; year: number; month: number; status: string };
  headcount: { total: number; ok: number; hold: number };
  totals: {
    grossEarnings: number;
    otAmount: number;
    otherEarnings: number;
    pfEmployee: number;
    pfEmployer: number;
    esiEmployee: number;
    esiEmployer: number;
    professionalTax: number;
    tds: number;
    otherDeductions: number;
    lomAmount: number;
    lwfAmount: number;
    healthInsurance: number;
    licAmount: number;
    netSalary: number;
  };
  byDepartment: Array<{ department: string; count: number; gross: number; net: number }>;
  stages: StageTotal[];
  holdReasons: Array<{ employeeCode: string; name: string; holdReason: string | null }>;
}

export const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** ₹ in Indian short scale — what an Indian payroll reader expects. */
export function inrShort(n: number) {
  if (n >= 1e7) return `₹${(n / 1e7).toFixed(2)} Cr`;
  if (n >= 1e5) return `₹${(n / 1e5).toFixed(2)} L`;
  return `₹${Math.round(n).toLocaleString('en-IN')}`;
}

export function inr(n: number) {
  return `₹${Math.round(n).toLocaleString('en-IN')}`;
}

/** One payroll-summary response for one month that actually has a run. */
export interface PayrollMonthSlice {
  month: number;
  report: PayrollSummaryReport;
}

/**
 * "All months" view for the payroll dashboards: payroll-summary is strictly
 * per-run, so the year view fetches all twelve months in parallel and drops
 * the ones that 404 (no payroll run that month). Kept client-side on purpose —
 * the endpoint itself is unchanged.
 */
export async function fetchPayrollYear(year: number, extraQuery = ''): Promise<PayrollMonthSlice[]> {
  const settled = await Promise.all(
    MONTH_NAMES.map((_, i) =>
      fetch(`/api/reports/payroll-summary?year=${year}&month=${i + 1}${extraQuery ? `&${extraQuery}` : ''}`)
        .then(async (r) => (r.ok ? ({ month: i + 1, report: (await r.json()) as PayrollSummaryReport }) : null))
        .catch(() => null)
    )
  );
  return settled.filter((s): s is PayrollMonthSlice => s !== null);
}

/** Sum a numeric field of report.totals across the year's monthly slices
 *  (epsEmployer is returned by the endpoint but isn't on the shared type, so
 *  the key is read loosely). */
export function sumPayrollField(months: PayrollMonthSlice[], key: string): number {
  return months.reduce((s, m) => s + (Number((m.report.totals as Record<string, unknown>)[key]) || 0), 0);
}
