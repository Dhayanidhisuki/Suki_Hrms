/**
 * PUT    /api/masters/projects/[id]/assignments/[assignmentId] — edit an assignment
 * DELETE /api/masters/projects/[id]/assignments/[assignmentId] — remove it (hard delete)
 */

import { NextRequest, NextResponse } from 'next/server';
import { empId } from '@/lib/employeeId';
import { prisma } from '@/lib/prisma';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { getCompanyId } from '@/lib/companyScope';
import { audit } from '@/lib/platform/audit/service';
import { projectSideAssignmentSchema } from '@/lib/validations/project-assignment';
import {
  AssignmentRuleError,
  assertAssignmentAllowed,
  assignmentInclude,
  serializeAssignment,
} from '@/lib/project-assignments';

type Ctx = { params: Promise<{ id: string; assignmentId: string }> };

async function findRow(projectId: number, assignmentId: number, companyId: number) {
  return prisma.projectAssignment.findFirst({
    where: { id: assignmentId, projectId, companyId },
    include: assignmentInclude,
  });
}

export async function PUT(request: NextRequest, { params }: Ctx) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { id, assignmentId } = await params;
  const projectId = parseInt(id);
  const recordId = parseInt(assignmentId);

  const existing = await findRow(projectId, recordId, scope.companyId);
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const parsed = projectSideAssignmentSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }
  const data = parsed.data;

  try {
    const record = await prisma.$transaction(async (tx) => {
      await assertAssignmentAllowed(tx, { companyId: scope.companyId, projectId, excludeId: recordId, ...data });
      return tx.projectAssignment.update({ where: { id: recordId }, data, include: assignmentInclude });
    });
    const out = serializeAssignment(record);
    await audit({
      companyId: scope.companyId,
      entityType: 'ProjectAssignment',
      entityId: record.id,
      entityRef: `${out.projectCode}/${empId(out)}`,
      action: 'UPDATE',
      actor: { userId: Number(request.headers.get('x-user-id')) || null },
      before: serializeAssignment(existing),
      after: out,
    });
    return NextResponse.json(out);
  } catch (err) {
    if (err instanceof AssignmentRuleError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }
}

export async function DELETE(request: NextRequest, { params }: Ctx) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { id, assignmentId } = await params;
  const projectId = parseInt(id);
  const recordId = parseInt(assignmentId);

  const existing = await findRow(projectId, recordId, scope.companyId);
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  await prisma.projectAssignment.delete({ where: { id: recordId } });
  const before = serializeAssignment(existing);
  await audit({
    companyId: scope.companyId,
    entityType: 'ProjectAssignment',
    entityId: recordId,
    entityRef: `${before.projectCode}/${empId(before)}`,
    action: 'DELETE',
    actor: { userId: Number(request.headers.get('x-user-id')) || null },
    before,
  });
  return NextResponse.json({ message: 'Deleted' });
}
