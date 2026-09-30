import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkVisitorPermission } from '@/lib/rbac-visitor';
import { getCompanyId } from '@/lib/companyScope';
import { z } from 'zod';

const updateSchema = z.object({
  visitorTypeValue: z.string().max(100).optional().or(z.literal('')),
  departmentId: z.coerce.number().int().positive().optional().or(z.literal('')),
  hostEmployeeId: z.coerce.number().int().positive().optional().or(z.literal('')),
  approverEmpId: z.coerce.number().int().positive().optional(),
  isActive: z.boolean().optional(),
});

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkVisitorPermission(request, 'edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { id } = await params;

  const existing = await prisma.visitorApprovalRule.findFirst({
    where: { id: parseInt(id), companyId: scope.companyId, deletedAt: null },
  });
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const parsed = updateSchema.safeParse(await request.json());
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  const d = parsed.data;

  const record = await prisma.visitorApprovalRule.update({
    where: { id: existing.id },
    data: {
      visitorTypeValue: d.visitorTypeValue !== undefined ? d.visitorTypeValue || null : undefined,
      departmentId: d.departmentId !== undefined ? d.departmentId || null : undefined,
      hostEmployeeId: d.hostEmployeeId !== undefined ? d.hostEmployeeId || null : undefined,
      approverEmpId: d.approverEmpId,
      isActive: d.isActive,
    },
  });
  return NextResponse.json(record);
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkVisitorPermission(request, 'edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { id } = await params;

  const existing = await prisma.visitorApprovalRule.findFirst({
    where: { id: parseInt(id), companyId: scope.companyId, deletedAt: null },
  });
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  await prisma.visitorApprovalRule.delete({ where: { id: existing.id } });
  return NextResponse.json({ message: 'Deleted successfully.' });
}
