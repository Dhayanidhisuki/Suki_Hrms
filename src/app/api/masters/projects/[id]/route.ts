/**
 * GET / PUT / DELETE (soft) /api/masters/projects/[id] — company-scoped.
 * Deactivation / deletion is blocked while the project has any employee
 * allocation rows (project-cost history must stay resolvable) or any current /
 * future ProjectAssignment.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { getCompanyId } from '@/lib/companyScope';
import { projectSchema } from '@/lib/validations/employee-master';
import { audit } from '@/lib/platform/audit/service';
import { liveAssignmentWhere } from '@/lib/project-assignments';

type Ctx = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, { params }: Ctx) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { id } = await params;

  const record = await prisma.project.findFirst({ where: { id: parseInt(id), companyId: scope.companyId, deletedAt: null } });
  if (!record) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return NextResponse.json(record);
}

export async function PUT(request: NextRequest, { params }: Ctx) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { id } = await params;
  const recordId = parseInt(id);

  const existing = await prisma.project.findFirst({ where: { id: recordId, companyId: scope.companyId, deletedAt: null } });
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  // Code is fixed once created — keep the stored one whatever the client sends.
  const stored = await prisma.project.findFirst({ where: { id: recordId }, select: { code: true } });
  const incoming = await request.json().catch(() => null);
  const parsed = projectSchema.safeParse(incoming && stored ? { ...incoming, code: stored.code } : incoming);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }
  const data = parsed.data;

  if (data.code !== existing.code) {
    const dup = await prisma.project.findUnique({ where: { companyId_code: { companyId: scope.companyId, code: data.code } } });
    if (dup) return NextResponse.json({ error: 'Project code already exists in this company' }, { status: 409 });
  }
  if (!data.isActive && existing.isActive) {
    const used = await prisma.employeeProjectAllocation.count({ where: { projectId: recordId } });
    if (used > 0) return NextResponse.json({ error: `Cannot deactivate: ${used} employee allocation(s) reference this project` }, { status: 409 });
    const assigned = await prisma.projectAssignment.count({ where: { projectId: recordId, ...liveAssignmentWhere() } });
    if (assigned > 0) return NextResponse.json({ error: `Cannot deactivate: ${assigned} employee(s) are currently assigned to this project` }, { status: 409 });
  }

  const record = await prisma.project.update({
    where: { id: recordId },
    data: { code: data.code, name: data.name, clientName: data.clientName ?? null, isActive: data.isActive },
  });
  await audit({
    companyId: scope.companyId,
    entityType: 'Project',
    entityId: record.id,
    entityRef: record.code,
    action: 'UPDATE',
    actor: { userId: Number(request.headers.get('x-user-id')) || null },
    before: existing,
    after: record,
  });
  return NextResponse.json(record);
}

export async function DELETE(request: NextRequest, { params }: Ctx) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { id } = await params;
  const recordId = parseInt(id);

  const existing = await prisma.project.findFirst({ where: { id: recordId, companyId: scope.companyId, deletedAt: null } });
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const used = await prisma.employeeProjectAllocation.count({ where: { projectId: recordId } });
  if (used > 0) return NextResponse.json({ error: `Cannot delete: ${used} employee allocation(s) reference this project` }, { status: 409 });
  const assigned = await prisma.projectAssignment.count({ where: { projectId: recordId, ...liveAssignmentWhere() } });
  if (assigned > 0) return NextResponse.json({ error: `Cannot delete: ${assigned} employee(s) are currently assigned to this project` }, { status: 409 });

  await prisma.project.update({ where: { id: recordId }, data: { deletedAt: new Date(), isActive: false } });
  await audit({
    companyId: scope.companyId,
    entityType: 'Project',
    entityId: recordId,
    entityRef: existing.code,
    action: 'SOFT_DELETE',
    actor: { userId: Number(request.headers.get('x-user-id')) || null },
    before: existing,
  });
  return NextResponse.json({ message: 'Soft-deleted' });
}
