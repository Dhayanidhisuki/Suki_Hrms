import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { gradeSchema } from '@/lib/validations/master';
import { nextSequentialCode } from '@/lib/master-code';

const designationSelect = {
  designation: { select: { id: true, name: true } },
  designationMappings: { select: { designation: { select: { id: true, name: true } } } },
};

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
  const designationId = searchParams.get('designationId');

  const where = {
    deletedAt: null,
    ...(status === 'active' ? { isActive: true } : status === 'inactive' ? { isActive: false } : {}),
    ...(designationId
      ? { OR: [{ designationId: parseInt(designationId) }, { designationMappings: { some: { designationId: parseInt(designationId) } } }] }
      : {}),
    ...(search ? { OR: [{ code: { contains: search } }, { name: { contains: search } }] } : {}),
  };

  const [data, total] = await Promise.all([
    prisma.grade.findMany({ where, skip: (page - 1) * limit, take: limit, orderBy: { createdAt: 'desc' }, include: designationSelect }),
    prisma.grade.count({ where }),
  ]);

  return NextResponse.json({ data, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
}

export async function POST(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const body = await request.json();
  const parsed = gradeSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });

  const { designationIds, code: requestedCode, ...data } = parsed.data;
  // A banded grade (designationIds sent) has no single designationId; a
  // legacy grade keeps the one it was given.
  const designationId = designationIds ? null : (data.designationId ?? null);

  const idsToCheck = designationIds ?? (designationId ? [designationId] : []);
  if (idsToCheck.length > 0) {
    const found = await prisma.designation.findMany({ where: { id: { in: idsToCheck }, deletedAt: null }, select: { id: true } });
    if (found.length !== idsToCheck.length) return NextResponse.json({ error: 'Designation not found' }, { status: 400 });
  }

  // The admin may type their own code; left blank, one is auto-generated
  // (GRD001…). Either way Grade.code is globally unique even after a soft
  // delete, so a typed code is checked against deleted rows too.
  const trimmedCode = requestedCode?.trim();
  let code: string;
  if (trimmedCode) {
    const existing = await prisma.grade.findFirst({ where: { code: trimmedCode }, select: { id: true } });
    if (existing) return NextResponse.json({ error: 'Validation failed', details: { fieldErrors: { code: ['Code already in use'] } } }, { status: 400 });
    code = trimmedCode;
  } else {
    const existingCodes = await prisma.grade.findMany({ select: { code: true } });
    code = nextSequentialCode(existingCodes.map((c) => c.code), 'GRD');
  }

  const record = await prisma.grade.create({
    data: {
      ...data,
      designationId,
      code,
      ...(designationIds ? { designationMappings: { create: designationIds.map((id) => ({ designationId: id })) } } : {}),
    },
    include: designationSelect,
  });
  return NextResponse.json(record, { status: 201 });
}
