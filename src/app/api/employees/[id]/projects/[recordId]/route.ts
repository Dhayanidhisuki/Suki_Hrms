/**
 * PUT    /api/employees/[id]/projects/[recordId] — edit a project assignment
 * DELETE /api/employees/[id]/projects/[recordId] — remove it
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkEmployeePermission } from '@/lib/rbac-employee';
import { logActivity } from '@/lib/activity-log';
import { employeeSideAssignmentSchema } from '@/lib/validations/project-assignment';
import {
  AssignmentRuleError,
  assertAssignmentAllowed,
  assignmentInclude,
  serializeAssignment,
} from '@/lib/project-assignments';

type Ctx = { params: Promise<{ id: string; recordId: string }> };

export async function PUT(request: NextRequest, { params }: Ctx) {
  const permErr = await checkEmployeePermission(request);
  if (permErr) return permErr;
  const { id, recordId } = await params;
  const employeeId = parseInt(id);
  const rowId = parseInt(recordId);
  const performedByUserId = Number(request.headers.get('x-user-id')) || null;

  const existing = await prisma.projectAssignment.findFirst({ where: { id: rowId, employeeId }, include: assignmentInclude });
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const parsed = employeeSideAssignmentSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }
  const data = parsed.data;

  try {
    const record = await prisma.$transaction(async (tx) => {
      await assertAssignmentAllowed(tx, { companyId: existing.companyId, employeeId, excludeId: rowId, ...data });
      const updated = await tx.projectAssignment.update({ where: { id: rowId }, data, include: assignmentInclude });
      await logActivity(tx, {
        employeeId,
        activityType: 'project_assignment_updated',
        module: 'projects',
        performedByUserId,
        oldValue: serializeAssignment(existing),
        newValue: serializeAssignment(updated),
        relatedRecordId: rowId,
      });
      return updated;
    });
    return NextResponse.json(serializeAssignment(record));
  } catch (err) {
    if (err instanceof AssignmentRuleError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }
}

export async function DELETE(request: NextRequest, { params }: Ctx) {
  const permErr = await checkEmployeePermission(request);
  if (permErr) return permErr;
  const { id, recordId } = await params;
  const employeeId = parseInt(id);
  const rowId = parseInt(recordId);
  const performedByUserId = Number(request.headers.get('x-user-id')) || null;

  const existing = await prisma.projectAssignment.findFirst({ where: { id: rowId, employeeId }, include: assignmentInclude });
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  await prisma.$transaction(async (tx) => {
    await tx.projectAssignment.delete({ where: { id: rowId } });
    await logActivity(tx, {
      employeeId,
      activityType: 'project_unassigned',
      module: 'projects',
      performedByUserId,
      oldValue: serializeAssignment(existing),
      relatedRecordId: rowId,
    });
  });
  return NextResponse.json({ message: 'Deleted' });
}
