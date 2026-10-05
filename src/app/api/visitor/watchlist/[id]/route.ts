import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkVisitorPermission } from '@/lib/rbac-visitor';
import { getCompanyId } from '@/lib/companyScope';
import { z } from 'zod';

const updateSchema = z.object({
  visitorName: z.string().max(100).optional().or(z.literal('')),
  mobileNo: z.string().regex(/^\d{10}$/).optional().or(z.literal('')),
  identityProofNumber: z.string().max(100).optional().or(z.literal('')),
  reason: z.string().min(1).max(500).optional(),
  isActive: z.boolean().optional(),
});

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkVisitorPermission(request, 'edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { id } = await params;

  const existing = await prisma.visitorWatchlist.findFirst({
    where: { id: parseInt(id), companyId: scope.companyId, deletedAt: null },
  });
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const parsed = updateSchema.safeParse(await request.json());
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });

  const d = parsed.data;
  const record = await prisma.visitorWatchlist.update({
    where: { id: existing.id },
    data: {
      visitorName: d.visitorName !== undefined ? d.visitorName || null : undefined,
      mobileNo: d.mobileNo !== undefined ? d.mobileNo || null : undefined,
      identityProofNumber: d.identityProofNumber !== undefined ? d.identityProofNumber || null : undefined,
      reason: d.reason,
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

  const existing = await prisma.visitorWatchlist.findFirst({
    where: { id: parseInt(id), companyId: scope.companyId, deletedAt: null },
  });
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  await prisma.visitorWatchlist.delete({ where: { id: existing.id } });
  return NextResponse.json({ message: 'Deleted successfully.' });
}
