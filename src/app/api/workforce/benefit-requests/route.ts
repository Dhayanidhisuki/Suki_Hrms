/**
 * GET /api/workforce/benefit-requests
 *   HR queue for Approvals → Benefit Requests (flow BENEFIT_REQUEST).
 *   ?status=PENDING|APPROVED|REJECTED|ALL (default ALL — the page filters
 *   client-side with status tabs and shows live counts).
 *   Company-scoped via getCompanyId. Callers: company admin, or anyone
 *   holding the flow's HR permission (workforce.leave.approve, same as the
 *   other HR-decided workforce flows).
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { checkBenefitRequestApprover } from '@/lib/benefitRequests';

const STATUSES = ['PENDING', 'APPROVED', 'REJECTED'] as const;

export async function GET(request: NextRequest) {
  const permErr = await checkBenefitRequestApprover(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const status = (request.nextUrl.searchParams.get('status') ?? 'ALL').toUpperCase();
  if (status !== 'ALL' && !(STATUSES as readonly string[]).includes(status)) {
    return NextResponse.json({ error: 'status must be one of: PENDING, APPROVED, REJECTED, ALL' }, { status: 400 });
  }

  const rows = await prisma.benefitRequest.findMany({
    where: {
      companyId: scope.companyId,
      ...(status === 'ALL' ? {} : { status }),
      employee: { deletedAt: null },
    },
    select: {
      id: true,
      reason: true,
      status: true,
      requestedAt: true,
      decidedAt: true,
      decisionRemarks: true,
      decidedBy: { select: { email: true, employee: { select: { firstName: true, lastName: true } } } },
      employee: {
        select: {
          id: true,
          employeeCode: true,
          oldEmployeeCode: true,
          firstName: true,
          lastName: true,
          jobInfos: {
            where: { effectiveTo: null },
            orderBy: { id: 'desc' },
            take: 1,
            select: { department: { select: { name: true } }, employeeType: { select: { name: true } } },
          },
        },
      },
      benefitRate: {
        select: {
          id: true,
          code: true,
          name: true,
          amount: true,
          calcMode: true,
          costPerUnit: true,
          unitLabel: true,
          employeeType: { select: { name: true } },
        },
      },
    },
    // Pending first (oldest pending at the top so nothing waits unnoticed),
    // then decided ones newest first.
    orderBy: [{ status: 'desc' }, { requestedAt: 'asc' }],
  });

  const data = rows.map((r) => {
    const job = r.employee.jobInfos[0];
    const decider = r.decidedBy
      ? r.decidedBy.employee
        ? `${r.decidedBy.employee.firstName} ${r.decidedBy.employee.lastName}`.trim()
        : r.decidedBy.email
      : null;
    return {
      id: r.id,
      employeeId: r.employee.id,
      employeeCode: r.employee.employeeCode,
      oldEmployeeCode: r.employee.oldEmployeeCode,
      employeeName: `${r.employee.firstName} ${r.employee.lastName}`.trim(),
      department: job?.department?.name ?? null,
      employeeType: job?.employeeType?.name ?? null,
      benefitRateId: r.benefitRate.id,
      code: r.benefitRate.code,
      name: r.benefitRate.name,
      amount: Number(r.benefitRate.amount),
      calcMode: r.benefitRate.calcMode,
      costPerUnit: r.benefitRate.costPerUnit === null ? null : Number(r.benefitRate.costPerUnit),
      unitLabel: r.benefitRate.unitLabel,
      rateEmployeeType: r.benefitRate.employeeType?.name ?? null,
      reason: r.reason,
      status: r.status,
      requestedAt: r.requestedAt,
      decidedAt: r.decidedAt,
      decidedBy: decider,
      decisionRemarks: r.decisionRemarks,
    };
  });

  // Decided rows come back pending-first by the orderBy above; flip the
  // decided block so the newest decision is first.
  const pending = data.filter((d) => d.status === 'PENDING');
  const decided = data.filter((d) => d.status !== 'PENDING').sort((a, b) => (b.decidedAt?.getTime() ?? 0) - (a.decidedAt?.getTime() ?? 0));

  return NextResponse.json({ data: [...pending, ...decided] });
}
