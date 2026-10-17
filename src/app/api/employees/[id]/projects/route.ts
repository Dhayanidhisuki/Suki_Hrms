/**
 * GET  /api/employees/[id]/projects — projects this employee is assigned to
 * POST /api/employees/[id]/projects — assign the employee to a project
 *
 * Employee-side entry point for ProjectAssignment (twin of
 * /api/masters/projects/[id]/assignments). Same rules, same shape — backs the
 * profile's Projects tab via RepeatableListTab.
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

type Ctx = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, { params }: Ctx) {
  const permErr = await checkEmployeePermission(request);
  if (permErr) return permErr;
  const { id } = await params;
  const employeeId = parseInt(id);

  const rows = await prisma.projectAssignment.findMany({
    where: { employeeId },
    include: assignmentInclude,
    orderBy: [{ effectiveFrom: 'desc' }, { id: 'desc' }],
  });
  return NextResponse.json({ data: rows.map(serializeAssignment) });
}

export async function POST(request: NextRequest, { params }: Ctx) {
  const permErr = await checkEmployeePermission(request);
  if (permErr) return permErr;
  const { id } = await params;
  const employeeId = parseInt(id);
  const performedByUserId = Number(request.headers.get('x-user-id')) || null;

  const employee = await prisma.employee.findFirst({ where: { id: employeeId, deletedAt: null }, select: { id: true, companyId: true } });
  if (!employee) return NextResponse.json({ error: 'Employee not found' }, { status: 404 });

  const parsed = employeeSideAssignmentSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }
  const data = parsed.data;

  try {
    const record = await prisma.$transaction(async (tx) => {
      await assertAssignmentAllowed(tx, { companyId: employee.companyId, employeeId, ...data });
      const created = await tx.projectAssignment.create({
        data: { companyId: employee.companyId, employeeId, ...data },
        include: assignmentInclude,
      });
      await logActivity(tx, {
        employeeId,
        activityType: 'project_assigned',
        module: 'projects',
        performedByUserId,
        newValue: { projectId: data.projectId, contributionPercent: data.contributionPercent, effectiveFrom: data.effectiveFrom, effectiveTo: data.effectiveTo },
        relatedRecordId: created.id,
      });
      return created;
    });
    return NextResponse.json(serializeAssignment(record), { status: 201 });
  } catch (err) {
    if (err instanceof AssignmentRuleError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }
}
