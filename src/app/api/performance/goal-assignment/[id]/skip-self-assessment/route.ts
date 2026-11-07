/**
 * POST /api/performance/goal-assignment/[id]/skip-self-assessment
 *
 * Q3: if the employee never submits, the manager may proceed once the
 * configured deadline has passed — logged distinctly (selfAssessmentSkipped)
 * so this is visible in reporting, not indistinguishable from a normal
 * self-assessment.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { isLevel1ManagerFor, resolveActor } from '@/lib/performance/access';
import { ASSESSMENT_MANAGER_SKIPPABLE_FROM, ASSESSMENT_STAGE_MANAGER, assertStatus } from '@/lib/performance/assessmentWorkflow';
import { safeErrorMessage } from '@/lib/safeError';

type Ctx = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, { params }: Ctx) {
  try {
    const scope = getCompanyId(request);
    if ('error' in scope) return scope.error;
    const actor = await resolveActor(request, scope.companyId);
    if (!actor) return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
    const id = Number((await params).id);

    const set = await prisma.employeeGoalSet.findFirst({ where: { id, companyId: scope.companyId } });
    if (!set) return NextResponse.json({ error: 'Goal set not found' }, { status: 404 });
    if (!(await isLevel1ManagerFor(actor, scope.companyId, set.employeeId))) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    const statusErr = assertStatus(set.status, ASSESSMENT_MANAGER_SKIPPABLE_FROM, 'skip self-assessment for');
    if (statusErr) return NextResponse.json({ error: statusErr }, { status: 409 });
    if (!set.selfAssessmentDueAt || set.selfAssessmentDueAt > new Date()) {
      return NextResponse.json({ error: 'The self-assessment deadline has not passed yet' }, { status: 409 });
    }

    const updated = await prisma.employeeGoalSet.update({
      where: { id },
      data: { status: ASSESSMENT_STAGE_MANAGER, selfAssessmentSkipped: true },
    });
    return NextResponse.json(updated);
  } catch (err) {
    console.error('[goal-assignment] skip-self-assessment failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Failed to skip self-assessment') }, { status: 500 });
  }
}
