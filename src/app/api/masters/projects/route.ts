/**
 * GET  /api/masters/projects — list (search / pagination), company-scoped.
 * POST /api/masters/projects — create a customer project for cost allocation
 *      (KUN project-costing sheet projects, e.g. Ametek / Amphenol / Circor).
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { typedOrNextCode } from '@/lib/master-code';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { getCompanyId } from '@/lib/companyScope';
import { projectSchema } from '@/lib/validations/employee-master';
import { audit } from '@/lib/platform/audit/service';
import { liveAssignmentWhere } from '@/lib/project-assignments';

export async function GET(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { searchParams } = new URL(request.url);
  const page = Math.max(1, parseInt(searchParams.get('page') ?? '1') || 1);
  const limit = Math.min(500, Math.max(1, parseInt(searchParams.get('limit') ?? '20') || 20));
  const search = searchParams.get('search') ?? '';

  const where = {
    companyId: scope.companyId,
    deletedAt: null,
    ...(search ? { OR: [{ code: { contains: search } }, { name: { contains: search } }, { clientName: { contains: search } }] } : {}),
  };

  const [rows, total] = await Promise.all([
    prisma.project.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: { code: 'asc' },
      // Employees assigned today or later — drives the "Assigned" column on Masters → Projects.
      include: { _count: { select: { assignments: { where: liveAssignmentWhere() } } } },
    }),
    prisma.project.count({ where }),
  ]);

  return NextResponse.json({
    data: rows.map(({ _count, ...r }) => ({ ...r, description: null, assignedCount: _count.assignments })),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  });
}

export async function POST(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  // A typed code is kept; a blank one gets the next in sequence (PRJ001, PRJ002…).
  const taken = await prisma.project.findMany({ where: { companyId: scope.companyId }, select: { code: true } });
  const incoming = await request.json().catch(() => null);
  const resolved = typedOrNextCode(incoming?.code, taken.map((r) => r.code), 'PRJ');
  if ('error' in resolved) return NextResponse.json({ error: resolved.error }, { status: 409 });
  const { code } = resolved;
  const parsed = projectSchema.safeParse(incoming ? { ...incoming, code } : incoming);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }
  const data = parsed.data;

  const dup = await prisma.project.findUnique({ where: { companyId_code: { companyId: scope.companyId, code: data.code } } });
  if (dup) return NextResponse.json({ error: 'Project code already exists in this company' }, { status: 409 });

  const record = await prisma.project.create({
    data: {
      companyId: scope.companyId,
      code: data.code,
      name: data.name,
      clientName: data.clientName ?? null,
      isActive: data.isActive,
    },
  });
  await audit({
    companyId: scope.companyId,
    entityType: 'Project',
    entityId: record.id,
    entityRef: record.code,
    action: 'CREATE',
    actor: { userId: Number(request.headers.get('x-user-id')) || null },
    after: record,
  });
  return NextResponse.json(record, { status: 201 });
}
