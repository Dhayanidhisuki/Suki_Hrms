/**
 * POST /api/performance/goal-assignment/[id]/self-assessment
 *
 * Employee enters actual/rating/comments per KPI. `submit: false` (default)
 * autosaves a draft without moving the status; `submit: true` validates
 * every KPI has an actual + rating, then advances to Manager Assessment.
 * Also the resubmit path after a manager's send-back (ASSESSMENT_RETURNED
 * with returnedToStage = SELF_ASSESSMENT).
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { isGoalOwner, resolveActor } from '@/lib/performance/access';
import { ASSESSMENT_RETURNED, ASSESSMENT_STAGE_MANAGER, ASSESSMENT_STAGE_SELF } from '@/lib/performance/assessmentWorkflow';
import { isMeasurementType, type AchievementCaps } from '@/lib/performance/measurement';
import { scoreKpi } from '@/lib/performance/scoring';
import { safeErrorMessage } from '@/lib/safeError';
import { notifyGoalSetStatus } from '@/lib/performance/notify';
import { missingCompetencyRatings, parseCompetencyInputs, saveCompetencyRatings } from '@/lib/performance/competencies';

type Ctx = { params: Promise<{ id: string }> };

interface KpiInput {
  id: number;
  actualValue?: number | null;
  selfRating?: number | null;
  employeeComments?: string | null;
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
      include: {
        cycle: { select: { achievementCapMinPct: true, achievementCapMaxPct: true } },
        kras: { include: { kpis: true } },
      },
    });
    if (!set) return NextResponse.json({ error: 'Goal set not found' }, { status: 404 });
    if (!isGoalOwner(actor, set.employeeId)) {
      return NextResponse.json({ error: 'Forbidden — only the employee can submit their own self-assessment' }, { status: 403 });
    }
    const resuming = set.status === ASSESSMENT_RETURNED && set.returnedToStage === ASSESSMENT_STAGE_SELF;
    if (set.status !== ASSESSMENT_STAGE_SELF && !resuming) {
      return NextResponse.json({ error: `Not awaiting self-assessment (status is ${set.status})` }, { status: 409 });
    }

    const allKpis = set.kras.flatMap((k) => k.kpis);
    const byId = new Map(allKpis.map((k) => [k.id, k]));
    const caps: AchievementCaps = {
      minAchievementPct: Number(set.cycle.achievementCapMinPct),
      maxAchievementPct: Number(set.cycle.achievementCapMaxPct),
    };

    for (const input of kpiInputs) {
      const kpi = byId.get(input.id);
      if (!kpi) return NextResponse.json({ error: `KPI ${input.id} does not belong to this goal set` }, { status: 400 });
      const actualValue = input.actualValue ?? null;
      const score =
        actualValue != null && isMeasurementType(kpi.measurementType)
          ? scoreKpi({ measurementType: kpi.measurementType, target: Number(kpi.target), actualValue, weightage: Number(kpi.weightage) }, caps)
          : { achievementPct: null, weightedScore: null };
      await prisma.employeeGoalKpi.update({
        where: { id: kpi.id },
        data: {
          actualValue,
          selfRating: input.selfRating ?? null,
          employeeComments: input.employeeComments ?? null,
          achievementPct: score.achievementPct,
          weightedScore: score.weightedScore,
        },
      });
    }

    // Competency / behaviour ratings for this stage (blended into the final score).
    const compErr = await saveCompetencyRatings(id, 'self', parseCompetencyInputs(body.competencies));
    if (compErr) return NextResponse.json({ error: compErr }, { status: 400 });
    if (submit && (await missingCompetencyRatings(id, 'self')) > 0) {
      return NextResponse.json({ error: 'Rate every competency (1-5) before submitting' }, { status: 400 });
    }

    if (!submit) {
      return NextResponse.json({ saved: true, submitted: false });
    }

    const refreshed = await prisma.employeeGoalKpi.findMany({ where: { goalKra: { goalSetId: id } } });
    const missing = refreshed.filter((k) => k.actualValue == null || k.selfRating == null);
    if (missing.length > 0) {
      return NextResponse.json(
        { error: 'Every KPI needs an actual value and a self-rating before submitting', missingKpiIds: missing.map((k) => k.id) },
        { status: 400 }
      );
    }

    const updated = await prisma.employeeGoalSet.update({
      where: { id },
      data: {
        status: ASSESSMENT_STAGE_MANAGER,
        selfAssessmentSubmittedAt: new Date(),
        returnedToStage: null,
        returnedByStage: null,
        returnRemark: null,
      },
    });
    notifyGoalSetStatus(scope.companyId, id, { actorUserId: actor.userId }); // manager's turn
    return NextResponse.json({ saved: true, submitted: true, data: updated });
  } catch (err) {
    console.error('[goal-assignment] self-assessment failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Failed to save self-assessment') }, { status: 500 });
  }
}
