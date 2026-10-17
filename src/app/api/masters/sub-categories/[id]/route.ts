import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { subCategorySchema } from '@/lib/validations/master';

const categorySelect = { category: { select: { id: true, code: true, name: true } } };

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const { id } = await params;
  const record = await prisma.subCategory.findFirst({ where: { id: parseInt(id), deletedAt: null }, include: categorySelect });
  if (!record) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return NextResponse.json(record);
}

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const { id } = await params;
  const parsed = subCategorySchema.safeParse(await request.json());
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });

  const category = await prisma.category.findFirst({ where: { id: parsed.data.categoryId, deletedAt: null }, select: { id: true } });
  if (!category) return NextResponse.json({ error: 'Category not found' }, { status: 400 });

  const name = parsed.data.name.trim();
  const clash = await prisma.subCategory.findFirst({
    where: { categoryId: category.id, deletedAt: null, name: { equals: name }, NOT: { id: parseInt(id) } },
    select: { id: true },
  });
  if (clash) return NextResponse.json({ error: 'This category already has a sub-category with that name' }, { status: 409 });

  // Code is server-generated and never changes — write only the editable fields.
  const record = await prisma.subCategory.update({
    where: { id: parseInt(id) },
    data: { categoryId: category.id, name, description: parsed.data.description ?? null, isActive: parsed.data.isActive },
    include: categorySelect,
  });
  return NextResponse.json(record);
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const { id } = await params;
  await prisma.subCategory.update({ where: { id: parseInt(id) }, data: { deletedAt: new Date(), isActive: false } });
  return NextResponse.json({ message: 'Soft-deleted' });
}
