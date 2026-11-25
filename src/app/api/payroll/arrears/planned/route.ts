/**
 * GET /api/payroll/arrears/planned?year=&month=
 *
 * How many arrears planned for this payroll month (or an earlier one) are still
 * not applied — the reminder on Salary Processing.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'payroll.processing.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { searchParams } = new URL(request.url);
  const year = Number(searchParams.get('year'));
  const month = Number(searchParams.get('month'));
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    return NextResponse.json({ error: 'year and month are required' }, { status: 400 });
  }

  const rows = await prisma.salaryArrear.findMany({
    where: {
      companyId: scope.companyId,
      status: 'CALCULATED',
      salaryRevisionRequest: {
        OR: [{ plannedArrearYear: { lt: year } }, { plannedArrearYear: year, plannedArrearMonth: { lte: month } }],
      },
    },
    select: { netArrearTotal: true },
  });

  return NextResponse.json({ count: rows.length, total: rows.reduce((s, r) => s + Number(r.netArrearTotal), 0) });
}
