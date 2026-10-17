/**
 * GET  /api/masters/sub-categories?page&limit&search&status&categoryId
 * POST /api/masters/sub-categories  { categoryId, name, description?, isActive? }
 *
 * Sub-categories sit under a Category (Masters > Categories > Sub Categories
 * tab). Code is server-generated (SUB001…). The employee's JobInfo stores
 * the sub-category by name, so renaming here does not rewrite employees.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { subCategorySchema } from '@/lib/validations/master';
import { allocateSubCategoryCodes } from '@/lib/sub-categories';

const categorySelect = { category: { select: { id: true, code: true, name: true } } };

export async function GET(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const { searchParams } = new URL(request.url);
  const page = parseInt(searchParams.get('page') ?? '1');
  const limit = parseInt(searchParams.get('limit') ?? '20');
  const search = searchParams.get('search') ?? '';
  // 'active' | 'inactive'; anything else (including absent) means no filter.
  const status = searchParams.get('status');
  const categoryId = searchParams.get('categoryId');

  const where = {
    deletedAt: null,
    ...(status === 'active' ? { isActive: true } : status === 'inactive' ? { isActive: false } : {}),
    ...(categoryId ? { categoryId: parseInt(categoryId) } : {}),
    ...(search ? { OR: [{ code: { contains: search } }, { name: { contains: search } }, { category: { name: { contains: search } } }] } : {}),
  };

  const [data, total] = await Promise.all([
    prisma.subCategory.findMany({ where, skip: (page - 1) * limit, take: limit, orderBy: { createdAt: 'desc' }, include: categorySelect }),
    prisma.subCategory.count({ where }),
  ]);

  return NextResponse.json({ data, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
}

export async function POST(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const parsed = subCategorySchema.safeParse(await request.json());
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });

  const category = await prisma.category.findFirst({ where: { id: parsed.data.categoryId, deletedAt: null }, select: { id: true } });
  if (!category) return NextResponse.json({ error: 'Category not found' }, { status: 400 });

  const name = parsed.data.name.trim();
  const clash = await prisma.subCategory.findFirst({ where: { categoryId: category.id, deletedAt: null, name: { equals: name } }, select: { id: true } });
  if (clash) return NextResponse.json({ error: 'This category already has a sub-category with that name' }, { status: 409 });

  const [code] = await allocateSubCategoryCodes(prisma, 1);
  const record = await prisma.subCategory.create({
    data: { categoryId: category.id, code, name, description: parsed.data.description ?? null, isActive: parsed.data.isActive },
    include: categorySelect,
  });
  return NextResponse.json(record, { status: 201 });
}
