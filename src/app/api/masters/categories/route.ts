import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { categorySchema } from '@/lib/validations/master';
import { nextSequentialCode } from '@/lib/master-code';
import { SUB_CATEGORIES, allocateSubCategoryCodes, uniqueNames } from '@/lib/sub-categories';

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
    prisma.category.findMany({ where, skip: (page - 1) * limit, take: limit, orderBy: { createdAt: 'desc' }, include: { subCategories: SUB_CATEGORIES } }),
    prisma.category.count({ where }),
  ]);

  return NextResponse.json({ data, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
}

export async function POST(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const body = await request.json();
  const parsed = categorySchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });

  // Code is always server-generated — ignore whatever (if anything) the
  // client sent. Scans all rows, deleted included, since code stays unique
  // even after a soft delete.
  const existing = await prisma.category.findMany({ select: { code: true } });
  const code = nextSequentialCode(existing.map((c) => c.code), 'CAT');

  const { subCategories, ...fields } = parsed.data;
  const subNames = uniqueNames(subCategories);
  const subCodes = await allocateSubCategoryCodes(prisma, subNames.length);
  const record = await prisma.category.create({
    data: { ...fields, code, subCategories: { create: subNames.map((name, i) => ({ name, code: subCodes[i] })) } },
    include: { subCategories: SUB_CATEGORIES },
  });
  return NextResponse.json(record, { status: 201 });
}
