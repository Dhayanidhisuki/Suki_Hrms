/**
 * POST /api/performance/goal-assignment/[id]/start-assessment
 *
 * Opens the assessment phase (BRD §18-§27) for one accepted goal set.
 * Snapshots the cycle's current chainType and self-assessment deadline onto
 * the set, so a later cycle-config edit never reshapes an assessment
 * already in flight.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { canManageGoalsFor, resolveActor } from '@/lib/performance/access';
import { ASSESSMENT_STAGE_SELF, ASSESSMENT_STARTABLE_FROM, assertStatus, selfAssessmentDueDate } from '@/lib/performance/assessmentWorkflow';
import { safeErrorMessage } from '@/lib/safeError';
import { notifyGoalSetStatus } from '@/lib/performance/notify';
import { copyCycleCompetencies } from '@/lib/performance/competencies';

type Ctx = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, { params }: Ctx) {
  try {
    const scope = getCompanyId(request);
    if ('error' in scope) return scope.error;
    const actor = await resolveActor(request, scope.companyId);
    if (!actor) return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
    const id = Number((await params).id);

    const set = await prisma.employeeGoalSet.findFirst({
      where: { id, companyId: scope.companyId },
      include: { cycle: { select: { status: true, chainType: true, selfAssessmentDeadlineDays: true } } },
    });
    if (!set) return NextResponse.json({ error: 'Goal set not found' }, { status: 404 });
    if (!(await canManageGoalsFor(actor, scope.companyId, set.employeeId))) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    const statusErr = assertStatus(set.status, ASSESSMENT_STARTABLE_FROM, 'start assessment for');
    if (statusErr) return NextResponse.json({ error: statusErr }, { status: 409 });
    if (set.cycle.status !== 'ACTIVE') {
      return NextResponse.json({ error: `The cycle is ${set.cycle.status} and is read-only` }, { status: 409 });
    }

    const updated = await prisma.employeeGoalSet.update({
      where: { id },
      data: {
        status: ASSESSMENT_STAGE_SELF,
        chainType: set.cycle.chainType,
        selfAssessmentDueAt: selfAssessmentDueDate(set.cycle),
      },
    });
    // Competency lines + the KPI/competency score blend, frozen for this set.
    await copyCycleCompetencies(id, set.cycleId);
    notifyGoalSetStatus(scope.companyId, id, { actorUserId: actor.userId }); // self-assessment open
    return NextResponse.json(updated);
  } catch (err) {
    console.error('[goal-assignment] start-assessment failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Failed to start assessment') }, { status: 500 });
  }
}
