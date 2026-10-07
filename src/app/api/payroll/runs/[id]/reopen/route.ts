/**
 * POST /api/payroll/runs/[id]/reopen — APPROVED -> CALCULATED.
 *
 * Undoes an approval so the run can be recalculated and re-approved.
 * Blocked once LOCKED/POSTED (same point-of-no-return as the Lock button).
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const permErr = await checkSpecificPermission(request, 'payroll.processing.approve');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { id } = await params;
  const runId = parseInt(id);

  const run = await prisma.payrollRun.findFirst({ where: { id: runId, companyId: scope.companyId } });
  if (!run) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }
  if (run.status !== 'APPROVED') {
    return NextResponse.json({ error: `Cannot reopen a run that is ${run.status}` }, { status: 409 });
  }

  const updated = await prisma.payrollRun.update({
    where: { id: runId },
    data: { status: 'CALCULATED', approvedAt: null, approvedByUserId: null },
  });

  return NextResponse.json(updated);
}
