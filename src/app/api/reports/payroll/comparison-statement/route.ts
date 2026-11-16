/**
 * GET /api/reports/payroll/comparison-statement?financialYear=2026[&format=csv]
 *
 * Comparison Statement (KUN "Comparision-statement" format): month-wise
 * rows across the financial year (Apr → Mar) — employee count, earned
 * gross, net, incentive — each with the month-over-month difference.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { arrangeTable, screenTablesFrom } from '@/lib/reportExportOrder';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';

const PAYABLE = ['OK', 'PROCESSED', 'PAID'];
const FY_MONTHS = [4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3];
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'payroll.processing.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { searchParams } = new URL(request.url);
  const fy = parseInt(searchParams.get('financialYear') ?? '0') || new Date().getUTCFullYear();
  const format = searchParams.get('format');

  const fyMonths = FY_MONTHS.map((m) => ({ year: m >= 4 ? fy : fy + 1, month: m }));
  const runs = await prisma.payrollRun.findMany({
    // Only finalised runs (approved onwards) — a CALCULATED/draft run is not
    // final pay and must not be reported as such.
    where: { companyId: scope.companyId, status: { in: ['APPROVED', 'LOCKED', 'POSTED'] }, OR: fyMonths },
    select: { id: true, year: true, month: true },
  });

  const monthAgg = new Map<string, { employees: number; gross: number; net: number; incentive: number }>();
  for (const id of runs.map((r) => r.id)) {
    const lines = await prisma.payrollLine.findMany({
      where: { payrollRunId: id, status: { in: PAYABLE } },
      select: { grossEarnings: true, netSalary: true, otAmount: true, otIncentiveAmount: true, performanceIncentive: true },
    });
    const agg = lines.reduce(
      (a, l) => ({
        employees: a.employees + 1,
        gross: a.gross + Number(l.grossEarnings),
        net: a.net + Number(l.netSalary),
        incentive: a.incentive + Number(l.otAmount) + Number(l.otIncentiveAmount) + Number(l.performanceIncentive),
      }),
      { employees: 0, gross: 0, net: 0, incentive: 0 }
    );
    const run = runs.find((r) => r.id === id)!;
    monthAgg.set(`${run.year}-${run.month}`, agg);
  }

  const rows: Array<{ id: number; label: string; employees: number | null; gross: number | null; net: number | null; incentive: number | null; diffEmployees: number | null; diffGross: number | null; diffNet: number | null; diffIncentive: number | null }> = [];
  let prev: { employees: number; gross: number; net: number; incentive: number } | null = null;
  fyMonths.forEach(({ year, month }, i) => {
    const agg = monthAgg.get(`${year}-${month}`);
    rows.push({
      id: i,
      label: `${MONTH_NAMES[month - 1]} ${year}`,
      employees: agg?.employees ?? null,
      gross: agg ? Math.round(agg.gross * 100) / 100 : null,
      net: agg ? Math.round(agg.net * 100) / 100 : null,
      incentive: agg ? Math.round(agg.incentive * 100) / 100 : null,
      diffEmployees: agg && prev ? agg.employees - prev.employees : null,
      diffGross: agg && prev ? Math.round((agg.gross - prev.gross) * 100) / 100 : null,
      diffNet: agg && prev ? Math.round((agg.net - prev.net) * 100) / 100 : null,
      diffIncentive: agg && prev ? Math.round((agg.incentive - prev.incentive) * 100) / 100 : null,
    });
    if (agg) prev = agg;
  });

  const totals = [...monthAgg.values()].reduce(
    (t, a) => ({ employees: t.employees + a.employees, gross: t.gross + a.gross, net: t.net + a.net, incentive: t.incentive + a.incentive }),
    { employees: 0, gross: 0, net: 0, incentive: 0 }
  );

  if (format === 'csv') {
    const head = ['Month', 'No. of Employees', 'Er. Gross Salary', 'Net Salary', 'Incentive', 'Diff. Employees', 'Diff. Gross', 'Diff. Net', 'Diff. Incentive'];
    // Same column order / hidden columns as the table on screen (?cols=); unchanged without it.
    const out = arrangeTable(head, rows.map((r) => [r.label, r.employees ?? '', r.gross ?? '', r.net ?? '', r.incentive ?? '', r.diffEmployees ?? '', r.diffGross ?? '', r.diffNet ?? '', r.diffIncentive ?? '']),
      screenTablesFrom(searchParams), { aliases: { 'No. of Employees': 'Employees', 'Diff. Employees': 'Diff. Emp.' } });
    return new NextResponse([out.headers.join(','), ...out.rows.map((r) => r.join(','))].join('\n'), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="comparison_statement_fy${fy}.csv"`,
        'X-Export-Count': String(rows.length),
      },
    });
  }

  return NextResponse.json({ financialYear: fy, runs: runs.length, rows, totals });
}
