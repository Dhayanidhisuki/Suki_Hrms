import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { leaveMasterSchema } from '@/lib/validations/master';
import { creditLeaveTypeNow } from '@/lib/leaveAccrual';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const { id } = await params;
  const record = await prisma.leaveMaster.findFirst({ where: { id: parseInt(id), deletedAt: null } });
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
  const parsed = leaveMasterSchema.safeParse(await request.json());
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  if (!parsed.data.code) return NextResponse.json({ error: 'code is required' }, { status: 400 });

  const existing = await prisma.leaveMaster.findFirst({ where: { code: parsed.data.code, NOT: { id: parseInt(id), deletedAt: null } } });
  // A soft-deleted row still holds its code (the column is unique), so it blocks reuse too.
  if (existing) return NextResponse.json({ error: existing.deletedAt ? 'This code belongs to a deleted record — use a different code' : 'Code already exists' }, { status: 409 });

  const nameConflict = await prisma.leaveMaster.findFirst({ where: { name: parsed.data.name, deletedAt: null, NOT: { id: parseInt(id) } } });
  if (nameConflict) return NextResponse.json({ error: 'A leave type with this name already exists' }, { status: 409 });

  const record = await prisma.leaveMaster.update({ where: { id: parseInt(id) }, data: parsed.data });
  // Re-apply the (possibly changed) settings now, in the background, so balances update straight away.
  void creditLeaveTypeNow(record.id);
  return NextResponse.json(record);
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const { id } = await params;
  await prisma.leaveMaster.update({ where: { id: parseInt(id) }, data: { deletedAt: new Date(), isActive: false } });
  return NextResponse.json({ message: 'Soft-deleted' });
}
