import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkVisitorPermission } from '@/lib/rbac-visitor';
import { getCompanyId } from '@/lib/companyScope';
import { notifyVisitorEvent } from '@/lib/visitor-notifications';
import { logVisitorAudit } from '@/lib/visitor-audit';
import { z } from 'zod';

/**
 * POST /api/visitor/gate-passes/[id]/extend-request — Security raises this at
 * the desk when a scanned QR has expired. It flags the pass and notifies the
 * ORIGINAL approver (approvedBy) — the same person who approved the visit
 * decides whether the QR lives longer.
 */
const schema = z.object({
  minutes: z.coerce.number().int().min(15).max(43200).default(120),
});

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const permErr = await checkVisitorPermission(request, 'checkin');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const passId = Number(id);
  if (isNaN(passId)) return NextResponse.json({ error: 'Invalid id' }, { status: 400 });

  const parsed = schema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });

  const pass = await prisma.visitorGatePass.findFirst({
    where: { id: passId, companyId: scope.companyId, deletedAt: null },
    select: {
      id: true, gatePassNo: true, visitorName: true, status: true,
      approvedBy: true, qrExtensionPending: true,
      personToMeet: { select: { firstName: true, lastName: true, user: { select: { email: true } } } },
    },
  });
  if (!pass) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (pass.status !== 'APPROVED' && pass.status !== 'CHECKED_IN') {
    return NextResponse.json({ error: `Pass status is ${pass.status}; extension applies only to live passes` }, { status: 400 });
  }
  if (pass.qrExtensionPending) {
    return NextResponse.json({ error: 'An extension request is already pending on this pass' }, { status: 400 });
  }

  const userId = Number(request.headers.get('x-user-id')) || null;
  const updated = await prisma.visitorGatePass.update({
    where: { id: pass.id },
    data: {
      qrExtensionPending: true,
      qrExtensionMinutes: parsed.data.minutes,
      qrExtensionRequestedAt: new Date(),
      qrExtensionRequestedBy: userId,
      updatedBy: userId,
    },
  });

  // Notify the original approver — they approved the visit, they own the
  // extension decision. approvedBy is a User id, so resolve its email.
  const approver = pass.approvedBy
    ? await prisma.user.findUnique({ where: { id: pass.approvedBy }, select: { email: true } })
    : null;
  const fallback = pass.personToMeet?.user?.email ?? null;
  const to = approver?.email ?? fallback;

  if (to) {
    notifyVisitorEvent({
      companyId: scope.companyId,
      event: 'VISITOR_QR_EXTENSION',
      recipients: [{ channel: 'IN_APP' as const, address: to }],
      subject: `QR extension requested — ${pass.gatePassNo}`,
      body: `Security requested a ${parsed.data.minutes}-minute QR extension for visitor ${pass.visitorName}. Approve it from the visitor pass list.`,
      visitorGatePassId: pass.id,
    });
  }

  logVisitorAudit(scope.companyId, 'VISITOR', pass.id, 'QR_EXTENSION_REQUESTED', userId, `+${parsed.data.minutes} min requested`);

  return NextResponse.json(updated);
}
