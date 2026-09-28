/**
 * GET /api/compliance/form-15?year=
 *   Leave with Wages register (Factories Act Form 15) — per employee ×
 *   leave type: opening, accrued, availed, encashed, closing balance for a
 *   leave year. Data is the existing LeaveBalance rows.
 */

import { NextRequest, NextResponse } from 'next/server';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { prisma } from '@/lib/prisma';

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'workforce.leave.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { searchParams } = new URL(request.url);
  const year = Number(searchParams.get('year')) || new Date().getUTCFullYear();

  const balances = await prisma.leaveBalance.findMany({
    where: { year, employee: { companyId: scope.companyId, deletedAt: null } },
    include: {
      employee: { select: { employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true, status: true } },
      leaveMaster: { select: { code: true, name: true } },
    },
    orderBy: { employee: { employeeCode: 'asc' } },
  });

  return NextResponse.json({
    year,
    data: balances.map((b) => ({
      id: b.id,
      employeeCode: b.employee.oldEmployeeCode ?? b.employee.employeeCode,
      employeeName: `${b.employee.firstName} ${b.employee.lastName}`.trim(),
      leaveType: b.leaveMaster ? `${b.leaveMaster.name} (${b.leaveMaster.code})` : null,
      opening: Number(b.openingBalance),
      carryForwardIn: Number(b.carryForwardIn),
      accrued: Number(b.accrued),
      availed: Number(b.availed),
      encashed: Number(b.encashed),
      lapsed: Number(b.lapsed),
      closing: Number(b.closingBalance),
    })),
  });
}
