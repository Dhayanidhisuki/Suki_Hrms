/**
 * POST /api/performance/kpi-revisions/[id]/approve
 * HR approves a pending KPI target revision — applies revisedTarget to the
 * live EmployeeGoalKpi.target. The KpiRevision row stays as the version
 * history (original/revised/date/reason/changed-by/approved-by, per §36).
 */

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

    const revision = await prisma.kpiRevision.findFirst({
      where: { id, goalKpi: { goalKra: { goalSet: { companyId: scope.companyId } } } },
    });
    if (!revision) return NextResponse.json({ error: 'Revision not found' }, { status: 404 });
    if (revision.status !== 'pending') {
      return NextResponse.json({ error: `Revision is already ${revision.status}` }, { status: 409 });
    }

    const [updatedRevision] = await prisma.$transaction([
      prisma.kpiRevision.update({
        where: { id },
        data: { status: 'approved', approvedByUserId: actor.userId, approvedAt: new Date() },
      }),
      prisma.employeeGoalKpi.update({
        where: { id: revision.goalKpiId },
        data: { target: revision.revisedTarget },
      }),
    ]);
    notifyKpiRevision(scope.companyId, id, { actorUserId: actor.userId }); // manager + employee
    return NextResponse.json(updatedRevision);
  } catch (err) {
    console.error('[kpi-revisions] approve failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Failed to approve revision') }, { status: 500 });
  }
}
