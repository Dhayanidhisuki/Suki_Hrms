/**
 * POST /api/performance/goal-assignment/[id]/hr-finalize
 *
 * HR confirms the computed score/rating (or overrides the rating band —
 * never the underlying score, which stays traceable to the KPI maths) and
 * closes the cycle for this employee.
 *
 * Mandatory training overdue (cycle's learning rule): BLOCK → 409; WARN → 409
 * unless the body sends acknowledgeOverdueTraining: true. The 409 carries
 * overdueTraining: [{kind,title,dueDate,status}] and finalizeCheck.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { resolveActor } from '@/lib/performance/access';
import { ASSESSMENT_COMPLETED, ASSESSMENT_RETURNED, ASSESSMENT_STAGE_HR } from '@/lib/performance/assessmentWorkflow';
import { computeFinalScore, finalScoreData } from '@/lib/performance/finalize';
import { overdueTrainingCheck } from '@/lib/performance/learningScore';
import { createAppraisalNeeds } from '@/lib/learning/automation';
import { safeErrorMessage } from '@/lib/safeError';
import { notifyGoalSetStatus } from '@/lib/performance/notify';

type Ctx = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, { params }: Ctx) {
  try {
    const scope = getCompanyId(request);
    if ('error' in scope) return scope.error;
    const actor = await resolveActor(request, scope.companyId);
    if (!actor) return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
    if (!actor.isHr) return NextResponse.json({ error: 'Forbidden — HR only' }, { status: 403 });
    const id = Number((await params).id);

    const body = (await request.json().catch(() => ({}))) as { ratingScaleId?: number | null; acknowledgeOverdueTraining?: boolean };

    const set = await prisma.employeeGoalSet.findFirst({ where: { id, companyId: scope.companyId } });
    if (!set) return NextResponse.json({ error: 'Goal set not found' }, { status: 404 });
    const resuming = set.status === ASSESSMENT_RETURNED && set.returnedToStage === ASSESSMENT_STAGE_HR;
    if (set.status !== ASSESSMENT_STAGE_HR && !resuming) {
      return NextResponse.json({ error: `Not awaiting HR finalisation (status is ${set.status})` }, { status: 409 });
    }

    const computed = await computeFinalScore(scope.companyId, id);
    if (computed.overallAchievementPct == null) {
      return NextResponse.json({ error: 'Cannot finalise — some KPIs have not been scored yet' }, { status: 409 });
    }
    if (body.ratingScaleId !== undefined && body.ratingScaleId !== null) {
      const scale = await prisma.ratingScale.findFirst({ where: { id: body.ratingScaleId, companyId: scope.companyId, isActive: true } });
      if (!scale) return NextResponse.json({ error: 'Rating scale band not found' }, { status: 400 });
    }
    const training = await overdueTrainingCheck(scope.companyId, id, body.acknowledgeOverdueTraining === true);
    if (training) return NextResponse.json(training, { status: 409 });

    const updated = await prisma.employeeGoalSet.update({
      where: { id },
      data: {
        status: ASSESSMENT_COMPLETED,
        hrFinalizedAt: new Date(),
        hrFinalizedByUserId: actor.userId,
        ...finalScoreData(computed),
        ratingScaleId: body.ratingScaleId !== undefined ? body.ratingScaleId : computed.ratingScaleId,
        returnedToStage: null,
        returnedByStage: null,
        returnRemark: null,
      },
    });
    // Weak competencies / KPIs become PERFORMANCE training needs for the manager / HR to review.
    const trainingNeeds = await createAppraisalNeeds(scope.companyId, id);
    notifyGoalSetStatus(scope.companyId, id, { actorUserId: actor.userId }); // final score to employee + manager
    return NextResponse.json({ ...updated, trainingNeedsCreated: trainingNeeds });
  } catch (err) {
    console.error('[goal-assignment] hr-finalize failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Failed to finalise assessment') }, { status: 500 });
  }
}
