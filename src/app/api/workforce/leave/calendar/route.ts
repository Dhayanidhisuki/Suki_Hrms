/**
 * GET /api/workforce/leave/calendar?employeeId=
 *
 * Every DailyAttendance day one employee's leave has ever written — Leave,
 * LOP and HalfDay rows linked to a LeaveApplication, across every month on
 * record. The month-by-month half of the 360° employee view on Leave Entry;
 * the UI groups this flat list by year-month itself.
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

  const rows = await prisma.dailyAttendance.findMany({
    where: { employeeId, leaveApplicationId: { not: null } },
    select: {
      date: true,
      status: true,
      leaveDayKind: true,
      leaveApplicationId: true,
      leaveApplication: { select: { leaveMaster: { select: { code: true, name: true } } } },
    },
    orderBy: { date: 'desc' },
  });

  return NextResponse.json({
    data: rows.map((r) => ({
      date: r.date.toISOString().slice(0, 10),
      status: r.status,
      kind: r.leaveDayKind,
      leaveApplicationId: r.leaveApplicationId,
      leaveTypeCode: r.leaveApplication?.leaveMaster.code ?? null,
      leaveTypeName: r.leaveApplication?.leaveMaster.name ?? null,
    })),
  });
}
