import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { levelSchema } from '@/lib/validations/master';
import { typedOrNextCode } from '@/lib/master-code';

const gradeSelect = { grade: { select: { id: true, name: true } } };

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
  const gradeId = searchParams.get('gradeId');

  const where = {
    deletedAt: null,
    ...(status === 'active' ? { isActive: true } : status === 'inactive' ? { isActive: false } : {}),
    ...(gradeId ? { gradeId: parseInt(gradeId) } : {}),
    ...(search ? { OR: [{ code: { contains: search } }, { name: { contains: search } }] } : {}),
  };

  const [data, total] = await Promise.all([
    prisma.level.findMany({ where, skip: (page - 1) * limit, take: limit, orderBy: { createdAt: 'desc' }, include: gradeSelect }),
    prisma.level.count({ where }),
  ]);

  return NextResponse.json({ data, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
}

export async function POST(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const body = await request.json();
  const parsed = levelSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });

  const grade = await prisma.grade.findFirst({ where: { id: parsed.data.gradeId, deletedAt: null }, select: { id: true } });
  if (!grade) return NextResponse.json({ error: 'Grade not found' }, { status: 400 });

  // A typed code is kept; a blank one is generated (LVL001…). Globally unique scanning keeps the
  // per-grade unique constraint satisfied.
  const existingCodes = await prisma.level.findMany({ select: { code: true } });
  const resolved = typedOrNextCode(parsed.data.code, existingCodes.map((c) => c.code), 'LVL');
  if ('error' in resolved) return NextResponse.json({ error: resolved.error }, { status: 409 });
  const { code } = resolved;

  const record = await prisma.level.create({ data: { ...parsed.data, code }, include: gradeSelect });
  return NextResponse.json(record, { status: 201 });
}
