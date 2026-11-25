/**
 * PATCH /api/payroll/arrears/[id]/planned-month
 * Body: { plannedArrear: { year, month } | null }
 *
 * Sets or clears the payroll month this arrear is to be paid in. Not once applied.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { plannedPeriodError, plannedPeriodSchema } from '@/lib/plannedArrear';

const bodySchema = z.object({ plannedArrear: plannedPeriodSchema });

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkSpecificPermission(request, 'payroll.revision.approve');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { id } = await params;

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }
  const { plannedArrear } = parsed.data;

  const arrear = await prisma.salaryArrear.findFirst({
    where: { id: Number(id), companyId: scope.companyId },
    select: { status: true, salaryRevisionRequestId: true, salaryRevisionRequest: { select: { effectiveFrom: true } } },
  });
  if (!arrear) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (arrear.status === 'APPLIED') {
    return NextResponse.json({ error: 'This arrear has already been applied to payroll.' }, { status: 409 });
  }
  if (plannedArrear) {
    const plannedErr = await plannedPeriodError(scope.companyId, arrear.salaryRevisionRequest.effectiveFrom, plannedArrear);
    if (plannedErr) return NextResponse.json({ error: plannedErr }, { status: 400 });
  }

  await prisma.salaryRevisionRequest.update({
    where: { id: arrear.salaryRevisionRequestId },
    data: { plannedArrearYear: plannedArrear?.year ?? null, plannedArrearMonth: plannedArrear?.month ?? null },
  });
  return NextResponse.json({ plannedArrear });
}
