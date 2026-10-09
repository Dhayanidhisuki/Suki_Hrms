/**
 * GET /api/workforce/leave/balances/overview?year=
 *
 * All-employee leave overview for the Leave Entry page: one row per active
 * employee, one column per overridable leave type, plus comp-off and what's
 * still pending approval. Read-only — the per-employee PATCH in
 * ../route.ts is still where HR changes an entitlement.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';

const OVERRIDABLE = { isActive: true, deletedAt: null, isPaid: true, code: { not: 'COMPOFF' } } as const;

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'workforce.leave.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { searchParams } = new URL(request.url);
  const year = Number(searchParams.get('year')) || new Date().getUTCFullYear();
  const employeeScope = { companyId: scope.companyId, isActive: true, deletedAt: null } as const;

  const [employees, leaveTypes, balances, compOff, pending] = await Promise.all([
    prisma.employee.findMany({
      where: employeeScope,
      select: { id: true, oldEmployeeCode: true, firstName: true, lastName: true },
      orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
    }),
    prisma.leaveMaster.findMany({ where: OVERRIDABLE, orderBy: { name: 'asc' }, select: { id: true, code: true, name: true } }),
    prisma.leaveBalance.findMany({
      where: { year, employee: employeeScope },
      select: { employeeId: true, leaveMasterId: true, closingBalance: true },
    }),
    prisma.compOffBalance.findMany({ where: { employee: employeeScope }, select: { employeeId: true, balance: true } }),
    prisma.leaveApplication.groupBy({
      by: ['employeeId'],
      where: {
        employee: employeeScope,
        status: { in: ['pending_manager', 'pending_hr'] },
        fromDate: { gte: new Date(Date.UTC(year, 0, 1)), lt: new Date(Date.UTC(year + 1, 0, 1)) },
      },
      _sum: { numberOfDays: true },
    }),
  ]);

  const compOffByEmployee = new Map(compOff.map((c) => [c.employeeId, Number(c.balance)]));
  const pendingByEmployee = new Map(pending.map((p) => [p.employeeId, Number(p._sum.numberOfDays ?? 0)]));
  const balanceByEmployee = new Map<number, Map<number, number>>();
  for (const b of balances) {
    if (!balanceByEmployee.has(b.employeeId)) balanceByEmployee.set(b.employeeId, new Map());
    balanceByEmployee.get(b.employeeId)!.set(b.leaveMasterId, Number(b.closingBalance));
  }

  const data = employees.map((e) => {
    const byType = balanceByEmployee.get(e.id);
    const balancesByMasterId: Record<number, number> = {};
    for (const t of leaveTypes) balancesByMasterId[t.id] = byType?.get(t.id) ?? 0;
    return {
      employeeId: e.id,
      employeeCode: e.oldEmployeeCode,
      firstName: e.firstName,
      lastName: e.lastName,
      balances: balancesByMasterId,
      compOffBalance: compOffByEmployee.get(e.id) ?? 0,
      pendingDays: pendingByEmployee.get(e.id) ?? 0,
    };
  });

  return NextResponse.json({ data, leaveTypes, year });
}
