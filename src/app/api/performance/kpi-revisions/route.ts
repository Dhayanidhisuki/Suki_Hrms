/**
 * POST /api/performance/kpi-revisions
 * GET  /api/performance/kpi-revisions?status=pending
 *
 * BRD §36 — a mid-cycle KPI target change is versioned, never a silent
 * overwrite. Q5: the manager (or HR) requests, HR approves; blocked once the
 * employee has submitted their self-assessment, since the target is what
 * they were scored against.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { isLevel1ManagerFor, resolveActor } from '@/lib/performance/access';
import { safeErrorMessage } from '@/lib/safeError';
import { notifyKpiRevision } from '@/lib/performance/notify';

export async function POST(request: NextRequest) {
  try {
    const scope = getCompanyId(request);
    if ('error' in scope) return scope.error;
    const actor = await resolveActor(request, scope.companyId);
    if (!actor) return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });

    const body = (await request.json().catch(() => ({}))) as {
      goalKpiId?: number;
      revisedTarget?: number;
      revisionDate?: string;
      reason?: string;
    };
    if (!body.goalKpiId || body.revisedTarget == null || !body.revisionDate || !body.reason?.trim()) {
      return NextResponse.json({ error: 'goalKpiId, revisedTarget, revisionDate and reason are required' }, { status: 400 });
    }

    const kpi = await prisma.employeeGoalKpi.findFirst({
      where: { id: body.goalKpiId, goalKra: { goalSet: { companyId: scope.companyId } } },
      include: { goalKra: { include: { goalSet: { select: { employeeId: true, selfAssessmentSubmittedAt: true } } } } },
    });
    if (!kpi) return NextResponse.json({ error: 'KPI not found' }, { status: 404 });
    if (!(await isLevel1ManagerFor(actor, scope.companyId, kpi.goalKra.goalSet.employeeId))) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    if (kpi.goalKra.goalSet.selfAssessmentSubmittedAt) {
      return NextResponse.json({ error: 'The employee has already submitted a self-assessment against this target — too late to revise' }, { status: 409 });
    }

    const revision = await prisma.kpiRevision.create({
      data: {
        goalKpiId: kpi.id,
        originalTarget: kpi.target,
        revisedTarget: body.revisedTarget,
        revisionDate: new Date(body.revisionDate),
        reason: body.reason.trim(),
        requestedByUserId: actor.userId,
      },
    });
    notifyKpiRevision(scope.companyId, revision.id, { actorUserId: actor.userId }); // HR approves it
    return NextResponse.json(revision, { status: 201 });
  } catch (err) {
    console.error('[kpi-revisions] POST failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Failed to request revision') }, { status: 500 });
  }
}

export async function GET(request: NextRequest) {
  try {
    const scope = getCompanyId(request);
    if ('error' in scope) return scope.error;
    const actor = await resolveActor(request, scope.companyId);
    if (!actor) return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
    if (!actor.isHr) return NextResponse.json({ error: 'Forbidden — HR only' }, { status: 403 });

    const status = request.nextUrl.searchParams.get('status');
    const rows = await prisma.kpiRevision.findMany({
      where: { ...(status ? { status } : {}), goalKpi: { goalKra: { goalSet: { companyId: scope.companyId } } } },
      include: {
        goalKpi: {
          select: {
            kpi: { select: { code: true, name: true } },
            goalKra: { select: { goalSet: { select: { employeeId: true } } } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return NextResponse.json({ data: rows });
  } catch (err) {
    console.error('[kpi-revisions] GET failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Failed to load revisions') }, { status: 500 });
  }
}
