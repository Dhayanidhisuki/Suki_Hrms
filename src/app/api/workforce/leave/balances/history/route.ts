/**
 * GET /api/workforce/leave/balances/history?employeeId=
 *
 * One employee's LeaveBalance across every year on record — the "all old
 * years" half of the 360° employee view on Leave Entry. The single-year
 * GET in ../route.ts stays as-is for the Entitlements tab's edit flow.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId, findEmployeeInCompany } from '@/lib/companyScope';

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'workforce.leave.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { searchParams } = new URL(request.url);
  const employeeId = Number(searchParams.get('employeeId'));
  if (!employeeId) return NextResponse.json({ error: 'employeeId is required' }, { status: 400 });
  if (!(await findEmployeeInCompany(employeeId, scope.companyId))) {
    return NextResponse.json({ error: 'Employee not found' }, { status: 404 });
  }

  const rows = await prisma.leaveBalance.findMany({
    where: { employeeId },
    include: { leaveMaster: { select: { code: true, name: true } } },
    orderBy: [{ year: 'desc' }, { leaveMaster: { name: 'asc' } }],
  });

  return NextResponse.json({
    data: rows.map((r) => ({
      year: r.year,
      leaveMasterId: r.leaveMasterId,
      code: r.leaveMaster.code,
      name: r.leaveMaster.name,
      openingBalance: Number(r.openingBalance),
      accrued: Number(r.accrued),
      availed: Number(r.availed),
      adjusted: Number(r.adjusted),
      closingBalance: Number(r.closingBalance),
    })),
  });
}
