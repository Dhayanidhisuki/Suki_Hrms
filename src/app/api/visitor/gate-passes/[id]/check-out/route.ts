import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkVisitorPermission } from '@/lib/rbac-visitor';
import { getCompanyId } from '@/lib/companyScope';
import { notifyVisitorEvent } from '@/lib/visitor-notifications';
import { logVisitorAudit } from '@/lib/visitor-audit';
import { gateMismatch, gateNameMap, getGateScope } from '@/lib/visitor-gate';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const permErr = await checkVisitorPermission(request, 'checkout');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const passId = Number(id);
  if (isNaN(passId)) return NextResponse.json({ error: 'Invalid id' }, { status: 400 });

  const body = await request.json().catch(() => ({}));

  const pass = await prisma.visitorGatePass.findFirst({
    where: { id: passId, companyId: scope.companyId, deletedAt: null },
    include: {
      personToMeet: { select: { firstName: true, lastName: true, user: { select: { email: true } } } },
    },
  });
  if (!pass) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (pass.status !== 'CHECKED_IN') return NextResponse.json({ error: 'Pass is not checked in' }, { status: 400 });

  const gateScope = await getGateScope(request, scope.companyId);
  const gateNames = await gateNameMap(scope.companyId);
  const wrongGate = gateMismatch(gateScope, pass, gateNames);
  if (wrongGate) return NextResponse.json({ error: wrongGate }, { status: 403 });
  const gateLabel = gateScope.kind === 'gate' ? gateScope.gateName : (pass.gateId ? gateNames.get(pass.gateId) : null) ?? (body?.gate ? String(body.gate) : null);

  const { loadVisitorGateConfig } = await import('@/lib/visitorConfig');
  const cfg = await loadVisitorGateConfig(scope.companyId);
  const now = new Date();
  // Check-out stays open checkOutGraceMinutes past the approved window's end;
  // beyond that the pass needs a QR extension from the original approver.
  const latestOut = new Date(pass.validTo.getTime() + cfg.checkOutGraceMinutes * 60 * 1000);
  if (now > latestOut) {
    return NextResponse.json(
      { error: 'Pass checkout window has expired — request a QR extension', canExtend: true },
      { status: 400 }
    );
  }

  const userId = Number(request.headers.get('x-user-id')) || null;

  const updated = await prisma.visitorGatePass.update({
    where: { id: pass.id },
    data: {
      status: 'CHECKED_OUT',
      checkOutBy: userId,
      checkOutTime: now,
      checkOutGate: gateLabel,
      // Burn the QR: once the visit is done the token must not verify again —
      // a rescan now reports "scan limit exceeded" (expired), not the pass.
      qrScanCount: pass.qrMaxScans,
      updatedBy: userId,
    },
  });

  notifyVisitorEvent({
    companyId: scope.companyId,
    event: 'VISITOR_CHECKED_OUT',
    recipients: [
      ...(pass.personToMeet?.user?.email ? [{ channel: 'IN_APP' as const, address: pass.personToMeet.user.email }] : []),
    ],
    subject: `Visitor ${updated.visitorName} checked out`,
    body: `Visitor ${updated.visitorName} has checked out at ${updated.checkOutTime?.toLocaleString()} (${updated.checkOutGate ?? 'main gate'}).`,
    visitorGatePassId: updated.id,
  });

  logVisitorAudit(scope.companyId, 'VISITOR', updated.id, 'CHECKED_OUT', userId, `Out at ${updated.checkOutGate ?? 'gate'}`);

  return NextResponse.json(updated);
}
