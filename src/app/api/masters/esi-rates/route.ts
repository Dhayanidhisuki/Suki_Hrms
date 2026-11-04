import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { typedOrNextCode } from '@/lib/master-code';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { esiRateSchema, validateSlabOverlap } from '@/lib/validations/master';

export async function GET(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const { searchParams } = new URL(request.url);
  const page = parseInt(searchParams.get('page') ?? '1');
  const limit = parseInt(searchParams.get('limit') ?? '20');
  const search = searchParams.get('search') ?? '';

  const where = { ...(search ? { code: { contains: search } } : {}) };

  const [data, total] = await Promise.all([
    prisma.esiRate.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: [{ code: 'asc' }, { effectiveFrom: 'desc' }],
      include: { components: { include: { salaryComponent: { select: { id: true, code: true, name: true } } } } },
    }),
    prisma.esiRate.count({ where }),
  ]);

  return NextResponse.json({ data, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
}

export async function POST(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const body = await request.json();
  // A typed code is kept unless already taken; blank gets the next ESI-<n>
  // (the format this page has always generated).
  const taken = await prisma.esiRate.findMany({ select: { code: true } });
  const resolved = typedOrNextCode(body?.code, taken.map((r) => r.code), 'ESI-', 1);
  if ('error' in resolved) return NextResponse.json({ error: resolved.error }, { status: 409 });
  const parsed = esiRateSchema.safeParse({ ...body, code: resolved.code });
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });

  const existing = await prisma.esiRate.findMany({ where: { code: parsed.data.code } });
  const overlapError = validateSlabOverlap(
    existing.map((r) => ({ id: r.id, effectiveFrom: r.effectiveFrom, effectiveTo: r.effectiveTo })),
    parsed.data.effectiveFrom,
    parsed.data.effectiveTo ?? null
  );
  if (overlapError) return NextResponse.json({ error: overlapError }, { status: 409 });

  const { components, ...rateFields } = parsed.data;
  const record = await prisma.esiRate.create({
    data: {
      ...rateFields,
      components: components?.length
        ? { create: components.map((c) => ({ salaryComponentId: c.salaryComponentId, calculationType: c.calculationType, value: c.value })) }
        : undefined,
    },
    include: { components: { include: { salaryComponent: { select: { id: true, code: true, name: true } } } } },
  });
  return NextResponse.json(record, { status: 201 });
}
