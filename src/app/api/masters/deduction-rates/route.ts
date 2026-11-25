/**
 * GET  /api/masters/deduction-rates — this company's Deduction Rates
 *      catalog (paginated, versioned Pattern E rows).
 * POST /api/masters/deduction-rates — create a rate; app-layer overlap
 *      validation scoped to this company + code (Q5 pattern). The code gets a
 *      deduction Salary Component when it has none, so the payslip names it.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { getCompanyId } from '@/lib/companyScope';
import { deductionRateSchema, validateSlabOverlap } from '@/lib/validations/master';
import { deductionCodeFor, ensureDeductionComponent, firstIssue } from '@/lib/masters/deductionRate';

export async function GET(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { searchParams } = new URL(request.url);
  const page = parseInt(searchParams.get('page') ?? '1');
  const limit = parseInt(searchParams.get('limit') ?? '20');
  const search = searchParams.get('search') ?? '';

  const where = {
    companyId: scope.companyId,
    ...(search ? { OR: [{ code: { contains: search } }, { name: { contains: search } }] } : {}),
  };

  const [data, total] = await Promise.all([
    prisma.deductionRate.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: [{ code: 'asc' }, { effectiveFrom: 'desc' }],
    }),
    prisma.deductionRate.count({ where }),
  ]);

  return NextResponse.json({ data, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
}

export async function POST(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  // A typed code is kept; blank is derived from Name (e.g. "Canteen Deduction"
  // → CANTEEN_DEDUCTION) so it lines up with that SalaryComponent's code. One
  // code legitimately spans several versions here, so the clash check is the
  // effective-window overlap check below rather than a plain code-taken check.
  const incoming = await request.json().catch(() => null);
  const code =
    String(incoming?.code ?? '').trim() ||
    deductionCodeFor(
      incoming?.name,
      await prisma.deductionRate.findMany({ where: { companyId: scope.companyId }, select: { code: true, name: true } }),
    );
  const parsed = deductionRateSchema.safeParse(incoming ? { ...incoming, code } : incoming);
  if (!parsed.success) return NextResponse.json({ error: firstIssue(parsed.error), details: parsed.error.flatten() }, { status: 400 });

  const existing = await prisma.deductionRate.findMany({ where: { companyId: scope.companyId, code: parsed.data.code } });
  const overlapError = validateSlabOverlap(
    existing.map((r) => ({ id: r.id, effectiveFrom: r.effectiveFrom, effectiveTo: r.effectiveTo })),
    parsed.data.effectiveFrom,
    parsed.data.effectiveTo ?? null
  );
  if (overlapError) return NextResponse.json({ error: overlapError }, { status: 409 });

  const componentErr = await ensureDeductionComponent(scope.companyId, parsed.data.code, parsed.data.name);
  if (componentErr) return NextResponse.json({ error: componentErr }, { status: 409 });

  const record = await prisma.deductionRate.create({ data: { ...parsed.data, companyId: scope.companyId } });
  return NextResponse.json(record, { status: 201 });
}
