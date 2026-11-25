/**
 * GET /api/reports/payroll/pt-slab?runId=X[&format=csv]
 *
 * PT Slab Report (KUN "Professional Tax Slab Report" format): employees
 * grouped by the professional-tax amount deducted — slab amount, employee
 * count, gross on which PT was computed, and the employees in each group.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { arrangeSheet, screenTablesFrom } from '@/lib/reportExportOrder';
import { empId } from '@/lib/employeeId';

const PAYABLE = ['OK', 'PROCESSED', 'PAID'];

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'payroll.processing.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { searchParams } = new URL(request.url);
  const runId = parseInt(searchParams.get('runId') ?? '0');
  const format = searchParams.get('format');
  if (!runId) return NextResponse.json({ error: 'runId is required' }, { status: 400 });

  const run = await prisma.payrollRun.findFirst({ where: { id: runId, companyId: scope.companyId } });
  if (!run) return NextResponse.json({ error: 'Payroll run not found' }, { status: 404 });

  const lines = await prisma.payrollLine.findMany({
    where: { payrollRunId: runId, status: { in: PAYABLE } },
    include: {
      employee: { select: { employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true } },
    },
    orderBy: { employeeId: 'asc' },
  });

  const groups = new Map<number, { count: number; gross: number; employees: Array<{ code: string; name: string; gross: number }> }>();
  for (const l of lines) {
    const pt = Number(l.professionalTax);
    const key = Math.round(pt * 100) / 100;
    const g = groups.get(key) ?? { count: 0, gross: 0, employees: [] };
    g.count += 1;
    g.gross += Number(l.grossEarnings);
    g.employees.push({
      code: empId(l.employee),
      name: `${l.employee.firstName} ${l.employee.lastName}`.trim(),
      gross: Number(l.grossEarnings),
    });
    groups.set(key, g);
  }

  const rows = [...groups.entries()].sort((a, b) => a[0] - b[0]).map(([pt, g], i) => ({
    id: i,
    ptAmount: pt,
    count: g.count,
    totalGross: Math.round(g.gross * 100) / 100,
    employees: g.employees.sort((a, b) => a.code.localeCompare(b.code)),
  }));

  if (format === 'csv') {
    const head = ['PT Deducted', 'No. of Employees', 'Total Gross'];
    const body: (string | number)[][] = rows.map((r) => [r.ptAmount, r.count, r.totalGross]);
    const totalRow: (string | number)[] = ['TOTAL', lines.length, Math.round(lines.reduce((s, l) => s + Number(l.grossEarnings), 0) * 100) / 100];
    // Same column order / hidden columns as the table on screen (?cols=), TOTAL row
    // included; unchanged without it.
    const out = arrangeSheet({ header: head, rows: body, totalRow }, screenTablesFrom(searchParams), { table: 'PT Slabs' });
    return new NextResponse([out.header.join(','), ...[...out.rows, out.totalRow ?? []].map((r) => r.join(','))].join('\n'), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="pt_slab_${run.year}_${run.month}.csv"`,
        'X-Export-Count': String(rows.length),
      },
    });
  }

  return NextResponse.json({
    run: { id: run.id, year: run.year, month: run.month },
    rows,
    total: { count: lines.length, ptCollected: Math.round(lines.reduce((s, l) => s + Number(l.professionalTax), 0) * 100) / 100 },
  });
}
