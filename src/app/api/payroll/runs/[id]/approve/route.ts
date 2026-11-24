/**
 * POST /api/payroll/runs/[id]/approve — DRAFT/CALCULATED -> APPROVED.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { checkDesk } from '@/lib/monthClose/server';
import { capturePayslipFacts } from '@/lib/payroll/payslip-facts';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const permErr = await checkSpecificPermission(request, 'payroll.processing.approve');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const deskErr = await checkDesk(request, scope.companyId, 'approve');
  if (deskErr) return deskErr;
  const { id } = await params;
  const runId = parseInt(id);

  const run = await prisma.payrollRun.findFirst({ where: { id: runId, companyId: scope.companyId } });
  if (!run) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }
  if (run.status !== 'DRAFT' && run.status !== 'CALCULATED' && run.status !== 'VALIDATED' && run.status !== 'SUBMITTED') {
    return NextResponse.json({ error: `Cannot approve a run that is ${run.status}` }, { status: 409 });
  }
  if (run.status === 'DRAFT') {
    return NextResponse.json({ error: 'Calculate the run before approving it' }, { status: 400 });
  }

  // Held employees no longer block approval (2026-11-18): HR processes the
  // rest now and the held ones in a later batch. A run with nobody payable is
  // still refused — approving it would only lock in zero figures.
  const okCount = await prisma.payrollLine.count({ where: { payrollRunId: runId, status: 'OK' } });
  if (okCount === 0) {
    return NextResponse.json(
      { error: 'Cannot approve: no employee is ready to pay — every line is on hold. Resolve the hold reasons (e.g. verify attendance) and recalculate first.' },
      { status: 409 }
    );
  }

  const userId = Number(request.headers.get('x-user-id'));
  const updated = await prisma.payrollRun.update({
    where: { id: runId },
    data: { status: 'APPROVED', approvedAt: new Date(), approvedByUserId: userId },
  });
  // Bank account + leave balances as of approval, for the payslip (never fails the approval).
  await capturePayslipFacts(runId);

  return NextResponse.json(updated);
}
