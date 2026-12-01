import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { idpUpdateSchema } from '@/lib/validations/learning';
import { learningAuth, auditLearning, isLearningHrOrAdmin } from '@/lib/learning/shared';

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = learningAuth(request);
  if ('error' in auth) return auth.error;
  const { companyId } = auth;
  const { id } = await params;
  const record = await prisma.individualDevelopmentPlan.findFirst({
    where: { id: parseInt(id), companyId, deletedAt: null },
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

  const existing = await prisma.individualDevelopmentPlan.findFirst({
    where: { id: numericId, companyId, deletedAt: null },
  });
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const body = await request.json();
  const parsed = idpUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  const record = await prisma.individualDevelopmentPlan.update({ where: { id: numericId }, data: parsed.data });
  await auditLearning(companyId, actor, 'IndividualDevelopmentPlan', numericId, 'UPDATE', existing, record);
  return NextResponse.json(record);
}

// PATCH /api/idp/[id] — { action: 'APPROVE' } marks the plan approved.
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = learningAuth(request);
  if ('error' in auth) return auth.error;
  const { companyId, actor } = auth;
  const { id } = await params;
  const numericId = parseInt(id);

  const existing = await prisma.individualDevelopmentPlan.findFirst({
    where: { id: numericId, companyId, deletedAt: null },
  });
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const body = await request.json().catch(() => ({}));
  const action = String(body.action ?? '').toUpperCase();

  // A development goal becomes a training need waiting for approval (once per plan).
  if (action === 'RAISE_NEED') {
    if (!(await isLearningHrOrAdmin(request))) return NextResponse.json({ error: 'HR / L&D admin only' }, { status: 403 });
    if (!existing.skillId && !existing.competencyId && !existing.trainingProgramId) {
      return NextResponse.json({ error: 'Add a skill, competency or program to this plan first' }, { status: 400 });
    }
    const reference = `IDP:${existing.id}`;
    const open = await prisma.trainingNeedRequest.findFirst({
      where: { companyId, deletedAt: null, tnaReference: reference, status: { notIn: ['REJECTED', 'CANCELLED', 'RESOLVED'] } },
      select: { id: true },
    });
    if (open) return NextResponse.json({ error: 'A training need for this plan is already open' }, { status: 409 });
    const need = await prisma.trainingNeedRequest.create({
      data: {
        companyId, employeeId: existing.employeeId, source: 'CAREER_DEVELOPMENT', status: 'SUBMITTED', tnaReference: reference,
        skillId: existing.skillId, competencyId: existing.competencyId, trainingProgramId: existing.trainingProgramId,
        currentLevelId: existing.currentLevelId, requiredLevelId: existing.targetLevelId, targetDate: existing.targetDate,
        reason: `Development plan: ${existing.title}`.slice(0, 500), category: 'Development plan', tnaYear: new Date().getFullYear(),
      },
    });
    await auditLearning(companyId, actor, 'TrainingNeedRequest', need.id, 'CREATE', null, need, 'Raised from a development plan');
    return NextResponse.json({ needId: need.id }, { status: 201 });
  }

  if (action !== 'APPROVE') {
    return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
  }

  const record = await prisma.individualDevelopmentPlan.update({
    where: { id: numericId },
    data: { approvedByUserId: actor.userId, approvedAt: new Date() },
  });
  await auditLearning(companyId, actor, 'IndividualDevelopmentPlan', numericId, 'APPROVE', existing, record);
  return NextResponse.json(record);
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = learningAuth(request);
  if ('error' in auth) return auth.error;
  const { companyId, actor } = auth;
  const { id } = await params;
  const numericId = parseInt(id);

  const existing = await prisma.individualDevelopmentPlan.findFirst({
    where: { id: numericId, companyId, deletedAt: null },
  });
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  await prisma.individualDevelopmentPlan.update({ where: { id: numericId }, data: { deletedAt: new Date(), isActive: false } });
  await auditLearning(companyId, actor, 'IndividualDevelopmentPlan', numericId, 'DELETE', existing, null, 'Soft-deleted');
  return NextResponse.json({ message: 'Deleted' });
}
