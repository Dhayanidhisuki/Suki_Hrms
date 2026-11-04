/**
 * GET  /api/masters/state-pt-configs — list this company's state PT configs.
 * POST /api/masters/state-pt-configs — create a new state PT config.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { typedOrNextCode } from '@/lib/master-code';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { getCompanyId } from '@/lib/companyScope';
import { statePtConfigSchema } from '@/lib/validations/master';

export async function GET(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { searchParams } = new URL(request.url);
  const page = parseInt(searchParams.get('page') ?? '1');
  const limit = parseInt(searchParams.get('limit') ?? '20');

  const where = { companyId: scope.companyId };

  const [data, total] = await Promise.all([
    prisma.statePtConfig.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: [{ state: 'asc' }, { effectiveFrom: 'desc' }],
    }),
    prisma.statePtConfig.count({ where }),
  ]);

  return NextResponse.json({ data, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
}

export async function POST(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  // A typed code is kept unless this company already has it; blank gets the next SPT001, SPT002…
  const taken = await prisma.statePtConfig.findMany({ where: { companyId: scope.companyId }, select: { code: true } });
  const incoming = await request.json().catch(() => null);
  const resolved = typedOrNextCode(incoming?.code, taken.map((r) => r.code), 'SPT');
  if ('error' in resolved) return NextResponse.json({ error: resolved.error }, { status: 409 });
  const parsed = statePtConfigSchema.safeParse(incoming ? { ...incoming, code: resolved.code } : incoming);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  // (company, state, effectiveFrom) is unique.
  const clash = await prisma.statePtConfig.findFirst({ where: { companyId: scope.companyId, state: parsed.data.state, effectiveFrom: parsed.data.effectiveFrom } });
  if (clash) return NextResponse.json({ error: 'A PT config for this state already starts on this date' }, { status: 409 });

  const record = await prisma.statePtConfig.create({
    data: { ...parsed.data, companyId: scope.companyId },
  });

  return NextResponse.json(record, { status: 201 });
}
