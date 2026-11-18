/**
 * POST /api/payroll/runs/[id]/lines/bulk-status
 *
 * Change the status of multiple payroll lines at once. Used by the
 * multi-select toolbar on the salary processing page.
 *
 * Body: {
 *   lineIds: number[],
 *   status: 'OK' | 'HOLD' | 'PROCESSED',
 *   holdReason?: string  // required when status === 'HOLD'
 * }
 *
 * 2026-11-18: PROCESSED now means "processed into a batch and sent to
 * Reports" — it goes through processIntoBatch (src/lib/payroll/payFlow.ts).
 * Employees already in a batch cannot be put back to Pending or Hold here;
 * their payment status is changed with lines/pay-status. An HR hold records
 * holdByUserId so a recalculation keeps it.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { z } from 'zod';
import { processIntoBatch } from '@/lib/payroll/payFlow';

const bodySchema = z.object({
  lineIds: z.array(z.number().int().positive()).min(1),
  status: z.enum(['OK', 'HOLD', 'PROCESSED']),
  holdReason: z.string().optional(),
});

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const permErr = await checkSpecificPermission(request, 'payroll.processing.edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { id } = await params;
  const runId = parseInt(id);

  const run = await prisma.payrollRun.findFirst({ where: { id: runId, companyId: scope.companyId } });
  if (!run) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (run.status === 'LOCKED' || run.status === 'POSTED') {
    return NextResponse.json({ error: `Run is ${run.status} — cannot modify lines` }, { status: 409 });
  }

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  if (parsed.data.status === 'HOLD' && !parsed.data.holdReason?.trim()) {
    return NextResponse.json({ error: 'holdReason is required when status is HOLD' }, { status: 400 });
  }

  const userId = Number(request.headers.get('x-user-id')) || null;
  if (parsed.data.status === 'PROCESSED') {
    const r = await processIntoBatch(scope.companyId, runId, parsed.data.lineIds, userId);
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
    return NextResponse.json({ ...r, updated: r.processed, status: 'PROCESSED' });
  }

  // Verify all line IDs belong to this run
  const lines = await prisma.payrollLine.findMany({
    where: { id: { in: parsed.data.lineIds }, payrollRunId: runId },
    select: { id: true, status: true, holdByUserId: true, holdReason: true },
  });
  if (lines.length !== parsed.data.lineIds.length) {
    return NextResponse.json({ error: 'Some lines do not belong to this run' }, { status: 400 });
  }
  // Already processed (in a batch) lines are left alone.
  const changeable = lines.filter((l) => l.status !== 'PROCESSED').map((l) => l.id);
  const skipped = lines.length - changeable.length;
  if (changeable.length === 0) {
    return NextResponse.json({ error: 'The selected employees are already processed and sent to Reports — change their payment status instead.' }, { status: 409 });
  }

  const hold = parsed.data.status === 'HOLD';
  // A hold payroll made because attendance was missing / not verified has zero
  // figures: releasing it would pay nothing. It clears by itself once the
  // attendance is verified and pushed again (or the run recalculated).
  const attendanceHeld = hold
    ? []
    : lines.filter((l) => changeable.includes(l.id) && l.status === 'HOLD' && l.holdByUserId == null && /attendance/i.test(l.holdReason ?? '')).map((l) => l.id);
  const toChange = changeable.filter((id) => !attendanceHeld.includes(id));
  const attendanceNote = attendanceHeld.length
    ? `${attendanceHeld.length} held for attendance (missing or not verified) were left on hold — verify their attendance in Monthly Attendance and push again; they then show as Pending.`
    : '';
  if (toChange.length === 0) {
    return NextResponse.json({ error: attendanceNote }, { status: 409 });
  }
  await prisma.payrollLine.updateMany({
    where: { id: { in: toChange }, payrollRunId: runId, status: { not: 'PROCESSED' } },
    data: { status: parsed.data.status, holdReason: hold ? parsed.data.holdReason!.trim() : null, holdByUserId: hold ? userId : null },
  });

  const label = hold ? 'On Hold' : 'Pending';
  return NextResponse.json({
    message: `${toChange.length} employee(s) set to ${label}${skipped ? `, ${skipped} already processed left alone` : ''}.${attendanceNote ? ` ${attendanceNote}` : ''}`,
    updated: toChange.length,
    status: parsed.data.status,
  });
}
