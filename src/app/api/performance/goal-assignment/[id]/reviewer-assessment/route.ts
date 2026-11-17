/**
 * POST /api/performance/goal-assignment/[id]/reviewer-assessment
 *
 * Only reached on the SELF_MANAGER_REVIEWER_HR chain. Level 2 manager (or
 * HR) adds a reviewer rating + comments per KPI on top of the manager's —
 * does not re-enter the actual value, that is settled by this stage.
 * Always advances to HR_FINALIZATION: the full chain always ends in HR.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { isLevel2ManagerFor, resolveActor } from '@/lib/performance/access';
import { ASSESSMENT_RETURNED, ASSESSMENT_STAGE_HR, ASSESSMENT_STAGE_REVIEWER } from '@/lib/performance/assessmentWorkflow';
import { safeErrorMessage } from '@/lib/safeError';
import { notifyGoalSetStatus } from '@/lib/performance/notify';
import { missingCompetencyRatings, parseCompetencyInputs, saveCompetencyRatings } from '@/lib/performance/competencies';

type Ctx = { params: Promise<{ id: string }> };

interface KpiInput {
  id: number;
  reviewerRating?: number | null;
  reviewerComments?: string | null;
}

export async function POST(request: NextRequest, { params }: Ctx) {
  try {
    const scope = getCompanyId(request);
    if ('error' in scope) return scope.error;
    const actor = await resolveActor(request, scope.companyId);
    if (!actor) return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
    const id = Number((await params).id);

    const body = (await request.json().catch(() => ({}))) as { kpis?: KpiInput[]; competencies?: unknown; submit?: boolean };
    const kpiInputs = Array.isArray(body.kpis) ? body.kpis : [];
    const submit = body.submit === true;

    const set = await prisma.employeeGoalSet.findFirst({
      where: { id, companyId: scope.companyId },
      include: { kras: { include: { kpis: { select: { id: true } } } } },
    });
    if (!set) return NextResponse.json({ error: 'Goal set not found' }, { status: 404 });
    if (!(await isLevel2ManagerFor(actor, scope.companyId, set.employeeId))) {
      return NextResponse.json({ error: 'Forbidden — only the Level 2 manager or HR can rate this stage' }, { status: 403 });
    }
    const resuming = set.status === ASSESSMENT_RETURNED && set.returnedToStage === ASSESSMENT_STAGE_REVIEWER;
    if (set.status !== ASSESSMENT_STAGE_REVIEWER && !resuming) {
      return NextResponse.json({ error: `Not awaiting reviewer assessment (status is ${set.status})` }, { status: 409 });
    }

    const validIds = new Set(set.kras.flatMap((k) => k.kpis.map((p) => p.id)));
    for (const input of kpiInputs) {
      if (!validIds.has(input.id)) return NextResponse.json({ error: `KPI ${input.id} does not belong to this goal set` }, { status: 400 });
      await prisma.employeeGoalKpi.update({
        where: { id: input.id },
        data: { reviewerRating: input.reviewerRating ?? null, reviewerComments: input.reviewerComments ?? null },
      });
    }

    // Competency / behaviour ratings for this stage (blended into the final score).
    const compErr = await saveCompetencyRatings(id, 'reviewer', parseCompetencyInputs(body.competencies));
    if (compErr) return NextResponse.json({ error: compErr }, { status: 400 });
    if (submit && (await missingCompetencyRatings(id, 'reviewer')) > 0) {
      return NextResponse.json({ error: 'Rate every competency (1-5) before submitting' }, { status: 400 });
    }

    if (!submit) return NextResponse.json({ saved: true, submitted: false });

    const refreshed = await prisma.employeeGoalKpi.findMany({ where: { goalKra: { goalSetId: id } } });
    const missing = refreshed.filter((k) => k.reviewerRating == null);
    if (missing.length > 0) {
      return NextResponse.json(
        { error: 'Every KPI needs a reviewer rating before submitting', missingKpiIds: missing.map((k) => k.id) },
        { status: 400 }
      );
    }

    const updated = await prisma.employeeGoalSet.update({
      where: { id },
      data: {
        status: ASSESSMENT_STAGE_HR,
        reviewerAssessmentSubmittedAt: new Date(),
        reviewerActionByUserId: actor.userId,
        returnedToStage: null,
        returnedByStage: null,
        returnRemark: null,
      },
    });
    notifyGoalSetStatus(scope.companyId, id, { actorUserId: actor.userId }); // HR finalisation due
    return NextResponse.json({ saved: true, submitted: true, data: updated });
  } catch (err) {
    console.error('[goal-assignment] reviewer-assessment failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Failed to save reviewer assessment') }, { status: 500 });
  }
}
