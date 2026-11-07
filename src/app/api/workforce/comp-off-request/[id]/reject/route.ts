/**
 * POST /api/workforce/comp-off-request/[id]/reject
 *   — reject a comp-off request. Body: { rejectionReason? }
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { decideChainReject } from '@/lib/approvalChainEngine';
import { notifyEssRequest, formatPeriod } from '@/lib/ess/notifyRequest';
import { refuseSelfApproval } from '@/lib/selfApproval';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
  }
  // Checked after the record is loaded: Masters > Approval Chain may name someone else.
  const permErr = await checkSpecificPermission(request, 'workforce.leave.approve');
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { id } = await params;
  const reqId = Number(id);
  const req = await prisma.compOffRequest.findUnique({
    where: { id: reqId },
    include: { employee: { select: { companyId: true } } },
  });
  if (!req) {
    return NextResponse.json({ error: 'Request not found' }, { status: 404 });
  }
  if (req.employee.companyId !== scope.companyId) {
    return NextResponse.json({ error: 'Not in your company' }, { status: 403 });
  }
  if (req.status !== 'pending') {
    return NextResponse.json({ error: `Request is already ${req.status}` }, { status: 409 });
  }

  // Security audit 2026-11-07 (A4): no self-approval.
  const selfErr = await refuseSelfApproval(request, req.employeeId);
  if (selfErr) return selfErr;

  // Masters > Approval Chain: whoever holds the current stage may reject.
  const rej = await decideChainReject(scope.companyId, 'COMP_OFF', { currentStage: req.approvalStage, status: 'pending_hr' }, { request, userId, subjectEmployeeId: req.employeeId, hrPermission: 'workforce.leave.approve', managerLevel: 'any' });
  if (rej.kind === 'forbidden') return NextResponse.json({ error: rej.message }, { status: 403 });
  if (rej.kind === 'legacy' && permErr) return permErr;

  const body = await request.json().catch(() => null);
  const rejectionReason = body?.rejectionReason ?? null;

  const updated = await prisma.compOffRequest.update({
    where: { id: reqId },
    data: {
      status: 'rejected',
      rejectionReason,
      rejectedByUserId: userId,
      rejectedAt: new Date(),
    },
  });

  await notifyEssRequest({
    companyId: scope.companyId,
    kind: 'COMP_OFF',
    action: 'REJECTED',
    employeeId: req.employeeId,
    requestId: reqId,
    period: formatPeriod(req.requestedDate),
    reason: req.reason ?? undefined,
    linkPath: `/ess/comp-off?open=${reqId}`,
  });

  return NextResponse.json(updated);
}
