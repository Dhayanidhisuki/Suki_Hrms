/**
 * GET  /api/masters/projects/[id]/assignments — employees assigned to a project
 * POST /api/masters/projects/[id]/assignments — assign an employee
 *
 * Project-side entry point for ProjectAssignment (the employee-side twin is
 * /api/employees/[id]/projects). Rules live in src/lib/project-assignments.ts.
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

type Ctx = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, { params }: Ctx) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { id } = await params;
  const projectId = parseInt(id);

  const project = await prisma.project.findFirst({ where: { id: projectId, companyId: scope.companyId, deletedAt: null }, select: { id: true } });
  if (!project) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const rows = await prisma.projectAssignment.findMany({
    where: { projectId, companyId: scope.companyId },
    include: assignmentInclude,
    orderBy: [{ effectiveFrom: 'desc' }, { id: 'desc' }],
  });
  return NextResponse.json({ data: rows.map(serializeAssignment) });
}

export async function POST(request: NextRequest, { params }: Ctx) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { id } = await params;
  const projectId = parseInt(id);

  const parsed = projectSideAssignmentSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }
  const data = parsed.data;

  try {
    const record = await prisma.$transaction(async (tx) => {
      await assertAssignmentAllowed(tx, { companyId: scope.companyId, projectId, ...data });
      return tx.projectAssignment.create({
        data: { companyId: scope.companyId, projectId, ...data },
        include: assignmentInclude,
      });
    });
    const out = serializeAssignment(record);
    await audit({
      companyId: scope.companyId,
      entityType: 'ProjectAssignment',
      entityId: record.id,
      entityRef: `${out.projectCode}/${empId(out)}`,
      action: 'CREATE',
      actor: { userId: Number(request.headers.get('x-user-id')) || null },
      after: out,
    });
    return NextResponse.json(out, { status: 201 });
  } catch (err) {
    if (err instanceof AssignmentRuleError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }
}
