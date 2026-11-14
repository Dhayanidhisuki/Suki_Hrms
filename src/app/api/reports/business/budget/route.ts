/**
 * GET /api/reports/business/budget?financialYear=2026&format=csv
 *
 * Business > Budget Report — the company-level budget trend across a
 * financial year (Apr→Mar): total department budget (DepartmentBudget) vs
 * the actual salary cost that month's payroll booked (gross + employer
 * PF/ESI/LWF — the same "true cost" basis as Finance > Budget Comparison,
 * which is the per-department single-month cut of the same data).
 * Variance = actual − budget, positive = over budget.
 * Read-only — powers Reports > Business > Budget Report.
 */

import { NextRequest, NextResponse } from 'next/server';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { prisma } from '@/lib/prisma';

const PAYABLE = ['OK', 'PROCESSED', 'PAID'];
const MONTH_NAME = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function csvResponse(filename: string, head: string[], rows: (string | number | null)[][]) {
  const body = rows.map((r) => r.map((v) => (typeof v === 'string' && v.includes(',') ? `"${v}"` : (v ?? ''))).join(','));
  return new NextResponse([head.join(','), ...body].join('\n'), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'X-Export-Count': String(rows.length),
    },
  });
}

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'payroll.processing.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { searchParams } = new URL(request.url);
  const fy = Number(searchParams.get('financialYear')) || new Date().getUTCFullYear();
  const format = searchParams.get('format');

  const fyMonths = [4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3].map((m) => ({ year: m >= 4 ? fy : fy + 1, month: m }));

  const [budgets, lines] = await Promise.all([
    prisma.departmentBudget.findMany({
      where: {
        companyId: scope.companyId,
        OR: fyMonths.map(({ year, month }) => ({ year, month })),
      },
      select: { year: true, month: true, amount: true },
    }),
    prisma.payrollLine.findMany({
      where: {
        status: { in: PAYABLE },
        payrollRun: {
          companyId: scope.companyId,
          // Finalised runs only — a CALCULATED draft is not actual spend.
          status: { in: ['APPROVED', 'LOCKED', 'POSTED'] },
          OR: fyMonths.map(({ year, month }) => ({ year, month })),
        },
      },
      select: {
        employeeId: true,
        grossEarnings: true,
        pfEmployer: true,
        esiEmployer: true,
        otherEarningsTotal: true,
        epsEmployer: true,
        payrollRun: { select: { year: true, month: true } },
      },
    }),
  ]);

  const budgetByMonth = new Map<string, number>();
  for (const b of budgets) {
    const key = `${b.year}-${b.month}`;
    budgetByMonth.set(key, (budgetByMonth.get(key) ?? 0) + Number(b.amount));
  }

  const actualByMonth = new Map<string, { cost: number; employees: Set<number> }>();
  for (const l of lines) {
    const key = `${l.payrollRun.year}-${l.payrollRun.month}`;
    const a = actualByMonth.get(key) ?? { cost: 0, employees: new Set<number>() };
    // Employer cost = everything paid to the employee (gross + allowances/OT)
    // + employer PF (EPF + EPS pension) + employer ESI — same as Salary
    // Overhead and the Salary JV. lwfAmount is the employee's own deduction.
    a.cost += Number(l.grossEarnings) + Number(l.otherEarningsTotal) + Number(l.pfEmployer) + Number(l.epsEmployer) + Number(l.esiEmployer);
    a.employees.add(l.employeeId);
    actualByMonth.set(key, a);
  }

  const months = fyMonths.map(({ year, month }, i) => {
    const key = `${year}-${month}`;
    const budget = budgetByMonth.get(key) ?? null;
    const actual = Math.round((actualByMonth.get(key)?.cost ?? 0) * 100) / 100;
    const headcount = actualByMonth.get(key)?.employees.size ?? 0;
    const variance = budget !== null ? Math.round((actual - budget) * 100) / 100 : null;
    const variancePct = budget ? Math.round(((variance as number) / budget) * 10000) / 100 : null;
    return {
      id: i,
      label: `${MONTH_NAME[month - 1]} ${year}`,
      headcount,
      budget,
      actual,
      variance,
      variancePct,
    };
  });

  // Variance compares like with like: the budget against the actual cost of
  // the months that have a budget. Adding months with no budget to the actual
  // (e.g. 2 budgeted months vs 5 months of spend) made the total meaningless.
  const grand = months.reduce(
    (t, m) => ({
      budget: t.budget + (m.budget ?? 0),
      actual: t.actual + m.actual,
      budgetedActual: t.budgetedActual + (m.budget !== null ? m.actual : 0),
    }),
    { budget: 0, actual: 0, budgetedActual: 0 }
  );
  const grandVariance = Math.round((grand.budgetedActual - grand.budget) * 100) / 100;
  const grandVariancePct = grand.budget ? Math.round((grandVariance / grand.budget) * 10000) / 100 : null;

  if (format === 'csv') {
    const body = months.map((m) => [
      m.label, m.headcount, m.budget ?? '', m.actual.toFixed(2),
      m.variance === null ? '' : m.variance.toFixed(2), m.variancePct === null ? '' : m.variancePct,
    ] as (string | number | null)[]);
    // Headcount is a per-month figure — summing it across months means nothing.
    body.push(['TOTAL (all months)', '', '', grand.actual.toFixed(2), '', '']);
    body.push(['TOTAL (budgeted months)', '', grand.budget ? grand.budget.toFixed(2) : '', grand.budgetedActual.toFixed(2), grand.budget ? grandVariance.toFixed(2) : '', grandVariancePct ?? '']);
    return csvResponse(`budget-report-FY${fy}.csv`, ['Month', 'Headcount', 'Budget', 'Actual Cost', 'Variance', 'Variance %'], body);
  }

  return NextResponse.json({
    financialYear: fy,
    months,
    grand: {
      budget: Math.round(grand.budget * 100) / 100,
      actual: Math.round(grand.actual * 100) / 100,
      budgetedActual: Math.round(grand.budgetedActual * 100) / 100,
      variance: grandVariance,
      variancePct: grandVariancePct,
    },
  });
}
