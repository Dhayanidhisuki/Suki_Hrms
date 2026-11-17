/**
 * PATCH /api/performance/goal-assignment/[id]/return
 *   Goal-setting phase: the employee returns a PENDING_ACCEPTANCE set to
 *   their manager with a remark, same as accept's sibling action.
 *
 * POST /api/performance/goal-assignment/[id]/return
 *   Assessment phase (Q2): send the assessment back one stage —
 *   Manager→Employee, Reviewer→Manager, or HR→Manager — determined by the
 *   current status, not chosen by the caller. The recipient resumes by
 *   resubmitting through their stage's normal endpoint; no separate
 *   "resume" call is needed.
 *
 * Two different lifecycles, two HTTP methods, one path — kept together
 * since both act on the same `return` concept for the same resource.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { isGoalOwner, isLevel1ManagerFor, isLevel2ManagerFor, resolveActor } from '@/lib/performance/access';
import { safeErrorMessage } from '@/lib/safeError';
import { notifyGoalSetStatus } from '@/lib/performance/notify';
import {
  ASSESSMENT_RETURNABLE_FROM,
  ASSESSMENT_RETURNED,
  ASSESSMENT_STAGE_HR,
  ASSESSMENT_STAGE_MANAGER,
  ASSESSMENT_STAGE_REVIEWER,
  PREV_STAGE,
  assertStatus,
} from '@/lib/performance/assessmentWorkflow';

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(request: NextRequest, { params }: Ctx) {
  try {
    const scope = getCompanyId(request);
    if ('error' in scope) return scope.error;
    const actor = await resolveActor(request, scope.companyId);
    if (!actor) return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
    const id = Number((await params).id);

    const set = await prisma.employeeGoalSet.findFirst({
      where: { id, companyId: scope.companyId },
      include: { cycle: { select: { status: true } } },
    });
    if (!set) return NextResponse.json({ error: 'Goal set not found' }, { status: 404 });
    if (!isGoalOwner(actor, set.employeeId)) {
      return NextResponse.json({ error: 'Forbidden — only the employee can return their own goals' }, { status: 403 });
    }
    if (set.status !== 'PENDING_ACCEPTANCE') {
      return NextResponse.json({ error: `These goals are not awaiting acceptance (status is ${set.status})` }, { status: 409 });
    }
    if (set.cycle.status !== 'ACTIVE') {
      return NextResponse.json({ error: `The cycle is ${set.cycle.status} and is read-only` }, { status: 409 });
    }

    const body = (await request.json().catch(() => null)) as { employeeRemarks?: string; employeeRemark?: string } | null;
    const remark = (body?.employeeRemarks ?? body?.employeeRemark ?? '').trim();
    if (!remark) {
      return NextResponse.json({ error: 'A remark is required when returning goals' }, { status: 400 });
    }

    const updated = await prisma.employeeGoalSet.update({
      where: { id },
      data: { status: 'RETURNED', returnedAt: new Date(), employeeRemark: remark },
    });
    notifyGoalSetStatus(scope.companyId, id, { actorUserId: actor.userId }); // tell the manager
    return NextResponse.json(updated);
  } catch (err) {
    console.error('[goal-assignment] return failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Failed to return goals') }, { status: 500 });
  }
}

export async function POST(request: NextRequest, { params }: Ctx) {
  try {
    const scope = getCompanyId(request);
    if ('error' in scope) return scope.error;
    const actor = await resolveActor(request, scope.companyId);
    if (!actor) return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
    const id = Number((await params).id);

    const body = (await request.json().catch(() => ({}))) as { remark?: string };
    const remark = (body.remark ?? '').trim();
    if (remark.length < 10) {
      return NextResponse.json({ error: 'A remark of at least 10 characters is required to send this back' }, { status: 400 });
    }

    const set = await prisma.employeeGoalSet.findFirst({ where: { id, companyId: scope.companyId } });
    if (!set) return NextResponse.json({ error: 'Goal set not found' }, { status: 404 });
    const statusErr = assertStatus(set.status, ASSESSMENT_RETURNABLE_FROM, 'return');
    if (statusErr) return NextResponse.json({ error: statusErr }, { status: 409 });

    const authorized =
      (set.status === ASSESSMENT_STAGE_MANAGER && (await isLevel1ManagerFor(actor, scope.companyId, set.employeeId))) ||
      (set.status === ASSESSMENT_STAGE_REVIEWER && (await isLevel2ManagerFor(actor, scope.companyId, set.employeeId))) ||
      (set.status === ASSESSMENT_STAGE_HR && actor.isHr);
    if (!authorized) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const resumeAt = PREV_STAGE[set.status];
    const updated = await prisma.employeeGoalSet.update({
      where: { id },
      data: {
        status: ASSESSMENT_RETURNED,
        returnedToStage: resumeAt,
        returnedByStage: set.status,
        returnRemark: remark,
      },
    });
    notifyGoalSetStatus(scope.companyId, id, { actorUserId: actor.userId }); // tell whoever it resumes with
    return NextResponse.json(updated);
  } catch (err) {
    console.error('[goal-assignment] return failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Failed to return assessment') }, { status: 500 });
  }
}
