import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { typedOrNextCode } from '@/lib/master-code';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { incomeTaxSlabSchema } from '@/lib/validations/master';

export async function GET(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const { searchParams } = new URL(request.url);
  const page = parseInt(searchParams.get('page') ?? '1');
  const limit = parseInt(searchParams.get('limit') ?? '20');
  const search = searchParams.get('search') ?? '';

  const where = {
    ...(search ? { code: { contains: search } } : {}),
  };

  const [data, total] = await Promise.all([
    prisma.incomeTaxSlab.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: [{ financialYear: 'desc' }, { regime: 'asc' }, { minIncome: 'asc' }],
    }),
    prisma.incomeTaxSlab.count({ where }),
  ]);

  return NextResponse.json({ data, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
}

export async function POST(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const body = await request.json();
  // A typed code is kept unless already taken; blank gets the next ITS001, ITS002…
  const taken = await prisma.incomeTaxSlab.findMany({ select: { code: true } });
  const resolved = typedOrNextCode(body?.code, taken.map((r) => r.code), 'ITS');
  if ('error' in resolved) return NextResponse.json({ error: resolved.error }, { status: 409 });
  const parsed = incomeTaxSlabSchema.safeParse({ ...body, code: resolved.code });
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });

  if (parsed.data.maxIncome !== null && parsed.data.maxIncome !== undefined && parsed.data.maxIncome <= parsed.data.minIncome) {
    return NextResponse.json({ error: 'Max income must be greater than min income' }, { status: 400 });
  }

  const record = await prisma.incomeTaxSlab.create({ data: parsed.data });
  return NextResponse.json(record, { status: 201 });
}
