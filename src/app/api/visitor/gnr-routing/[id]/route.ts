import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkVisitorPermission } from '@/lib/rbac-visitor';
import { getCompanyId } from '@/lib/companyScope';
import { z } from 'zod';

const schema = z.object({
  movementType: z.enum(['MATERIAL_INWARD', 'MATERIAL_OUTWARD', 'RETURNABLE', 'NON_RETURNABLE', 'SERVICE_REPAIR']),
  notifyEmpId: z.coerce.number().int().positive(),
  isActive: z.boolean().optional(),
});

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkVisitorPermission(request, 'edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { id } = await params;

  const recordId = Number(id);
  if (isNaN(recordId)) return NextResponse.json({ error: 'Invalid id' }, { status: 400 });
  const existing = await prisma.gNRNotificationRule.findFirst({ where: { id: recordId, companyId: scope.companyId, deletedAt: null } });
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const parsed = schema.safeParse(await request.json());
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });

  const emp = await prisma.employee.findFirst({
    where: { id: parsed.data.notifyEmpId, companyId: scope.companyId, deletedAt: null },
    select: { id: true },
  });
  if (!emp) return NextResponse.json({ error: 'Notify employee not found in this company' }, { status: 400 });

  return NextResponse.json(await prisma.gNRNotificationRule.update({
    where: { id: recordId },
    data: { movementType: parsed.data.movementType, notifyEmpId: parsed.data.notifyEmpId, isActive: parsed.data.isActive ?? true },
  }));
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkVisitorPermission(request, 'edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { id } = await params;

  const recordId = Number(id);
  if (isNaN(recordId)) return NextResponse.json({ error: 'Invalid id' }, { status: 400 });
  const existing = await prisma.gNRNotificationRule.findFirst({ where: { id: recordId, companyId: scope.companyId, deletedAt: null } });
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  await prisma.gNRNotificationRule.delete({ where: { id: recordId } });
  return NextResponse.json({ ok: true });
}
