/**
 * GET  /api/masters/on-duty-policy — this company's On-Duty policy (or the defaults).
 * PUT  /api/masters/on-duty-policy — upsert this company's On-Duty policy.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { getCompanyId } from '@/lib/companyScope';
import { onDutyPolicySchema } from '@/lib/validations/master';
import { DEFAULT_ON_DUTY_POLICY } from '@/lib/onDutyPolicy';

export async function GET(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const record = await prisma.onDutyPolicy.findUnique({ where: { companyId: scope.companyId } });
  return NextResponse.json(record ?? DEFAULT_ON_DUTY_POLICY);
}

export async function PUT(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const parsed = onDutyPolicySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  const record = await prisma.onDutyPolicy.upsert({
    where: { companyId: scope.companyId },
    create: { ...parsed.data, companyId: scope.companyId },
    update: parsed.data,
  });
  return NextResponse.json(record);
}
