/**
 * GET  /api/masters/sub-categories?page&limit&search&status
 * POST /api/masters/sub-categories  { name, description?, isActive? }
 *
 * Sub Category is an independent simple master (Masters > Employee
 * Categories > Sub Categories tab) — not linked to a Category. The employee
 * form's Subcategory dropdown lists every active row; the employee's JobInfo
 * stores the chosen name, so renaming here does not rewrite employees.
 * Code is server-generated (SUB001…).
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { subCategorySchema } from '@/lib/validations/master';
import { nextSubCategoryCode } from '@/lib/sub-categories';

export async function GET(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const { searchParams } = new URL(request.url);
  const page = parseInt(searchParams.get('page') ?? '1');
  const limit = parseInt(searchParams.get('limit') ?? '20');
  const search = searchParams.get('search') ?? '';
  // 'active' | 'inactive'; anything else (including absent) means no filter.
  const status = searchParams.get('status');

  const where = {
    deletedAt: null,
    ...(status === 'active' ? { isActive: true } : status === 'inactive' ? { isActive: false } : {}),
    ...(search ? { OR: [{ code: { contains: search } }, { name: { contains: search } }] } : {}),
  };

  const [data, total] = await Promise.all([
    prisma.subCategory.findMany({ where, skip: (page - 1) * limit, take: limit, orderBy: { createdAt: 'desc' } }),
    prisma.subCategory.count({ where }),
  ]);

  return NextResponse.json({ data, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
}

export async function POST(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const parsed = subCategorySchema.safeParse(await request.json());
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });

  const name = parsed.data.name.trim();
  const clash = await prisma.subCategory.findFirst({ where: { deletedAt: null, name: { equals: name } }, select: { id: true } });
  if (clash) return NextResponse.json({ error: 'A sub-category with that name already exists' }, { status: 409 });

  const code = await nextSubCategoryCode();
  const record = await prisma.subCategory.create({
    data: { code, name, description: parsed.data.description ?? null, isActive: parsed.data.isActive },
  });
  return NextResponse.json(record, { status: 201 });
}
