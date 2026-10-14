/**
 * GET /api/payroll/pms/approvals?tab=pending|hold|history
 *
 * The approver's view of Performance Incentive (PMS) amounts:
 *   pending — amounts HR has sent for approval, waiting for the Admin
 *   history — recently approved, held or returned rows
 * Needs payroll.pms.approve.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { displayName } from '@/lib/displayName';

// Waiting for the Admin: HR has sent it for approval.
const PENDING = ['pending_admin'];

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'payroll.pms.approve');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const tabParam = request.nextUrl.searchParams.get('tab');
  const tab = tabParam === 'history' ? 'history' : tabParam === 'hold' ? 'hold' : 'pending';
  const userId = Number(request.headers.get('x-user-id')) || null;
  const exempt = request.headers.get('x-role-code') === 'company-admin';

  const rows = await prisma.pmsIncentive.findMany({
    where: {
      employee: { companyId: scope.companyId, deletedAt: null },
      status: tab === 'pending' ? { in: PENDING } : tab === 'hold' ? 'rejected' : { in: ['approved', 'finalized', 'rejected', 'returned'] },
    },
    orderBy: tab !== 'history' ? [{ year: 'asc' }, { month: 'asc' }, { id: 'asc' }] : [{ updatedAt: 'desc' }],
    take: tab !== 'history' ? 1000 : 150,
    include: {
      employee: {
        select: {
          employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true,
          jobInfos: { where: { effectiveTo: null }, take: 1, select: { department: { select: { name: true } } } },
        },
      },
    },
  });

  const ids = [...new Set(rows.flatMap((r) => [r.managerActionByUserId, r.hrActionByUserId]).filter((n): n is number => !!n))];
  const users = ids.length
    ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } } })
    : [];
  const nameOf = new Map(users.map((u) => [u.id, u.employee ? `${u.employee.firstName} ${u.employee.lastName}`.trim() : u.email]));

  const data = rows.map((r) => ({
    id: r.id,
    year: r.year,
    month: r.month,
    financialYear: r.financialYear,
    status: r.status,
    employeeCode: r.employee.oldEmployeeCode?.trim() || r.employee.employeeCode,
    employeeName: displayName(r.employee),
    department: r.employee.jobInfos[0]?.department?.name ?? null,
    companyPercent: Number(r.companyPercent),
    individualPercent: Number(r.managerPercent),
    totalPercent: Number(r.totalPercent),
    presentDays: Number(r.presentDays),
    monthDays: r.monthDays,
    // incentiveEarn is what payroll actually credits.
    amount: Number(r.incentiveEarn) || Number(r.overallAmount) || 0,
    remarks: r.remarks,
    reason: r.rejectionReason,
    // Entered by HR / the reporting manager, then sent by HR (recorded as hrAction while pending).
    enteredBy: r.managerActionByUserId ? nameOf.get(r.managerActionByUserId) ?? null : null,
    enteredAt: r.managerActionAt,
    sentBy: r.status === 'pending_admin' && r.hrActionByUserId ? nameOf.get(r.hrActionByUserId) ?? null : null,
    sentAt: r.status === 'pending_admin' ? r.hrActionAt : null,
    decidedBy: r.hrActionByUserId ? nameOf.get(r.hrActionByUserId) ?? null : null,
    decidedAt: r.hrActionAt,
    blockedReason: null,
  }));

  return NextResponse.json({ data });
}
