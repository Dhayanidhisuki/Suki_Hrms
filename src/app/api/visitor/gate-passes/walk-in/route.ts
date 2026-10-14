/**
 * POST /api/visitor/gate-passes/walk-in — Security registers a visitor who
 * arrived without a pass.
 *
 * Needs only visitor.gate.checkin (what the Security roles hold), never the
 * general create right, and always makes a walk-in:
 *   - company setting "Allow emergency walk-in" OFF → PENDING_APPROVAL; HR
 *     approves before the visitor can be checked in.
 *   - ON → APPROVED straight away; Security checks the visitor in at once.
 * A gate login registers it for its own gate; the Security Lead picks one.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { checkVisitorPermission } from '@/lib/rbac-visitor';
import { getCompanyId } from '@/lib/companyScope';
import { generateGatePassNo, generateQrToken } from '@/lib/visitor-helpers';
import { logVisitorAudit } from '@/lib/visitor-audit';
import { notifyVisitorEvent } from '@/lib/visitor-notifications';
import { notifyVisitorPass } from '@/lib/ess/notifyVisitorPass';
import { loadVisitorGateConfig } from '@/lib/visitorConfig';
import { findActiveGate, getGateScope } from '@/lib/visitor-gate';
import { purposeProblem } from '@/lib/visitor-purpose';

const WALK_IN_HOURS = 8;

const schema = z.object({
  visitorName: z.string().trim().min(1).max(100),
  mobileNo: z.string().regex(/^\d{10}$/, 'Mobile number must be 10 digits'),
  email: z.preprocess((v) => (v === '' ? undefined : v), z.string().email().max(200).optional()),
  visitorTypeValue: z.string().min(1).max(100),
  partyName: z.string().max(200).optional().or(z.literal('')),
  purposeValue: z.string().min(1).max(100),
  personToMeetId: z.coerce.number().int().positive(),
  noOfPersons: z.coerce.number().int().min(1).max(100).default(1),
  walkInReason: z.string().trim().min(3, 'Give the reason for the walk-in').max(500),
  gateId: z.preprocess((v) => (v === '' || v == null ? undefined : v), z.coerce.number().int().positive().optional()),
});

export async function POST(request: NextRequest) {
  const permErr = await checkVisitorPermission(request, 'checkin');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { companyId } = scope;
  const userId = Number(request.headers.get('x-user-id')) || null;

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return NextResponse.json({ error: first?.message ?? 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }
  const data = parsed.data;

  const purposeErr = await purposeProblem(companyId, data.visitorTypeValue, data.purposeValue);
  if (purposeErr) return NextResponse.json({ error: purposeErr }, { status: 400 });

  const gateScope = await getGateScope(request, companyId);
  if (gateScope.kind === 'unassigned') {
    return NextResponse.json({ error: 'No gate is assigned to this login — ask the admin to set one' }, { status: 403 });
  }
  const gate = await findActiveGate(companyId, gateScope.kind === 'gate' ? gateScope.gateId : data.gateId);
  if (!gate) return NextResponse.json({ error: 'Select the gate for this walk-in' }, { status: 400 });

  const host = await prisma.employee.findFirst({
    where: { id: data.personToMeetId, companyId, deletedAt: null },
    select: { id: true, firstName: true, lastName: true, user: { select: { email: true } } },
  });
  if (!host) return NextResponse.json({ error: 'Person to meet not found' }, { status: 400 });

  // Same safeguards as a normal pass: watchlist, and no double registration.
  const watchHit = await prisma.visitorWatchlist.findFirst({
    where: { companyId, isActive: true, deletedAt: null, mobileNo: data.mobileNo },
    select: { reason: true },
  });
  if (watchHit) return NextResponse.json({ error: `Visitor is on the watchlist — ${watchHit.reason}` }, { status: 403 });

  const now = new Date();
  const today = new Date(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`);
  const duplicate = await prisma.visitorGatePass.findFirst({
    where: { companyId, deletedAt: null, mobileNo: data.mobileNo, visitDate: today, status: { in: ['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'CHECKED_IN'] } },
    select: { gatePassNo: true, status: true },
  });
  if (duplicate) {
    return NextResponse.json({ error: `This visitor already has an active pass today (${duplicate.gatePassNo}, ${duplicate.status.replace(/_/g, ' ').toLowerCase()})` }, { status: 409 });
  }

  const cfg = await loadVisitorGateConfig(companyId);
  const emergency = cfg.allowEmergencyWalkIn;

  const pass = await prisma.$transaction(async (tx) => {
    const gatePassNo = await generateGatePassNo(tx, companyId, data.visitorTypeValue);
    return tx.visitorGatePass.create({
      data: {
        companyId,
        gatePassNo,
        passType: 'GATE_PASS',
        status: emergency ? 'APPROVED' : 'PENDING_APPROVAL',
        visitorName: data.visitorName,
        mobileNo: data.mobileNo,
        email: data.email ?? null,
        visitorTypeValue: data.visitorTypeValue,
        partyName: data.partyName || null,
        purposeValue: data.purposeValue,
        personToMeetId: host.id,
        noOfPersons: data.noOfPersons,
        gateId: gate.id,
        visitDate: today,
        validFrom: now,
        validTo: new Date(now.getTime() + WALK_IN_HOURS * 60 * 60 * 1000),
        qrToken: generateQrToken(),
        qrValidMinutes: cfg.defaultQrValidMinutes,
        qrMaxScans: cfg.defaultQrMaxScans,
        isWalkIn: true,
        walkInReason: data.walkInReason,
        ...(emergency ? { approvedAt: now, approvalComments: 'Emergency walk-in admitted by Security' } : {}),
        createdBy: userId,
        updatedBy: userId,
      },
    });
  });

  logVisitorAudit(companyId, 'VISITOR', pass.id, 'WALK_IN_CREATED', userId, `Walk-in at ${gate.name}: ${data.walkInReason}`);

  const hostName = `${host.firstName} ${host.lastName}`.trim();
  if (emergency) {
    notifyVisitorEvent({
      companyId,
      event: 'VISITOR_APPROVED',
      recipients: host.user?.email ? [{ channel: 'IN_APP' as const, address: host.user.email }] : [],
      subject: `Emergency walk-in admitted — ${pass.gatePassNo}`,
      body: `Walk-in visitor ${pass.visitorName} was admitted at ${gate.name} under the emergency exception. Reason: ${data.walkInReason}`,
      visitorGatePassId: pass.id,
    });
    await notifyVisitorPass({ companyId, action: 'APPROVED', pass, hostName });
  } else {
    notifyVisitorEvent({
      companyId,
      event: 'VISITOR_SUBMITTED',
      recipients: host.user?.email ? [{ channel: 'IN_APP' as const, address: host.user.email }] : [],
      body: `Walk-in visitor ${pass.visitorName} at ${gate.name} needs approval. Reason: ${data.walkInReason}`,
      visitorGatePassId: pass.id,
    });
    await notifyVisitorPass({ companyId, action: 'SUBMITTED', pass, hostName });
  }

  return NextResponse.json(
    { id: pass.id, gatePassNo: pass.gatePassNo, status: pass.status, qrToken: pass.qrToken, gateName: gate.name, emergency },
    { status: 201 }
  );
}
