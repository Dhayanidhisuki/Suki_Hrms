/**
 * POST /api/payroll/runs/[id]/lines/mark-processed
 *
 * Finance's "salary credited" step, used from Reports > Payroll > Overall
 * Salary Processing: after the bank credit, the pending lines are marked
 * PROCESSED here and Salary Processing shows the same status at once (it is
 * the same PayrollLine.status), with no message to HR needed.
 *
 * Body: { lineIds: number[], paymentDate?: 'YYYY-MM-DD', reference?: string }
 *
 * Differs from lines/bulk-status (HR's toolbar) on purpose:
 *   - only OK → PROCESSED. It cannot hold, release or un-process a line, and
 *     changes no amount.
 *   - the run must be APPROVED, LOCKED or POSTED — salary is never marked
 *     credited on a run that could still be recalculated.
 *   - HOLD lines are refused; lines already PROCESSED are skipped.
 *   - who, when, the payment date and the bank reference go to the audit log.
 *
 * Permission: payroll.processing.approve.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { audit } from '@/lib/platform/audit/service';

const bodySchema = z.object({
  lineIds: z.array(z.number().int().positive()).min(1).max(5000),
  paymentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  reference: z.string().trim().max(100).optional(),
});

const PAYABLE_RUN = ['APPROVED', 'LOCKED', 'POSTED'];

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkSpecificPermission(request, 'payroll.processing.approve');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { id } = await params;
  const runId = parseInt(id, 10);
  if (!Number.isInteger(runId)) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const run = await prisma.payrollRun.findFirst({ where: { id: runId, companyId: scope.companyId } });
  if (!run) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (!PAYABLE_RUN.includes(run.status)) {
    return NextResponse.json(
      { error: `This payroll run is ${run.status}. It must be approved before salary can be marked as processed.` },
      { status: 409 },
    );
  }

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }
  const { lineIds, paymentDate, reference } = parsed.data;

  const lines = await prisma.payrollLine.findMany({
    where: { id: { in: lineIds }, payrollRunId: runId },
    select: { id: true, status: true },
  });
  if (lines.length !== new Set(lineIds).size) {
    return NextResponse.json({ error: 'Some lines do not belong to this run' }, { status: 400 });
  }
  const onHold = lines.filter((l) => l.status === 'HOLD').length;
  if (onHold > 0) {
    return NextResponse.json(
      { error: `${onHold} of the selected employees are on hold. HR must release the hold in Salary Processing first.` },
      { status: 409 },
    );
  }

  const pending = lines.filter((l) => l.status === 'OK').map((l) => l.id);
  const already = lines.length - pending.length;
  if (pending.length > 0) {
    // status: 'OK' again in the WHERE, so a line HR put on hold a moment ago is not overwritten.
    const res = await prisma.payrollLine.updateMany({
      where: { id: { in: pending }, payrollRunId: runId, status: 'OK' },
      data: { status: 'PROCESSED' },
    });
    const userId = Number(request.headers.get('x-user-id')) || null;
    const employeeId = Number(request.headers.get('x-employee-id')) || null;
    await audit({
      companyId: scope.companyId,
      entityType: 'PayrollRun',
      entityId: runId,
      entityRef: `${run.year}-${String(run.month).padStart(2, '0')}`,
      action: 'MARK_PROCESSED',
      actor: { userId, employeeId, source: 'user' },
      after: { lines: res.count, paymentDate: paymentDate ?? null, reference: reference || null, from: 'reports' },
      remark: `Salary marked as processed for ${res.count} employee(s)${paymentDate ? `, paid on ${paymentDate}` : ''}${reference ? `, ref ${reference}` : ''}`,
    });
    return NextResponse.json({
      message: `${res.count} employee(s) marked as Processed${already ? `, ${already} were already processed` : ''}`,
      updated: res.count,
      alreadyProcessed: already,
    });
  }

  return NextResponse.json({ message: 'All the selected employees were already processed', updated: 0, alreadyProcessed: already });
}
