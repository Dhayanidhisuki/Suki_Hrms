/**
 * GET  /api/masters/bank-file-templates — list this company's bank file templates.
 * POST /api/masters/bank-file-templates — create a new bank file template.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { typedOrNextCode } from '@/lib/master-code';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { getCompanyId } from '@/lib/companyScope';
import { bankFileTemplateSchema } from '@/lib/validations/master';
import { firstIssue } from '@/lib/masters/deductionRate';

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
    prisma.bankFileTemplate.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: [{ bankName: 'asc' }, { code: 'asc' }],
    }),
    prisma.bankFileTemplate.count({ where }),
  ]);

  return NextResponse.json({ data, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
}

export async function POST(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  // A typed code is kept unless this company already has it; blank gets the next BFT001, BFT002…
  const taken = await prisma.bankFileTemplate.findMany({ where: { companyId: scope.companyId }, select: { code: true } });
  const incoming = await request.json().catch(() => null);
  const resolved = typedOrNextCode(incoming?.code, taken.map((r) => r.code), 'BFT');
  if ('error' in resolved) return NextResponse.json({ error: resolved.error }, { status: 409 });
  const parsed = bankFileTemplateSchema.safeParse(incoming ? { ...incoming, code: resolved.code } : incoming);
  if (!parsed.success) {
    return NextResponse.json({ error: firstIssue(parsed.error), details: parsed.error.flatten() }, { status: 400 });
  }

  // (company, code) is unique.
  const clash = await prisma.bankFileTemplate.findFirst({ where: { companyId: scope.companyId, code: parsed.data.code } });
  if (clash) return NextResponse.json({ error: 'Code already exists' }, { status: 409 });

  const record = await prisma.bankFileTemplate.create({
    data: { ...parsed.data, companyId: scope.companyId },
  });

  return NextResponse.json(record, { status: 201 });
}
