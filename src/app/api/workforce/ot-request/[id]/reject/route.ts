/**
 * POST /api/workforce/ot-request/[id]/reject  { rejectionReason }
 *
 * Whoever holds the request's step in Masters > Approval Chain may reject it
 * (src/lib/otFlow.ts); with no flow set it waits. Rejecting at any step ends
 * the request (status=rejected) — no DailyAttendance write ever happens on a
 * rejected request.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { decideChainReject } from '@/lib/approvalChainEngine';
import { alignWaitingOtClaims, NO_OT_FLOW_MESSAGE } from '@/lib/otFlow';
import { otRequestRejectSchema } from '@/lib/validations/workforce';
import { notifyEssRequest, formatPeriod } from '@/lib/ess/notifyRequest';
import { getCompanyId } from '@/lib/companyScope';
import { refuseSelfApproval } from '@/lib/selfApproval';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
  }

  const parsed = otRequestRejectSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  const { id } = await params;
  const requestId = Number(id);
  // Security audit 2026-11-07 (A3): company-scoped lookup.
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const record = await prisma.oTRequest.findFirst({ where: { id: requestId, employee: { companyId: scope.companyId } } });
  if (!record) {
    return NextResponse.json({ error: 'OT request not found' }, { status: 404 });
  }

  // Security audit 2026-11-07 (A4): no self-approval.
  const selfErr = await refuseSelfApproval(request, record.employeeId);
  if (selfErr) return selfErr;

  const notPending = () => NextResponse.json({ error: `Request is already ${record.status} — nothing to reject` }, { status: 409 });
  if (!record.status.startsWith('pending')) return notPending();
  if ((await alignWaitingOtClaims(scope.companyId, [record.id])).length === 0) {
    return NextResponse.json({ error: NO_OT_FLOW_MESSAGE }, { status: 409 });
  }
  const queued = await prisma.oTRequest.findUniqueOrThrow({ where: { id: record.id }, select: { approvalStage: true, status: true } });
  const step = await decideChainReject(scope.companyId, 'OT', { currentStage: queued.approvalStage, status: queued.status }, { request, userId, subjectEmployeeId: record.employeeId, hrPermission: 'workforce.ot.approve', managerLevel: 'l1' as const });
  if (step.kind === 'legacy') return notPending();
  if (step.kind === 'forbidden') return NextResponse.json({ error: step.message }, { status: 403 });

  const updated = await prisma.oTRequest.update({
    where: { id: requestId },
    data: {
      status: 'rejected',
      ...(step.managerStage
        ? { managerActionByUserId: userId, managerActionAt: new Date(), managerRejectionReason: parsed.data.rejectionReason }
        : { hrActionByUserId: userId, hrActionAt: new Date(), hrRejectionReason: parsed.data.rejectionReason }),
    },
  });

  await notifyEssRequest({
    kind: 'OT',
    action: 'REJECTED',
    employeeId: record.employeeId,
    requestId,
    period: formatPeriod(record.date),
    reason: parsed.data.rejectionReason,
    linkPath: `/ess/ot-request?open=${requestId}`,
  });

  return NextResponse.json(updated);
}
