import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkVisitorPermission } from '@/lib/rbac-visitor';
import { getCompanyId } from '@/lib/companyScope';
import { resolveOwnEmployeeId } from '@/lib/reportingManager';
import { notifyVisitorEvent } from '@/lib/visitor-notifications';
import { logVisitorAudit } from '@/lib/visitor-audit';

/**
 * POST /api/visitor/gate-passes/[id]/return — send the request back to the
 * requester for correction (BRD §3: "approve, reject, or return with
 * comments"). Only a PENDING_APPROVAL pass can be returned; the requester
 * edits and resubmits. Host / assigned approver act without the grant.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const passId = Number(id);
  if (isNaN(passId)) return NextResponse.json({ error: 'Invalid id' }, { status: 400 });

  const pass = await prisma.visitorGatePass.findFirst({
    where: { id: passId, companyId: scope.companyId, deletedAt: null },
    include: { personToMeet: { select: { firstName: true, lastName: true, user: { select: { email: true } } } } },
  });
  if (!pass) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const ownEmployeeId = await resolveOwnEmployeeId(Number(request.headers.get('x-user-id')));
  const isHost = ownEmployeeId != null && ownEmployeeId === pass.personToMeetId;
  const isAssignedApprover = ownEmployeeId != null && ownEmployeeId === pass.pendingApproverEmpId;
  if (!isHost && !isAssignedApprover) {
    const permErr = await checkVisitorPermission(request, 'approve');
    if (permErr) return permErr;
  }
  if (pass.status !== 'PENDING_APPROVAL') {
    return NextResponse.json({ error: 'Only PENDING_APPROVAL requests can be returned' }, { status: 400 });
  }

  const body = await request.json().catch(() => ({}));
  const reason = body?.reason ? String(body.reason) : null;
  if (!reason) return NextResponse.json({ error: 'Return reason is required' }, { status: 400 });

  const userId = Number(request.headers.get('x-user-id')) || null;
  const updated = await prisma.visitorGatePass.update({
    where: { id: pass.id },
    data: { status: 'RETURNED', returnReason: reason, updatedBy: userId },
  });

  const requester = pass.createdBy ? await prisma.user.findUnique({ where: { id: pass.createdBy }, select: { email: true } }) : null;
  notifyVisitorEvent({
    companyId: scope.companyId,
    event: 'VISITOR_REJECTED', // same channel slot; body says returned
    recipients: requester?.email ? [{ channel: 'IN_APP', address: requester.email }] : [],
    subject: `Visitor request ${updated.gatePassNo} returned for correction`,
    body: `Visitor ${updated.visitorName}'s request was returned: ${reason}. Please correct and resubmit.`,
    visitorGatePassId: updated.id,
  });
  logVisitorAudit(scope.companyId, 'VISITOR', updated.id, 'RETURNED', userId, `Returned: ${reason}`);

  return NextResponse.json(updated);
}
