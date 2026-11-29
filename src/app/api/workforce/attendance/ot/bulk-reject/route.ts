/**
 * POST /api/workforce/attendance/ot/bulk-reject
 *
 * Bulk-rejects OT entries. Same rule as single reject: whoever holds the row's
 * current step in Masters > Approval Chain may reject it.
 *
 * Body: { ids: number[], rejectionReason: string }
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { decideChainReject } from '@/lib/approvalChainEngine';
import { alignWaitingOt, NO_OT_FLOW_MESSAGE } from '@/lib/otFlow';
import { applyLateCheckoutDecision } from '@/lib/lateCheckoutDecision';
import { checkMonthNotFrozen } from '@/lib/attendanceFreeze';
import { refreshSummaryForDate } from '@/lib/biometricConversion';
import { getCompanyId } from '@/lib/companyScope';
import { isCallersOwnEmployee, SELF_APPROVAL_MESSAGE } from '@/lib/selfApproval';
import { safeErrorMessage } from '@/lib/safeError';

const bodySchema = z.object({
  ids: z.array(z.number().int().positive()).min(1, 'At least one ID required'),
  rejectionReason: z.string().min(1, 'Rejection reason is required'),
});

export async function POST(request: NextRequest) {
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
  }

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  const { ids, rejectionReason } = parsed.data;

  // Security audit 2026-11-07 (A3): company-scoped lookup.
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  // OT follows Masters > Approval Chain only; with no flow set it waits.
  if ((await alignWaitingOt(scope.companyId, ids)).length === 0) {
    return NextResponse.json({ error: NO_OT_FLOW_MESSAGE }, { status: 409 });
  }
  const records = await prisma.dailyAttendance.findMany({ where: { id: { in: ids }, employee: { companyId: scope.companyId } } });
  if (records.length === 0) {
    return NextResponse.json({ error: 'No matching attendance records found' }, { status: 404 });
  }

  const results: { id: number; status: 'ok' | 'skipped' | 'error'; message?: string }[] = [];
  let rejected = 0;
  let skipped = 0;

  for (const record of records) {
    try {
      if (await checkMonthNotFrozen(record.employeeId, record.date)) {
        results.push({ id: record.id, status: 'skipped', message: 'Month is locked' });
        skipped++;
        continue;
      }
      // Security audit 2026-11-07 (A4): no self-approval.
      if (await isCallersOwnEmployee(request, record.employeeId)) {
        results.push({ id: record.id, status: 'skipped', message: SELF_APPROVAL_MESSAGE });
        skipped++;
        continue;
      }
      // Masters > Approval Chain: whoever holds the current stage may reject.
      const rej = await decideChainReject((await prisma.employee.findUnique({ where: { id: record.employeeId }, select: { companyId: true } }))?.companyId ?? 0, 'OT', { currentStage: record.otApprovalStage, status: record.otApprovalStatus }, { request, userId, subjectEmployeeId: record.employeeId, hrPermission: 'workforce.ot.approve', managerLevel: 'l1' as const });
      if (rej.kind === 'legacy') {
        results.push({ id: record.id, status: 'skipped', message: `Already ${record.otApprovalStatus ?? 'processed'}` });
        skipped++;
        continue;
      }
      if (rej.kind === 'forbidden') {
        results.push({ id: record.id, status: 'skipped', message: rej.message });
        skipped++;
        continue;
      }
      await prisma.dailyAttendance.update({
        where: { id: record.id },
        data: {
          otApprovalStatus: 'rejected',
          otRejectionReason: rejectionReason,
          ...(rej.managerStage
            ? { otManagerActionByUserId: userId, otManagerActionAt: new Date() }
            : { otHrActionByUserId: userId, otHrActionAt: new Date() }),
        },
      });
      await applyLateCheckoutDecision(record, 0, 0, userId);
      await refreshSummaryForDate(record.employeeId, record.date);
      results.push({ id: record.id, status: 'ok' });
      rejected++;
    } catch (err) {
      results.push({ id: record.id, status: 'error', message: safeErrorMessage(err, 'Unknown error') });
    }
  }

  return NextResponse.json({ rejected, skipped, total: ids.length, results });
}
