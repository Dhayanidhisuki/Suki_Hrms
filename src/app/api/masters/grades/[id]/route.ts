import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { gradeSchema } from '@/lib/validations/master';

const designationSelect = {
  designation: { select: { id: true, name: true } },
  designationMappings: { select: { designation: { select: { id: true, name: true } } } },
};

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const { id } = await params;
  const record = await prisma.grade.findFirst({ where: { id: parseInt(id), deletedAt: null }, include: designationSelect });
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
  const gradeId = parseInt(id);
  const parsed = gradeSchema.safeParse(await request.json());
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });

  const { code: requestedCode, designationIds, ...data } = parsed.data;
  const designationId = designationIds ? null : (data.designationId ?? null);

  const idsToCheck = designationIds ?? (designationId ? [designationId] : []);
  if (idsToCheck.length > 0) {
    const found = await prisma.designation.findMany({ where: { id: { in: idsToCheck }, deletedAt: null }, select: { id: true } });
    if (found.length !== idsToCheck.length) return NextResponse.json({ error: 'Designation not found' }, { status: 400 });
  }

  // Code is editable (whether it was auto-generated or typed at create
  // time) — just kept unique, including against soft-deleted rows, same as
  // creation. Blank/unchanged leaves the existing code alone.
  let codeUpdate: { code?: string } = {};
  const trimmedCode = requestedCode?.trim();
  if (trimmedCode) {
    const existing = await prisma.grade.findFirst({ where: { code: trimmedCode, NOT: { id: gradeId } }, select: { id: true } });
    if (existing) return NextResponse.json({ error: 'Validation failed', details: { fieldErrors: { code: ['Code already in use'] } } }, { status: 400 });
    codeUpdate = { code: trimmedCode };
  }

  const record = await prisma.$transaction(async (tx) => {
    if (designationIds) {
      await tx.gradeDesignationMapping.deleteMany({ where: { gradeId } });
      if (designationIds.length > 0) {
        await tx.gradeDesignationMapping.createMany({ data: designationIds.map((designationId) => ({ gradeId, designationId })) });
      }
    }
    return tx.grade.update({ where: { id: gradeId }, data: { ...data, designationId, ...codeUpdate }, include: designationSelect });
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
  await prisma.grade.update({ where: { id: parseInt(id) }, data: { deletedAt: new Date(), isActive: false } });
  return NextResponse.json({ message: 'Soft-deleted' });
}
