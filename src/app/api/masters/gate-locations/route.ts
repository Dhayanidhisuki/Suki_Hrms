import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { getCompanyId } from '@/lib/companyScope';
import { typedOrNextCode } from '@/lib/master-code';
import { z } from 'zod';

const schema = z.object({
  code: z.string().max(20).optional(), // server-generated GATE01…
  name: z.string().min(1).max(100),
  description: z.string().max(300).optional().nullable(),
  isActive: z.boolean().optional(),
});

export async function GET(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { searchParams } = new URL(request.url);
  const page = parseInt(searchParams.get('page') ?? '1');
  const limit = parseInt(searchParams.get('limit') ?? '20');
  const search = searchParams.get('search') ?? '';
  const status = searchParams.get('status');

  const where = {
    companyId: scope.companyId,
    deletedAt: null,
    ...(status === 'active' ? { isActive: true } : status === 'inactive' ? { isActive: false } : {}),
    ...(search ? { OR: [{ code: { contains: search } }, { name: { contains: search } }] } : {}),
  };
  const [data, total] = await Promise.all([
    prisma.gateLocation.findMany({ where, skip: (page - 1) * limit, take: limit, orderBy: { createdAt: 'desc' } }),
    prisma.gateLocation.count({ where }),
  ]);
  return NextResponse.json({ data, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
}

export async function POST(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const parsed = schema.safeParse(await request.json());
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });

  const existingCodes = await prisma.gateLocation.findMany({
    where: { companyId: scope.companyId }, select: { code: true },
  });
  const resolved = typedOrNextCode(parsed.data.code, existingCodes.map((c) => c.code), 'GATE');
  if ('error' in resolved) return NextResponse.json({ error: resolved.error }, { status: 409 });
  const { code } = resolved;

  const record = await prisma.gateLocation.create({
    data: {
      companyId: scope.companyId,
      code,
      name: parsed.data.name,
      description: parsed.data.description || null,
      isActive: parsed.data.isActive ?? true,
    },
  });
  return NextResponse.json(record, { status: 201 });
}
