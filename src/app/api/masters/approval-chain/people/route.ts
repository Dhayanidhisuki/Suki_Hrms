/**
 * GET /api/masters/approval-chain/people
 *   Roles and the people holding each role, for the Approver dropdowns on
 *   Masters > Approval Chain Configuration. A login is shown by its linked
 *   employee's name and code when it has one, otherwise by its email.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { empId } from '@/lib/employeeId';

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'masters.definition.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const [roles, users] = await Promise.all([
    prisma.role.findMany({
      where: { companyId: scope.companyId, deletedAt: null, isActive: true },
      select: { id: true, code: true, name: true },
      orderBy: { name: 'asc' },
    }),
    prisma.user.findMany({
      where: { companyId: scope.companyId, deletedAt: null, isActive: true, roleId: { not: null } },
      select: {
        id: true,
        email: true,
        roleId: true,
        employee: { select: { employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true } },
      },
      orderBy: { email: 'asc' },
    }),
  ]);

  return NextResponse.json({
    // Gate security logins never approve anything.
    roles: roles.filter((r) => r.code !== 'security' && r.code !== 'security-lead'),
    people: users.map((u) => ({
      userId: u.id,
      roleId: u.roleId,
      label: u.employee ? `${u.employee.firstName} ${u.employee.lastName}`.trim() : u.email,
      code: u.employee ? empId(u.employee) || null : null,
      email: u.email,
    })),
  });
}
