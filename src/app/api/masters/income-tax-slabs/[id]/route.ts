import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { incomeTaxSlabSchema } from '@/lib/validations/master';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const { id } = await params;
  const record = await prisma.incomeTaxSlab.findFirst({ where: { id: parseInt(id) } });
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
  const parsed = incomeTaxSlabSchema.safeParse(await request.json());
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });

  const existing = await prisma.incomeTaxSlab.findFirst({ where: { code: parsed.data.code, NOT: { id: parseInt(id) } } });
  if (existing) return NextResponse.json({ error: 'Code already exists' }, { status: 409 });

  if (parsed.data.maxIncome !== null && parsed.data.maxIncome !== undefined && parsed.data.maxIncome <= parsed.data.minIncome) {
    return NextResponse.json({ error: 'Max income must be greater than min income' }, { status: 400 });
  }

  const record = await prisma.incomeTaxSlab.update({ where: { id: parseInt(id) }, data: parsed.data });
  return NextResponse.json(record);
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const { id } = await params;
  await prisma.incomeTaxSlab.update({ where: { id: parseInt(id) }, data: { isActive: false } });
  return NextResponse.json({ message: 'Deactivated' });
}
