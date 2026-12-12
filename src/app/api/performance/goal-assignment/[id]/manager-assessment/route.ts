/**
 * POST /api/performance/goal-assignment/[id]/manager-assessment
 *
 * Manager (Level 1, or HR) rates each KPI; may also enter/correct the
 * actual value if the employee under- or mis-reported it. On submit,
 * advances per the set's snapshotted chainType — straight to COMPLETED
 * (SELF_MANAGER), to HR_FINALIZATION (SELF_MANAGER_HR), or to
 * REVIEWER_ASSESSMENT (SELF_MANAGER_REVIEWER_HR) — scoring the set now only
 * when this is the terminal stage.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { isLevel1ManagerFor, resolveActor } from '@/lib/performance/access';
import { ASSESSMENT_COMPLETED, ASSESSMENT_RETURNED, ASSESSMENT_STAGE_MANAGER, stageAfterManager } from '@/lib/performance/assessmentWorkflow';
import { isMeasurementType, type AchievementCaps } from '@/lib/performance/measurement';
import { scoreKpi } from '@/lib/performance/scoring';
import { overdueTrainingCheck } from '@/lib/performance/learningScore';
import { computeFinalScore, finalScoreData } from '@/lib/performance/finalize';
import { createAppraisalNeeds } from '@/lib/learning/automation';
import { safeErrorMessage } from '@/lib/safeError';
import { notifyGoalSetStatus } from '@/lib/performance/notify';
import { missingCompetencyRatings, parseCompetencyInputs, saveCompetencyRatings } from '@/lib/performance/competencies';

type Ctx = { params: Promise<{ id: string }> };

interface KpiInput {
  id: number;
  actualValue?: number | null;
  managerRating?: number | null;
  managerComments?: string | null;
}

export async function POST(request: NextRequest, { params }: Ctx) {
  try {
    const scope = getCompanyId(request);
    if ('error' in scope) return scope.error;
    const actor = await resolveActor(request, scope.companyId);
    if (!actor) return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
    const id = Number((await params).id);

    const body = (await request.json().catch(() => ({}))) as { kpis?: KpiInput[]; competencies?: unknown; submit?: boolean; acknowledgeOverdueTraining?: boolean };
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
    if (!(await isLevel1ManagerFor(actor, scope.companyId, set.employeeId))) {
      return NextResponse.json({ error: 'Forbidden — only the employee\'s manager or HR can rate this stage' }, { status: 403 });
    }
    const resuming = set.status === ASSESSMENT_RETURNED && set.returnedToStage === ASSESSMENT_STAGE_MANAGER;
    if (set.status !== ASSESSMENT_STAGE_MANAGER && !resuming) {
      return NextResponse.json({ error: `Not awaiting manager assessment (status is ${set.status})` }, { status: 409 });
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
      const actualValue = input.actualValue !== undefined ? input.actualValue : kpi.actualValue != null ? Number(kpi.actualValue) : null;
      const score =
        actualValue != null && isMeasurementType(kpi.measurementType)
          ? scoreKpi({ measurementType: kpi.measurementType, target: Number(kpi.target), actualValue, weightage: Number(kpi.weightage) }, caps)
          : { achievementPct: null, weightedScore: null };
      await prisma.employeeGoalKpi.update({
        where: { id: kpi.id },
        data: {
          ...(input.actualValue !== undefined ? { actualValue } : {}),
          managerRating: input.managerRating ?? null,
          managerComments: input.managerComments ?? null,
          achievementPct: score.achievementPct,
          weightedScore: score.weightedScore,
        },
      });
    }

    // Competency / behaviour ratings for this stage (blended into the final score).
    const compErr = await saveCompetencyRatings(id, 'manager', parseCompetencyInputs(body.competencies));
    if (compErr) return NextResponse.json({ error: compErr }, { status: 400 });
    if (submit && (await missingCompetencyRatings(id, 'manager')) > 0) {
      return NextResponse.json({ error: 'Rate every competency (1-5) before submitting' }, { status: 400 });
    }

    if (!submit) {
      return NextResponse.json({ saved: true, submitted: false });
    }

    const refreshed = await prisma.employeeGoalKpi.findMany({ where: { goalKra: { goalSetId: id } } });
    const missing = refreshed.filter((k) => k.actualValue == null || k.managerRating == null);
    if (missing.length > 0) {
      return NextResponse.json(
        { error: 'Every KPI needs an actual value and a manager rating before submitting', missingKpiIds: missing.map((k) => k.id) },
        { status: 400 }
      );
    }

    const nextStatus = stageAfterManager(set.chainType ?? 'SELF_MANAGER_HR');
    // The appraisal completes here on the Self → Manager chain: same overdue-training check as HR finalisation.
    if (nextStatus === ASSESSMENT_COMPLETED) {
      const training = await overdueTrainingCheck(scope.companyId, id, body.acknowledgeOverdueTraining === true);
      if (training) return NextResponse.json({ ...training, saved: true, submitted: false }, { status: 409 });
    }
    const finalScore = nextStatus === ASSESSMENT_COMPLETED ? await computeFinalScore(scope.companyId, id) : null;

    const updated = await prisma.employeeGoalSet.update({
      where: { id },
      data: {
        status: nextStatus,
        managerAssessmentSubmittedAt: new Date(),
        managerActionByUserId: actor.userId,
        returnedToStage: null,
        returnedByStage: null,
        returnRemark: null,
        ...(finalScore
          ? finalScoreData(finalScore)
          : {}),
      },
    });
    // On the Self → Manager chain the appraisal completes here: raise training needs for weak areas.
    const trainingNeedsCreated = nextStatus === ASSESSMENT_COMPLETED ? await createAppraisalNeeds(scope.companyId, id) : 0;
    notifyGoalSetStatus(scope.companyId, id, { actorUserId: actor.userId }); // reviewer / HR / completed
    return NextResponse.json({ saved: true, submitted: true, data: updated, trainingNeedsCreated });
  } catch (err) {
    console.error('[goal-assignment] manager-assessment failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Failed to save manager assessment') }, { status: 500 });
  }
}
