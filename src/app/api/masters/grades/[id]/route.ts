import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { gradeSchema } from '@/lib/validations/master';

const designationSelect = { designation: { select: { id: true, name: true } } };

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
  const parsed = gradeSchema.safeParse(await request.json());
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });

  const designation = await prisma.designation.findFirst({ where: { id: parsed.data.designationId, deletedAt: null }, select: { id: true } });
  if (!designation) return NextResponse.json({ error: 'Designation not found' }, { status: 400 });

  // Code is generated at create time and immutable — ignore what the form
  // echoes back rather than writing or dup-checking it.
  const { code: _ignored, ...data } = parsed.data;
  const record = await prisma.grade.update({ where: { id: parseInt(id) }, data, include: designationSelect });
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
