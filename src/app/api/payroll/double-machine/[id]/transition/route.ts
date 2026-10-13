/**
 * POST /api/payroll/double-machine/[id]/transition — move one row between
 * statuses. Body: { action: 'approve' | 'hold' | 'return', reason?: string }
 *
 * One route for all three verbs rather than three near-identical files: the
 * only thing that differs is the legal source set, which lives in
 * src/lib/payroll/doubleMachineWorkflow.ts. Gated on `payroll.dm.approve`,
 * separate from `payroll.processing.edit` — keying an amount and signing it
 * off for payment are different authorities now that `complete` is paid.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId, findEmployeeInCompany } from '@/lib/companyScope';
import { logActivity } from '@/lib/activity-log';
import { approverConflict, planTransition, transitionColumns, VERB_PERMISSION, type DmVerb } from '@/lib/payroll/doubleMachineWorkflow';
import { checkPeriodEditable } from '@/lib/payrollGuard';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await request.json().catch(() => ({}));
  const action = body?.action as DmVerb;
  const reason = typeof body?.reason === 'string' ? body.reason.trim().slice(0, 500) : null;
  if (!VERB_PERMISSION[action]) return NextResponse.json({ error: `Unknown action "${action}"` }, { status: 400 });

  // Entering/submitting and approving are different authorities.
  const permErr = await checkSpecificPermission(request, VERB_PERMISSION[action]);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  // HR enters and sends for approval; only the Company Admin approves.
  if (action === 'approve' && request.headers.get('x-role-code') !== 'company-admin') {
    return NextResponse.json({ error: 'Only the Company Admin can approve incentives' }, { status: 403 });
  }

  const record = await prisma.doubleMachineIncentive.findUnique({ where: { id: Number(id) } });
  if (!record || record.companyId !== scope.companyId
      || !(await findEmployeeInCompany(record.employeeId, scope.companyId))) {
    return NextResponse.json({ error: 'Incentive record not found' }, { status: 404 });
  }

  // A row behind an approved/locked payroll run must not move — the payslip
  // for that period is already out.
  const lockErr = await checkPeriodEditable(scope.companyId, record.year, record.month);
  if (lockErr) return lockErr;

  const plan = planTransition(action, record.status);
  if ('error' in plan) return NextResponse.json({ error: plan.error }, { status: 409 });
  if (action === 'return' && record.status === 'submitted' && !reason) {
    return NextResponse.json({ error: 'Give a reason for sending a submitted row back' }, { status: 400 });
  }

  const userId = Number(request.headers.get('x-user-id')) || null;
  if (action === 'approve') {
    const conflict = approverConflict(record, userId, request.headers.get('x-role-code') === 'company-admin');
    if (conflict) return NextResponse.json({ error: conflict }, { status: 403 });
  }
  const updated = await prisma.$transaction(async (tx) => {
    const saved = await tx.doubleMachineIncentive.update({
      where: { id: record.id },
      data: transitionColumns(plan.to, userId, reason),
    });
    await logActivity(tx, {
      employeeId: record.employeeId,
      activityType: plan.activity,
      module: 'double-machine',
      performedByUserId: userId,
      oldValue: { status: record.status },
      newValue: { status: plan.to, reason },
      relatedRecordId: record.id,
    });
    return saved;
  });
  return NextResponse.json(updated);
}
