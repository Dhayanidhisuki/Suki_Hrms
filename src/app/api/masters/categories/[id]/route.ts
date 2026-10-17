import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { categorySchema } from '@/lib/validations/master';
import { SUB_CATEGORIES, allocateSubCategoryCodes, uniqueNames } from '@/lib/sub-categories';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const { id } = await params;
  const record = await prisma.category.findFirst({ where: { id: parseInt(id), deletedAt: null }, include: { subCategories: SUB_CATEGORIES } });
  if (!record) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return NextResponse.json(record);
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const { id } = await params;
  const parsed = categorySchema.safeParse(await request.json());
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });

  // Code is server-generated and never changes after creation — write only
  // the editable fields, ignoring whatever (if anything) the client sent for code.
  const categoryId = parseInt(id);
  const { subCategories, ...fields } = parsed.data;
  const record = await prisma.$transaction(async (tx) => {
    await tx.category.update({
      where: { id: categoryId },
      data: { name: fields.name, description: fields.description, isActive: fields.isActive },
    });
    // Sub-categories arrive as the full list of names: keep the ones still
    // listed, soft-delete the ones removed, restore a removed one that comes
    // back, create the rest. Employees hold the name on JobInfo, so their
    // records are untouched.
    if (subCategories !== undefined) {
      const wanted = uniqueNames(subCategories);
      const wantedKeys = new Set(wanted.map((n) => n.toLowerCase()));
      const existing = await tx.subCategory.findMany({ where: { categoryId }, select: { id: true, name: true, deletedAt: true, isActive: true } });
      const byKey = new Map(existing.map((e) => [e.name.toLowerCase(), e]));
      const remove = existing.filter((e) => !e.deletedAt && !wantedKeys.has(e.name.toLowerCase())).map((e) => e.id);
      if (remove.length) await tx.subCategory.updateMany({ where: { id: { in: remove } }, data: { deletedAt: new Date(), isActive: false } });
      const fresh = wanted.filter((name) => !byKey.has(name.toLowerCase()));
      const codes = await allocateSubCategoryCodes(tx, fresh.length);
      for (const name of wanted) {
        const hit = byKey.get(name.toLowerCase());
        if (!hit) await tx.subCategory.create({ data: { categoryId, name, code: codes[fresh.indexOf(name)] } });
        else if (hit.deletedAt || !hit.isActive || hit.name !== name) await tx.subCategory.update({ where: { id: hit.id }, data: { name, deletedAt: null, isActive: true } });
      }
    }
    return tx.category.findUniqueOrThrow({ where: { id: categoryId }, include: { subCategories: SUB_CATEGORIES } });
  });
  return NextResponse.json(record);
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const { id } = await params;
  await prisma.category.update({ where: { id: parseInt(id) }, data: { deletedAt: new Date(), isActive: false } });
  return NextResponse.json({ message: 'Soft-deleted' });
}
