import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { assetMasterSchema } from '@/lib/validations/master';
import { readQuantityInput, setTypeQuantity } from '@/lib/assetRegister.server';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const { id } = await params;
  const record = await prisma.assetMaster.findFirst({ where: { id: parseInt(id), deletedAt: null } });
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
  const stored = await prisma.assetMaster.findFirst({ where: { id: parseInt(id) }, select: { code: true } });
  const incoming = await request.json();
  const parsed = assetMasterSchema.safeParse(incoming && stored ? { ...incoming, code: stored.code } : incoming);
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });

  const existing = await prisma.assetMaster.findFirst({ where: { code: parsed.data.code, NOT: { id: parseInt(id), deletedAt: null } } });
  // A soft-deleted row still holds its code (the column is unique), so it blocks reuse too.
  if (existing) return NextResponse.json({ error: existing.deletedAt ? 'This code belongs to a deleted record — use a different code' : 'Code already exists' }, { status: 409 });

  // Total Quantity (optional): adds or retires this company's idle units first,
  // so a refused change leaves the asset type untouched too.
  const qty = await readQuantityInput(request.headers, incoming);
  if (qty && 'error' in qty) return NextResponse.json({ error: qty.error }, { status: 400 });
  if (qty) {
    const stockError = await setTypeQuantity(qty.companyId, parseInt(id), qty.target, qty.unitId, qty.userId);
    if (stockError) return NextResponse.json({ error: stockError }, { status: 409 });
  }

  const record = await prisma.assetMaster.update({ where: { id: parseInt(id) }, data: parsed.data });
  return NextResponse.json(record);
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const { id } = await params;
  await prisma.assetMaster.update({ where: { id: parseInt(id) }, data: { deletedAt: new Date(), isActive: false } });
  return NextResponse.json({ message: 'Soft-deleted' });
}
