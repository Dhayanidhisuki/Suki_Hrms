import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkVisitorPermission } from '@/lib/rbac-visitor';
import { getCompanyId } from '@/lib/companyScope';
import { notifyVisitorEvent } from '@/lib/visitor-notifications';
import { logVisitorAudit } from '@/lib/visitor-audit';
import { z } from 'zod';

/**
 * POST /api/visitor/gate-passes/[id]/extend-approve — the ORIGINAL approver
 * (approvedBy on the pass) grants a pending QR extension. qrValidMinutes is
 * simply widened, so verify/check-in/check-out pick it up with no special
 * casing. Body: { minutes?: number, approve?: boolean } — approve:false
 * declines and clears the pending flag.
 */
const schema = z.object({
  minutes: z.coerce.number().int().min(15).max(43200).optional(),
  approve: z.boolean().optional().default(true),
});

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const passId = Number(id);
  if (isNaN(passId)) return NextResponse.json({ error: 'Invalid id' }, { status: 400 });

  const pass = await prisma.visitorGatePass.findFirst({
    where: { id: passId, companyId: scope.companyId, deletedAt: null },
    select: {
      id: true, gatePassNo: true, visitorName: true, approvedBy: true,
      qrExtensionPending: true, qrExtensionMinutes: true, qrExtensionRequestedBy: true,
      qrValidMinutes: true, email: true, validTo: true,
    },
  });
  if (!pass) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (!pass.qrExtensionPending) {
    return NextResponse.json({ error: 'No extension request pending on this pass' }, { status: 400 });
  }

  // "Same person who approved first" owns this — fall back to the
  // visitor.gate.approve grant so an HR admin can cover an absent approver.
  const userId = Number(request.headers.get('x-user-id')) || null;
  if (userId !== pass.approvedBy) {
    const permErr = await checkVisitorPermission(request, 'approve');
    if (permErr) return permErr;
  }

  const parsed = schema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });

  const grantMinutes = parsed.data.minutes ?? pass.qrExtensionMinutes ?? 120;
  const updated = await prisma.visitorGatePass.update({
    where: { id: pass.id },
    data: parsed.data.approve
      ? {
          qrExtensionPending: false,
          qrValidMinutes: pass.qrValidMinutes + grantMinutes,
          // Extend the visit window too — a late checkout scans inside the
          // new validTo + grace instead of staying blocked after approval.
          validTo: new Date(pass.validTo.getTime() + grantMinutes * 60 * 1000),
          updatedBy: userId,
        }
      : {
          qrExtensionPending: false,
          updatedBy: userId,
        },
  });

  // Tell the desk requester their extension was granted/declined.
  const requester = pass.qrExtensionRequestedBy
    ? await prisma.user.findUnique({ where: { id: pass.qrExtensionRequestedBy }, select: { email: true } })
    : null;
  if (requester?.email) {
    notifyVisitorEvent({
      companyId: scope.companyId,
      event: 'VISITOR_QR_EXTENSION',
      recipients: [{ channel: 'IN_APP' as const, address: requester.email }],
      subject: `QR extension ${parsed.data.approve ? 'approved' : 'declined'} — ${pass.gatePassNo}`,
      body: parsed.data.approve
        ? `The QR for visitor ${pass.visitorName} now lives ${grantMinutes} minutes longer.`
        : `The QR extension for visitor ${pass.visitorName} was declined.`,
      visitorGatePassId: pass.id,
    });
  }

  logVisitorAudit(
    scope.companyId, 'VISITOR', pass.id,
    parsed.data.approve ? 'QR_EXTENSION_APPROVED' : 'QR_EXTENSION_DECLINED',
    userId, parsed.data.approve ? `+${grantMinutes} min` : 'declined',
  );

  return NextResponse.json(updated);
}
