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
import { checkDesk } from '@/lib/monthClose/server';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const permErr = await checkSpecificPermission(request, 'payroll.processing.approve');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const deskErr = await checkDesk(request, scope.companyId, 'reopen-run');
  if (deskErr) return deskErr;
  const { id } = await params;
  const runId = parseInt(id);

  const run = await prisma.payrollRun.findFirst({ where: { id: runId, companyId: scope.companyId } });
  if (!run) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }
  if (run.status !== 'APPROVED') {
    return NextResponse.json({ error: `Cannot reopen a run that is ${run.status}` }, { status: 409 });
  }

  // Once employees are processed into a batch (sent to Reports / paid) the
  // run cannot go back to Calculated — a recalculation would no longer match
  // what finance is paying.
  const batches = await prisma.payrollBatch.count({ where: { payrollRunId: runId } });
  if (batches > 0) {
    return NextResponse.json(
      { error: `Cannot reopen: ${batches} batch(es) of this run are already processed and sent to Reports. Held employees can still be released and processed in a new batch.` },
      { status: 409 },
    );
  }

  const updated = await prisma.payrollRun.update({
    where: { id: runId },
    data: { status: 'CALCULATED', approvedAt: null, approvedByUserId: null },
  });

  return NextResponse.json(updated);
}
