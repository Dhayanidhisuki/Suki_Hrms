import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { checkGNRPermission } from '@/lib/rbac-gnr';
import { notifyVisitorEvent } from '@/lib/visitor-notifications';
import { logVisitorAudit } from '@/lib/visitor-audit';

/**
 * POST /api/visitor/gnr/[id]/acknowledge — receiving department confirms the
 * inward material (BRD §5 step 7): INWARD_RECORDED → ACKNOWLEDGED.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const permErr = await checkGNRPermission(request, 'edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const gnrId = Number(id);
  if (isNaN(gnrId)) return NextResponse.json({ error: 'Invalid id' }, { status: 400 });

  const gnr = await prisma.gateNumberRegister.findFirst({
    where: { id: gnrId, companyId: scope.companyId, deletedAt: null },
  });
  if (!gnr) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (gnr.status !== 'INWARD_RECORDED') {
    return NextResponse.json({ error: 'Only inward-recorded GNRs can be acknowledged' }, { status: 400 });
  }

  const userId = Number(request.headers.get('x-user-id')) || null;
  const updated = await prisma.gateNumberRegister.update({
    where: { id: gnr.id },
    data: { status: 'ACKNOWLEDGED', updatedBy: userId },
  });

  // Tell security/creator the material was received.
  const creator = gnr.createdBy ? await prisma.user.findUnique({ where: { id: gnr.createdBy }, select: { email: true } }) : null;
  notifyVisitorEvent({
    companyId: scope.companyId,
    event: 'GNR_INWARD',
    recipients: creator?.email ? [{ channel: 'IN_APP', address: creator.email }] : [],
    subject: `GNR ${updated.gnrNo} acknowledged by receiving department`,
    body: `Material against DC ${updated.dcNo} has been received and acknowledged.`,
    gnrId: updated.id,
  });
  logVisitorAudit(scope.companyId, 'GNR', updated.id, 'ACKNOWLEDGED', userId, `GNR ${updated.gnrNo} acknowledged`);

  return NextResponse.json(updated);
}
