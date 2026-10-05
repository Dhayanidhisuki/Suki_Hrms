import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { tdsSlabSchema } from '@/lib/validations/master';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const { id } = await params;
  const record = await prisma.tDSSlab.findFirst({ where: { id: parseInt(id) } });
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
  const parsed = tdsSlabSchema.safeParse(await request.json());
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });

  const existing = await prisma.tDSSlab.findFirst({ where: { code: parsed.data.code, NOT: { id: parseInt(id) } } });
  if (existing) return NextResponse.json({ error: 'Code already exists' }, { status: 409 });

  const record = await prisma.tDSSlab.update({ where: { id: parseInt(id) }, data: parsed.data });
  return NextResponse.json(record);
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const { id } = await params;
  // Hard delete — nothing FK-references a slab row; payroll stores the
  // computed TDS on the payslip, not a slab pointer. To retire a slab
  // version without deleting it, set its Effective To date instead.
  const existing = await prisma.tDSSlab.findUnique({ where: { id: parseInt(id) } });
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  await prisma.tDSSlab.delete({ where: { id: parseInt(id) } });
  return NextResponse.json({ message: 'Deleted' });
}
