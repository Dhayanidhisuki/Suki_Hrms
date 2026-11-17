/** POST /api/performance/kpi-revisions/[id]/reject — HR rejects with a reason. */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { resolveActor } from '@/lib/performance/access';
import { safeErrorMessage } from '@/lib/safeError';
import { notifyKpiRevision } from '@/lib/performance/notify';

type Ctx = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, { params }: Ctx) {
  try {
    const scope = getCompanyId(request);
    if ('error' in scope) return scope.error;
    const actor = await resolveActor(request, scope.companyId);
    if (!actor) return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
    if (!actor.isHr) return NextResponse.json({ error: 'Forbidden — HR only' }, { status: 403 });
    const id = Number((await params).id);

    const body = (await request.json().catch(() => ({}))) as { reason?: string };
    if (!body.reason?.trim()) return NextResponse.json({ error: 'A rejection reason is required' }, { status: 400 });

    const revision = await prisma.kpiRevision.findFirst({
      where: { id, goalKpi: { goalKra: { goalSet: { companyId: scope.companyId } } } },
    });
    if (!revision) return NextResponse.json({ error: 'Revision not found' }, { status: 404 });
    if (revision.status !== 'pending') {
      return NextResponse.json({ error: `Revision is already ${revision.status}` }, { status: 409 });
    }

    const updated = await prisma.kpiRevision.update({
      where: { id },
      data: { status: 'rejected', rejectionReason: body.reason.trim(), approvedByUserId: actor.userId, approvedAt: new Date() },
    });
    notifyKpiRevision(scope.companyId, id, { actorUserId: actor.userId }); // tell the requesting manager
    return NextResponse.json(updated);
  } catch (err) {
    console.error('[kpi-revisions] reject failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Failed to reject revision') }, { status: 500 });
  }
}
