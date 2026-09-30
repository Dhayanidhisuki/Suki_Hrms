import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkVisitorPermission } from '@/lib/rbac-visitor';
import { getCompanyId } from '@/lib/companyScope';
import { z } from 'zod';

const schema = z.object({
  visitorName: z.string().max(100).optional().or(z.literal('')),
  mobileNo: z.string().regex(/^\d{10}$/).optional().or(z.literal('')),
  identityProofNumber: z.string().max(100).optional().or(z.literal('')),
  reason: z.string().min(1).max(500),
  isActive: z.boolean().optional(),
});

export async function GET(request: NextRequest) {
  const permErr = await checkVisitorPermission(request, 'view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { searchParams } = new URL(request.url);
  const status = searchParams.get('status');
  const data = await prisma.visitorWatchlist.findMany({
    where: {
      companyId: scope.companyId, deletedAt: null,
      ...(status === 'active' ? { isActive: true } : status === 'inactive' ? { isActive: false } : {}),
    },
    orderBy: { createdAt: 'desc' },
  });
  return NextResponse.json({ data });
}

export async function POST(request: NextRequest) {
  const permErr = await checkVisitorPermission(request, 'edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const parsed = schema.safeParse(await request.json());
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });

  const d = parsed.data;
  if (!d.mobileNo && !d.identityProofNumber && !d.visitorName) {
    return NextResponse.json({ error: 'Provide a mobile number, ID proof number, or name to match on' }, { status: 400 });
  }

  const record = await prisma.visitorWatchlist.create({
    data: {
      companyId: scope.companyId,
      visitorName: d.visitorName || null,
      mobileNo: d.mobileNo || null,
      identityProofNumber: d.identityProofNumber || null,
      reason: d.reason,
      isActive: d.isActive ?? true,
    },
  });
  return NextResponse.json(record, { status: 201 });
}
