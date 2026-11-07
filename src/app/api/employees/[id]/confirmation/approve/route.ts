/**
 * POST /api/employees/[id]/confirmation/approve
 * Sets the current JobInfo's confirmationDate (today, or an admin-supplied
 * date) and logs an EmployeeActivity entry. This is the ONLY place
 * confirmationDate is ever written.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { logActivity } from '@/lib/activity-log';
import { getCompanyId } from '@/lib/companyScope';
import { refuseSelfApproval } from '@/lib/selfApproval';
import { z } from 'zod';
import { currentLifecycle, transition, emitTransitionEvent, TransitionError, type TransitionResult } from '@/lib/employee/lifecycle';

const approveSchema = z.object({
  confirmationDate: z.coerce.date().optional(),
  remarks: z.string().max(500).optional().nullable(),
});

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const permErr = await checkSpecificPermission(request, 'employee.edit');
  if (permErr) return permErr;

  const { id } = await params;
  const employeeId = parseInt(id);
  const performedByUserId = Number(request.headers.get('x-user-id')) || null;

  const body = await request.json().catch(() => ({}));
  const parsed = approveSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Validation failed', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  // Security audit 2026-11-07 (A3): company-scoped lookup.
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const employee = await prisma.employee.findFirst({
    where: { id: employeeId, companyId: scope.companyId, deletedAt: null },
    include: { jobInfos: { where: { effectiveTo: null }, take: 1 } },
  });
  if (!employee) {
    return NextResponse.json({ error: 'Employee not found' }, { status: 404 });
  }
  const currentJob = employee.jobInfos[0];
  if (!currentJob) {
    return NextResponse.json({ error: 'Employee has no current job record' }, { status: 400 });
  }
  if (currentJob.confirmationDate) {
    return NextResponse.json({ error: 'Employee is already confirmed' }, { status: 409 });
  }
  if (!currentJob.managerRecommendation) {
    return NextResponse.json(
      { error: 'Manager recommendation is required before HR can confirm' },
      { status: 409 }
    );
  }

  // Security audit 2026-11-07 (A4): no self-approval.
  const selfErr = await refuseSelfApproval(request, employee.id);
  if (selfErr) return selfErr;

  const confirmationDate = parsed.data.confirmationDate ?? new Date();

  // BRD 01 §8.2 rule 5: confirmation is the PROBATION → CONFIRMED lifecycle
  // transition, recorded in the same transaction as the confirmation date.
  // A record already CONFIRMED (legacy-derived) is left as is.
  const lifecycle = await currentLifecycle(employee.companyId, employeeId);
  const transitionOpts = {
    trigger: 'CONFIRMATION',
    effectiveDate: confirmationDate,
    reason: parsed.data.remarks?.trim() || null,
    actor: { userId: performedByUserId, source: 'user' as const },
  };
  let transitionResult: TransitionResult | null = null;

  try {
    await prisma.$transaction(async (tx) => {
      await tx.jobInfo.update({
        where: { id: currentJob.id },
        data: { confirmationDate },
      });

      await logActivity(tx, {
        employeeId,
        activityType: 'confirmed',
        module: 'confirmation',
        performedByUserId,
        oldValue: { confirmationDate: null },
        newValue: { confirmationDate },
        remarks: parsed.data.remarks?.trim() || 'Probation confirmed by admin',
      });

      if (lifecycle && lifecycle.state !== 'CONFIRMED') {
        transitionResult = await transition(employee.companyId, employeeId, 'CONFIRMED', transitionOpts, tx);
      }
    });
  } catch (err) {
    if (err instanceof TransitionError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }
  if (transitionResult) await emitTransitionEvent(employee.companyId, transitionResult, transitionOpts);

  const { archiveConfirmationLetter } = await import('@/lib/confirmation-letter');
  await archiveConfirmationLetter(employeeId, { userId: performedByUserId, source: 'system' });

  return NextResponse.json({ message: 'Employee confirmed', confirmationDate, lifecycleState: 'CONFIRMED' });
}
