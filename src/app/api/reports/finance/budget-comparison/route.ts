/**
 * GET /api/reports/finance/budget-comparison?runId=&format=csv
 *
 * Overall HRMS Budget Comparison — per department: the budgeted monthly
 * salary cost (DepartmentBudget for the run's year/month) vs the actual
 * cost booked by the run: gross + other earnings (allowances/OT/incentives)
 * + employer PF (EPF + EPS) + employer ESI — the same "true cost" basis as
 * the Salary Overhead report and Business → Budget. Employee LWF is the
 * employee's own deduction, not a company cost. Variance = actual − budget,
 * positive = over budget.
 */

import { NextRequest, NextResponse } from 'next/server';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { prisma } from '@/lib/prisma';
import { arrangeTable, screenTablesFrom, type ArrangeOptions, type ScreenTable } from '@/lib/reportExportOrder';

const PAYABLE = ['OK', 'PROCESSED', 'PAID'];

/**
 * `screen` (from ?cols=) puts the file's columns in the order the user arranged
 * the table on screen, minus hidden ones; [] (no ?cols=) leaves the file as is.
 * The TOTAL row is reordered with the same column order as the data.
 */
function csvResponse(filename: string, head0: string[], rows0: (string | number | null)[][], screen: ScreenTable[] = [], opts?: ArrangeOptions) {
  const { headers: head, rows } = arrangeTable(head0, rows0, screen, opts);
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
  const runId = Number(searchParams.get('runId'));
  const format = searchParams.get('format');
  if (!runId) return NextResponse.json({ error: 'runId is required' }, { status: 400 });

  const run = await prisma.payrollRun.findFirst({ where: { id: runId, companyId: scope.companyId } });
  if (!run) return NextResponse.json({ error: 'Payroll run not found' }, { status: 404 });
  const month = `${run.year}-${String(run.month).padStart(2, '0')}`;

  const [lines, budgets] = await Promise.all([
    prisma.payrollLine.findMany({
      where: { payrollRunId: run.id, status: { in: PAYABLE } },
      select: {
        grossEarnings: true, otherEarningsTotal: true, pfEmployer: true, epsEmployer: true, esiEmployer: true, employeeId: true,
        employee: { select: { jobInfos: { where: { effectiveTo: null }, take: 1, select: { department: { select: { id: true, name: true } } } } } },
      },
    }),
    prisma.departmentBudget.findMany({ where: { companyId: scope.companyId, year: run.year, month: run.month }, include: { department: { select: { name: true } } } }),
  ]);

  interface Agg { dept: string; headcount: number; gross: number; totalCost: number; employees: Set<number> }
  const byDept = new Map<string, Agg>();
  for (const l of lines) {
    const dept = l.employee.jobInfos[0]?.department?.name ?? '— Unassigned —';
    const a = byDept.get(dept) ?? { dept, headcount: 0, gross: 0, totalCost: 0, employees: new Set<number>() };
    a.gross += Number(l.grossEarnings);
    a.totalCost += Number(l.grossEarnings) + Number(l.otherEarningsTotal)
      + Number(l.pfEmployer) + Number(l.epsEmployer) + Number(l.esiEmployer);
    a.employees.add(l.employeeId);
    a.headcount = a.employees.size;
    byDept.set(dept, a);
  }
  for (const b of budgets) {
    const dept = b.department?.name ?? `Dept ${b.departmentId}`;
    if (!byDept.has(dept)) byDept.set(dept, { dept, headcount: 0, gross: 0, totalCost: 0, employees: new Set<number>() });
  }

  const budgetByDept = new Map(budgets.map((b) => [b.department?.name ?? `Dept ${b.departmentId}`, Number(b.amount)]));
  const rows = [...byDept.values()].sort((a, b) => a.dept.localeCompare(b.dept)).map((a, i) => {
    const budget = budgetByDept.get(a.dept) ?? null;
    const actual = Math.round(a.totalCost * 100) / 100;
    const variance = budget !== null ? Math.round((actual - budget) * 100) / 100 : null;
    const variancePct = budget ? Math.round((variance! / budget) * 10000) / 100 : null;
    return { id: i, department: a.dept, headcount: a.headcount, budget, actual, variance, variancePct };
  });
  const grand = rows.reduce(
    (t, r) => ({ budget: t.budget + (r.budget ?? 0), actual: t.actual + r.actual }),
    { budget: 0, actual: 0 },
  );
  const grandVariance = Math.round((grand.actual - grand.budget) * 100) / 100;
  const grandVariancePct = grand.budget ? Math.round((grandVariance / grand.budget) * 10000) / 100 : null;

  if (format === 'csv') {
    const body = rows.map((r) => [
      r.department, r.headcount, r.budget ?? '', r.actual.toFixed(2),
      r.variance === null ? '' : r.variance.toFixed(2), r.variancePct === null ? '' : r.variancePct,
    ] as (string | number | null)[]);
    body.push(['TOTAL', rows.reduce((s, r) => s + r.headcount, 0), grand.budget ? grand.budget.toFixed(2) : '', grand.actual.toFixed(2), grandVariance.toFixed(2), grandVariancePct ?? '']);
    return csvResponse(`budget-comparison-${month}.csv`, ['Department', 'Headcount', 'Budget', 'Actual Cost', 'Variance', 'Variance %'], body, screenTablesFrom(searchParams));
  }

  return NextResponse.json({
    run: { id: run.id, year: run.year, month: run.month, status: run.status },
    rows,
    grand: { budget: Math.round(grand.budget * 100) / 100, actual: Math.round(grand.actual * 100) / 100, variance: grandVariance, variancePct: grandVariancePct },
  });
}
