/**
 * POST /api/payroll/manual-arrears/[id]/apply
 * Body: { payrollRunId: number }
 *
 * Applies an approved manual arrear to a payroll run as an ad-hoc
 * PayrollLineComponent on the employee's payroll line
 * (src/lib/manualArrearApply.ts). Guards: arrear APPROVED, target run
 * editable, and a payroll line there that is not processed yet.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { applyManualArrearToPayroll } from '@/lib/manualArrearApply';

const bodySchema = z.object({ payrollRunId: z.coerce.number().int().positive() });

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const permErr = await checkSpecificPermission(request, 'payroll.processing.manage');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { id } = await params;
  const arrearId = parseInt(id);

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'payrollRunId required' }, { status: 400 });
  }

  const arrear = await prisma.manualArrear.findFirst({
    where: { id: arrearId, companyId: scope.companyId },
    select: { id: true },
  });
  if (!arrear) return NextResponse.json({ error: 'Arrear not found' }, { status: 404 });

  // Verify the payroll run belongs to this company.
  const run = await prisma.payrollRun.findFirst({
    where: { id: parsed.data.payrollRunId, companyId: scope.companyId },
    select: { id: true },
  });
  if (!run) return NextResponse.json({ error: 'Payroll run not found' }, { status: 404 });

  try {
    return NextResponse.json(await applyManualArrearToPayroll(arrear.id, run.id));
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 409 });
  }
}
