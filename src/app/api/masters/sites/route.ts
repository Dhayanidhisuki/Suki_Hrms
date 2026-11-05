/**
 * GET  /api/masters/sites — list Sites (paginated, soft-delete filtered)
 * POST /api/masters/sites — create a Site
 *
 * Site is a physical-location master, company-scoped like Unit but
 * deliberately not FK'd to it — see the model comment in schema.prisma.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { siteSchema } from '@/lib/validations/master';
import { siteHierarchyExtension } from '@/lib/validations/employee-master';
import { typedOrNextCode } from '@/lib/master-code';

export async function GET(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const { searchParams } = new URL(request.url);
  const page = parseInt(searchParams.get('page') ?? '1');
  const limit = parseInt(searchParams.get('limit') ?? '20');
  const search = searchParams.get('search') ?? '';
  // 'active' | 'inactive'; anything else (including absent) means no filter,
  // so an existing caller that never sends it keeps seeing every row.
  const status = searchParams.get('status');

  const where = {
    deletedAt: null,
    ...(status === 'active' ? { isActive: true } : status === 'inactive' ? { isActive: false } : {}),
    ...(search ? { OR: [{ code: { contains: search } }, { name: { contains: search } }, { city: { contains: search } }] } : {}),
  };

  const [data, total] = await Promise.all([
    prisma.site.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: { createdAt: 'desc' },
      include: { company: { select: { id: true, name: true } } },
    }),
    prisma.site.count({ where }),
  ]);

  return NextResponse.json({ data, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
}

export async function POST(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const body = await request.json();
  const parsed = siteSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });

  // BRD 01 §5.1: a Site sits under a Unit (optional, same company).
  const ext = siteHierarchyExtension.safeParse(body);
  if (!ext.success) return NextResponse.json({ error: 'Validation failed', details: ext.error.flatten() }, { status: 400 });
  const unitId = ext.data.unitId ?? null;
  if (unitId) {
    const unit = await prisma.unit.findFirst({ where: { id: unitId, companyId: parsed.data.companyId, deletedAt: null }, select: { id: true } });
    if (!unit) return NextResponse.json({ error: 'Unit not found in this company' }, { status: 400 });
  }

  // A code the admin typed is kept (unless taken); a blank one is the next SITE001, SITE002...
  // Soft-deleted rows count too — the unique index still holds their codes.
  const siblings = await prisma.site.findMany({ select: { code: true } });
  const resolved = typedOrNextCode(parsed.data.code, siblings.map((s) => s.code), 'SITE');
  if ('error' in resolved) return NextResponse.json({ error: resolved.error }, { status: 409 });

  const record = await prisma.site.create({ data: { ...parsed.data, code: resolved.code, unitId }, include: { company: { select: { id: true, name: true } } } });
  return NextResponse.json(record, { status: 201 });
}
