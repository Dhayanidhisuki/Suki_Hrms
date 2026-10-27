import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { professionalTaxSlabSchema } from '@/lib/validations/master';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const { id } = await params;
  const record = await prisma.professionalTaxSlab.findFirst({ where: { id: parseInt(id) } });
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
  // Code is fixed once created — keep the stored one whatever the client sends.
  const stored = await prisma.professionalTaxSlab.findFirst({ where: { id: parseInt(id) }, select: { code: true } });
  const incoming = await request.json();
  const parsed = professionalTaxSlabSchema.safeParse(incoming && stored ? { ...incoming, code: stored.code } : incoming);
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });

  const existing = await prisma.professionalTaxSlab.findFirst({ where: { code: parsed.data.code, NOT: { id: parseInt(id) } } });
  if (existing) return NextResponse.json({ error: 'Code already exists' }, { status: 409 });

  const record = await prisma.professionalTaxSlab.update({ where: { id: parseInt(id) }, data: parsed.data });
  return NextResponse.json(record);
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const { id } = await params;
  await prisma.professionalTaxSlab.update({ where: { id: parseInt(id) }, data: { isActive: false } });
  return NextResponse.json({ message: 'Deactivated' });
}
