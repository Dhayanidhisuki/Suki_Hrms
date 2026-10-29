/**
 * GET /api/payroll/leave-encashment/requests?status=SUBMITTED&page=&limit=
 *   HR-side queue of employee LeaveEncashmentRequests — the counterpart to
 *   the employee self-service submit on /api/workforce/my-leave-encashment.
 *   Decisions happen on the decide route (approve → APPROVED → queue →
 *   QUEUED_FOR_PAYROLL; reject → REJECTED).
 */

import { NextRequest, NextResponse } from 'next/server';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { prisma } from '@/lib/prisma';

const OPEN_STATUSES = ['SUBMITTED', 'APPROVED', 'QUEUED_FOR_PAYROLL'];
const ALL_STATUSES = [...OPEN_STATUSES, 'PAID', 'REJECTED', 'CANCELLED', 'LAPSED_ON_EXIT', 'DRAFT'];

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'payroll.processing.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { searchParams } = new URL(request.url);
  const status = searchParams.get('status');
  const page = Math.max(1, Number(searchParams.get('page')) || 1);
  const limit = Math.min(200, Math.max(1, Number(searchParams.get('limit')) || 50));

  const where = {
    companyId: scope.companyId,
    ...(status && status !== 'all'
      ? { status: status === 'open' ? { in: OPEN_STATUSES } : { in: [status] } }
      : {}),
    ...(status && !ALL_STATUSES.includes(status) && status !== 'open' && status !== 'all'
      ? { status: { in: [] as string[] } }
      : {}),
  };

  const [total, rows] = await Promise.all([
    prisma.leaveEncashmentRequest.count({ where }),
    prisma.leaveEncashmentRequest.findMany({
      where,
      orderBy: { requestedAt: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    }),
  ]);

  // The model carries scalar FKs only — resolve names in a second pass.
  const empIds = [...new Set(rows.map((r) => r.employeeId))];
  const lmIds = [...new Set(rows.map((r) => r.leaveMasterId))];
  const [emps, lms] = await Promise.all([
    prisma.employee.findMany({ where: { id: { in: empIds } }, select: { id: true, employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true } }),
    prisma.leaveMaster.findMany({ where: { id: { in: lmIds } }, select: { id: true, code: true, name: true } }),
  ]);
  const empById = new Map(emps.map((e) => [e.id, e]));
  const lmById = new Map(lms.map((l) => [l.id, l]));

  return NextResponse.json({
    data: rows.map((r) => {
      const emp = empById.get(r.employeeId);
      const lm = lmById.get(r.leaveMasterId);
      return {
      id: r.id,
      employeeId: r.employeeId,
      employeeCode: emp?.employeeCode ?? null,
      oldEmployeeCode: emp?.oldEmployeeCode ?? null,
      employeeName: emp ? `${emp.firstName} ${emp.lastName}`.trim() : null,
      leaveType: lm ? `${lm.name} (${lm.code})` : null,
      leaveYear: r.leaveYear,
      daysRequested: Number(r.daysRequested),
      daysApproved: r.daysApproved !== null ? Number(r.daysApproved) : null,
      estimatedAmount: r.estimatedAmount !== null ? Number(r.estimatedAmount) : null,
      finalAmount: r.finalAmount !== null ? Number(r.finalAmount) : null,
      status: r.status,
      payrollRunId: r.payrollRunId,
      requestedAt: r.requestedAt,
      decidedAt: r.decidedAt,
      remark: r.remark,
      };
    }),
    total,
    page,
    limit,
  });
}
