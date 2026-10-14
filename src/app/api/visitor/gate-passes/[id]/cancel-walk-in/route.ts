/**
 * POST /api/visitor/gate-passes/[id]/cancel-walk-in — a guard takes back a
 * walk-in they registered by mistake.
 *
 * Needs only visitor.gate.checkin. Allowed only for a walk-in that has not
 * been checked in yet; a gate login can cancel its own entries at its own
 * gate, the Security Lead any walk-in. Anything else goes through HR.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkVisitorPermission } from '@/lib/rbac-visitor';
import { getCompanyId } from '@/lib/companyScope';
import { notifyVisitorPass } from '@/lib/ess/notifyVisitorPass';
import { logVisitorAudit } from '@/lib/visitor-audit';
import { gateMismatch, gateNameMap, getGateScope } from '@/lib/visitor-gate';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkVisitorPermission(request, 'checkin');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { id } = await params;
  const passId = Number(id);
  if (!passId) return NextResponse.json({ error: 'Invalid id' }, { status: 400 });
  const userId = Number(request.headers.get('x-user-id')) || null;

  const pass = await prisma.visitorGatePass.findFirst({
    where: { id: passId, companyId: scope.companyId, deletedAt: null },
    include: { personToMeet: { select: { firstName: true, lastName: true } } },
  });
  if (!pass) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (!pass.isWalkIn) return NextResponse.json({ error: 'Only walk-ins can be cancelled from the desk' }, { status: 403 });
  if (!['PENDING_APPROVAL', 'APPROVED'].includes(pass.status)) {
    return NextResponse.json({ error: 'This walk-in has already been checked in or closed — ask HR' }, { status: 400 });
  }

  const gateScope = await getGateScope(request, scope.companyId);
  const wrongGate = gateMismatch(gateScope, pass, await gateNameMap(scope.companyId));
  if (wrongGate) return NextResponse.json({ error: wrongGate }, { status: 403 });
  if (gateScope.kind === 'gate' && pass.createdBy !== userId) {
    return NextResponse.json({ error: 'You can only cancel walk-ins registered from this login' }, { status: 403 });
  }

  const updated = await prisma.visitorGatePass.update({
    where: { id: pass.id },
    data: { status: 'CANCELLED', updatedBy: userId },
  });
  await notifyVisitorPass({
    companyId: scope.companyId,
    action: 'CANCELLED',
    pass: updated,
    hostName: `${pass.personToMeet.firstName} ${pass.personToMeet.lastName}`,
  });
  logVisitorAudit(scope.companyId, 'VISITOR', updated.id, 'WALK_IN_CANCELLED', userId, 'Walk-in cancelled by Security (entered by mistake)');

  return NextResponse.json({ ok: true });
}
