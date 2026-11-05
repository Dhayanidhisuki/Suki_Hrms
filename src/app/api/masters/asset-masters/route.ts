import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { typedOrNextCode } from '@/lib/master-code';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { assetMasterSchema } from '@/lib/validations/master';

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
    ...(search ? { OR: [{ code: { contains: search } }, { name: { contains: search } }] } : {}),
  };

  const [data, total] = await Promise.all([
    prisma.assetMaster.findMany({ where, skip: (page - 1) * limit, take: limit, orderBy: { createdAt: 'desc' } }),
    prisma.assetMaster.count({ where }),
  ]);

  return NextResponse.json({ data, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
}

export async function POST(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const body = await request.json();
  // A typed code is kept; a blank one gets the next in sequence (AST001, AST002…).
  const taken = await prisma.assetMaster.findMany({ select: { code: true } });
  const resolved = typedOrNextCode(body?.code, taken.map((r) => r.code), 'AST');
  if ('error' in resolved) return NextResponse.json({ error: resolved.error }, { status: 409 });
  const { code } = resolved;
  const parsed = assetMasterSchema.safeParse({ ...body, code });
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });

  const existing = await prisma.assetMaster.findUnique({ where: { code: parsed.data.code } });
  // A soft-deleted row still holds its code (the column is unique), so it blocks reuse too.
  if (existing) return NextResponse.json({ error: existing.deletedAt ? 'This code belongs to a deleted record — use a different code' : 'Code already exists' }, { status: 409 });

  const record = await prisma.assetMaster.create({ data: parsed.data });
  return NextResponse.json(record, { status: 201 });
}
