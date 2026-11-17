import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { trainingNeedSchema } from '@/lib/validations/learning';
import {
  learningAuth, auditLearning, notifyLearning, learningApprovalStep, isLearningHrSide, selfAndTeamEmployeeIds,
  essLearningReadFilter,
} from '@/lib/learning/shared';
import type { PlatformActor } from '@/lib/platform/contracts';

/** Statuses an ESS-only login may still edit or remove (nothing approved or planned yet). */
const ESS_EDITABLE = ['DRAFT', 'SUBMITTED', 'PENDING', 'RETURNED'];

/**
 * An ESS-only login (plain employee / reporting manager) may only touch needs
 * of themselves or their direct reports. Returns the 403 response, or null when
 * allowed. HR-side logins are never limited here.
 */
async function essScopeError(
  request: NextRequest, companyId: number, actor: PlatformActor, employeeIds: number[],
): Promise<NextResponse | null> {
  if (await isLearningHrSide(request)) return null;
  const allowed = await selfAndTeamEmployeeIds(companyId, actor);
  return employeeIds.every((id) => allowed.has(id))
    ? null
    : NextResponse.json({ error: 'You can only change training needs for yourself or your own team' }, { status: 403 });
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = learningAuth(request);
  if ('error' in auth) return auth.error;
  const { companyId, actor } = auth;
  const { id } = await params;
  // ESS-only logins may open only their own / their team's needs.
  const essScope = await essLearningReadFilter(request, companyId, actor, { approvalModule: 'TRAINING' });

  const record = await prisma.trainingNeedRequest.findFirst({
    where: { id: parseInt(id), companyId, deletedAt: null, ...(essScope ? { AND: [essScope] } : {}) },
  });
  if (!record) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return NextResponse.json(record);
}

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = learningAuth(request);
  if ('error' in auth) return auth.error;
  const { companyId, actor } = auth;
  const { id } = await params;
  const numericId = parseInt(id);

  const existing = await prisma.trainingNeedRequest.findFirst({
    where: { id: numericId, companyId, deletedAt: null },
  });
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const body = await request.json();
  const parsed = trainingNeedSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  const scopeErr = await essScopeError(request, companyId, actor, [existing.employeeId, parsed.data.employeeId]);
  if (scopeErr) return scopeErr;
  if (!(await isLearningHrSide(request)) && !ESS_EDITABLE.includes(existing.status)) {
    return NextResponse.json({ error: `A ${existing.status.toLowerCase()} training need can no longer be edited` }, { status: 409 });
  }

  // Status only changes through PATCH (approve / return / resubmit). The form
  // sends none, and the schema's default ("DRAFT") used to reset an approved
  // need back to draft on every edit.
  const record = await prisma.trainingNeedRequest.update({
    where: { id: numericId },
    data: { ...parsed.data, status: existing.status },
  });

  await auditLearning(companyId, actor, 'TrainingNeedRequest', numericId, 'UPDATE', existing, record);
  return NextResponse.json(record);
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = learningAuth(request);
  if ('error' in auth) return auth.error;
  const { companyId, actor } = auth;
  const { id } = await params;
  const numericId = parseInt(id);

  const existing = await prisma.trainingNeedRequest.findFirst({
    where: { id: numericId, companyId, deletedAt: null },
  });
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const scopeErr = await essScopeError(request, companyId, actor, [existing.employeeId]);
  if (scopeErr) return scopeErr;
  if (!(await isLearningHrSide(request)) && !ESS_EDITABLE.includes(existing.status)) {
    return NextResponse.json({ error: `A ${existing.status.toLowerCase()} training need can no longer be removed` }, { status: 409 });
  }

  await prisma.trainingNeedRequest.update({
    where: { id: numericId },
    data: { deletedAt: new Date(), isActive: false },
  });

  await auditLearning(companyId, actor, 'TrainingNeedRequest', numericId, 'DELETE', existing, null, 'Soft-deleted');
  return NextResponse.json({ message: 'Soft-deleted' });
}

// Approve / reject a TNA request (BRD §21).
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = learningAuth(request);
  if ('error' in auth) return auth.error;
  const { companyId, actor } = auth;
  const { id } = await params;
  const numericId = parseInt(id);

  const existing = await prisma.trainingNeedRequest.findFirst({
    where: { id: numericId, companyId, deletedAt: null },
  });
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const body = await request.json();
  const action = String(body.action ?? '').toUpperCase();
  const rejectionReason = typeof body.rejectionReason === 'string' ? body.rejectionReason : null;

  if (!['APPROVE', 'REJECT', 'RETURN', 'RESUBMIT'].includes(action)) {
    return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
  }
  if (action === 'RESUBMIT' && existing.status !== 'RETURNED') {
    return NextResponse.json({ error: 'Only a returned request can be resubmitted' }, { status: 409 });
  }
  // Approve / reject / return are checked by the approval chain below;
  // resubmitting is the requester's step, so limit it like an edit.
  if (action === 'RESUBMIT') {
    const scopeErr = await essScopeError(request, companyId, actor, [existing.employeeId]);
    if (scopeErr) return scopeErr;
  }
  if (action !== 'RESUBMIT' && !['DRAFT', 'PENDING', 'SUBMITTED'].includes(existing.status)) {
    return NextResponse.json({ error: `Request is already ${existing.status}` }, { status: 409 });
  }

  // Multi-level approval via ApprovalChainConfig (module TRAINING). Falls
  // back to single-step approve/reject when no chain is configured.
  const result = await learningApprovalStep(request, companyId, actor, {
    module: 'TRAINING',
    subjectEmployeeId: existing.employeeId,
    currentStageOrder: existing.currentStageOrder,
    action: action as 'APPROVE' | 'REJECT' | 'RETURN' | 'RESUBMIT',
  });
  if ('error' in result) return result.error;

  let record;
  if (result.outcome === 'ADVANCED') {
    record = await prisma.trainingNeedRequest.update({
      where: { id: numericId },
      data: { status: 'PENDING', currentStageOrder: result.nextStageOrder },
    });
  } else if (result.outcome === 'RESUBMITTED') {
    record = await prisma.trainingNeedRequest.update({
      where: { id: numericId },
      data: {
        status: 'PENDING',
        currentStageOrder: result.firstStageOrder ?? 0,
        rejectedByUserId: null, rejectedAt: null, rejectionReason: null,
      },
    });
  } else {
    const status = result.outcome; // APPROVED | REJECTED | RETURNED
    record = await prisma.trainingNeedRequest.update({
      where: { id: numericId },
      data: {
        status,
        ...(status === 'APPROVED'
          ? { approvedByUserId: actor.userId, approvedAt: new Date() }
          : { rejectedByUserId: actor.userId, rejectedAt: new Date(), rejectionReason }),
      },
    });
  }

  await auditLearning(companyId, actor, 'TrainingNeedRequest', numericId, `${action}_${result.outcome}`, existing, record);
  const event =
    result.outcome === 'APPROVED' ? 'TNA_APPROVED'
    : result.outcome === 'REJECTED' ? 'TNA_REJECTED'
    : result.outcome === 'RETURNED' ? 'TNA_RETURNED'
    : 'TNA_SUBMITTED';
  notifyLearning(companyId, event, {
    moduleCode: 'TRDV',
    sourceEntityType: 'TrainingNeedRequest',
    sourceEntityId: numericId,
    subjectEmpId: record.employeeId,
    linkPath: `/learning/training-needs`,
  });

  return NextResponse.json(record);
}
