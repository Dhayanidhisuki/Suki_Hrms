/**
 * GET /api/payroll/double-machine/approvals?tab=pending|hold|history[&year=&month=]
 *
 * The approver's view of Double Machine & Other Incentives:
 *   pending — rows submitted for approval, with per-row totals and whether the
 *             caller may approve them (maker–checker)
 *   history — recently approved, held or returned rows
 * Needs payroll.dm.approve (the approver permission).
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { displayName } from '@/lib/displayName';
import { approverConflict } from '@/lib/payroll/doubleMachineWorkflow';

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'payroll.dm.approve');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const q = request.nextUrl.searchParams;
  const tab = q.get('tab') === 'history' ? 'history' : q.get('tab') === 'hold' ? 'hold' : 'pending';
  const year = parseInt(q.get('year') ?? '') || null;
  const month = parseInt(q.get('month') ?? '') || null;
  const userId = Number(request.headers.get('x-user-id')) || null;
  const exempt = request.headers.get('x-role-code') === 'company-admin';

  const where = {
    companyId: scope.companyId,
    employee: { deletedAt: null },
    ...(year ? { year } : {}),
    ...(month ? { month } : {}),
    ...(tab === 'pending'
      ? { status: 'submitted' }
      : tab === 'hold'
      ? { status: 'hold' }
      : { OR: [{ status: { in: ['complete', 'hold'] } }, { rejectionReason: { not: null } }] }),
  };

  const rows = await prisma.doubleMachineIncentive.findMany({
    where,
    orderBy: tab !== 'history' ? [{ year: 'asc' }, { month: 'asc' }, { id: 'asc' }] : [{ updatedAt: 'desc' }],
    take: tab !== 'history' ? 1000 : 150,
    include: {
      employee: {
        select: {
          id: true, employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true,
          jobInfos: { where: { effectiveTo: null }, take: 1, select: { department: { select: { name: true } } } },
        },
      },
    },
  });

  const userIds = [...new Set(rows.flatMap((r) => [r.submittedByUserId, r.approvedByUserId, r.updatedByUserId]).filter((n): n is number => !!n))];
  const users = userIds.length
    ? await prisma.user.findMany({
        where: { id: { in: userIds } },
        select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } },
      })
    : [];
  const nameOf = new Map(users.map((u) => [u.id, u.employee ? `${u.employee.firstName} ${u.employee.lastName}`.trim() : u.email]));

  const data = rows.map((r) => {
    const amounts = {
      doubleMachine: Number(r.doubleMachine),
      attendanceBonus: Number(r.attendanceBonus),
      shiftIncentive: Number(r.shiftIncentive),
      otWeeklyInc: Number(r.otWeeklyInc),
      employeeR: Number(r.employeeR),
    };
    return {
      id: r.id,
      year: r.year,
      month: r.month,
      status: r.status,
      employeeCode: r.employee.oldEmployeeCode?.trim() || r.employee.employeeCode,
      employeeName: displayName(r.employee),
      department: r.employee.jobInfos[0]?.department?.name ?? null,
      ...amounts,
      total: Object.values(amounts).reduce((s, n) => s + n, 0),
      remarks: r.remarks,
      reason: r.rejectionReason,
      submittedBy: r.submittedByUserId ? nameOf.get(r.submittedByUserId) ?? null : null,
      submittedAt: r.submittedAt,
      approvedBy: r.approvedByUserId ? nameOf.get(r.approvedByUserId) ?? null : null,
      approvedAt: r.approvedAt,
      updatedBy: r.updatedByUserId ? nameOf.get(r.updatedByUserId) ?? null : null,
      updatedAt: r.updatedAt,
      // Why this caller can't approve the row, or null when they can.
      blockedReason: tab !== 'history' ? approverConflict(r, userId, exempt) : null,
    };
  });

  return NextResponse.json({ data });
}
