/**
 * POST /api/workforce/benefit-requests/[id]/decision
 *   Body: { action: 'APPROVED' | 'REJECTED', remarks?: string }
 *   HR's decision on a benefit request (flow BENEFIT_REQUEST).
 *
 *   APPROVED — in ONE transaction: the request is marked approved and the
 *   employee's EmployeeBenefit row for that component is created, or
 *   re-activated if HR had removed it earlier (unique on
 *   employeeId + benefitRateId). ESS → My Benefits lists it immediately.
 *   REJECTED — remarks are required and recorded; nothing else changes.
 *
 *   Either way the employee is told through the ESS notification helper
 *   (event BENEFIT_APPROVED / BENEFIT_REJECTED).
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { checkBenefitRequestApprover } from '@/lib/benefitRequests';
import { notifyEssRequest } from '@/lib/ess/notifyRequest';
import { refuseSelfApproval } from '@/lib/selfApproval';

const bodySchema = z
  .object({
    action: z.enum(['APPROVED', 'REJECTED']),
    remarks: z.string().trim().max(500, 'Remarks are too long').optional(),
  })
  .refine((b) => b.action !== 'REJECTED' || (b.remarks?.length ?? 0) > 0, {
    message: 'Remarks are required when rejecting',
    path: ['remarks'],
  });

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkBenefitRequestApprover(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const userId = Number(request.headers.get('x-user-id'));

  const { id } = await params;
  const requestId = Number(id);
  if (!Number.isInteger(requestId) || requestId <= 0) {
    return NextResponse.json({ error: 'Invalid request id' }, { status: 400 });
  }

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }
  const { action } = parsed.data;
  const remarks = parsed.data.remarks || null;

  const row = await prisma.benefitRequest.findFirst({
    where: { id: requestId, companyId: scope.companyId },
    select: {
      id: true,
      status: true,
      employeeId: true,
      benefitRateId: true,
      benefitRate: { select: { name: true, isActive: true } },
    },
  });
  if (!row) return NextResponse.json({ error: 'Benefit request not found' }, { status: 404 });
  if (row.status !== 'PENDING') {
    return NextResponse.json({ error: `This request is already ${row.status.toLowerCase()}` }, { status: 409 });
  }
  // Security audit 2026-11-07 (A4): no self-approval.
  const selfErr = await refuseSelfApproval(request, row.employeeId);
  if (selfErr) return selfErr;
  if (action === 'APPROVED' && !row.benefitRate.isActive) {
    return NextResponse.json({ error: `${row.benefitRate.name} is no longer an active component — reject the request instead` }, { status: 422 });
  }

  const now = new Date();
  const updated = await prisma.$transaction(async (tx) => {
    // Guard against two approvers deciding the same row at once: only the
    // first update that still sees PENDING wins.
    const changed = await tx.benefitRequest.updateMany({
      where: { id: row.id, status: 'PENDING' },
      data: { status: action, decidedAt: now, decidedByUserId: userId || null, decisionRemarks: remarks },
    });
    if (changed.count === 0) return null;

    if (action === 'APPROVED') {
      await tx.employeeBenefit.upsert({
        where: { employeeId_benefitRateId: { employeeId: row.employeeId, benefitRateId: row.benefitRateId } },
        create: { employeeId: row.employeeId, benefitRateId: row.benefitRateId, isActive: true },
        update: { isActive: true },
      });
    }

    return tx.benefitRequest.findUnique({
      where: { id: row.id },
      select: { id: true, status: true, decidedAt: true, decisionRemarks: true },
    });
  });
  if (!updated) {
    return NextResponse.json({ error: 'This request was decided by someone else a moment ago' }, { status: 409 });
  }

  // Fire-and-forget: a notification failure never undoes the decision.
  void notifyEssRequest({
    companyId: scope.companyId,
    kind: 'BENEFIT',
    action,
    employeeId: row.employeeId,
    requestId: row.id,
    period: row.benefitRate.name,
    reason: remarks ?? undefined,
    linkPath: '/ess/benefits',
  });

  return NextResponse.json({
    message: action === 'APPROVED' ? `Approved — enrolled in ${row.benefitRate.name}` : `Rejected — ${row.benefitRate.name}`,
    data: updated,
  });
}
