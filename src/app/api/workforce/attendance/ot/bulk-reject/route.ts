/**
 * POST /api/workforce/attendance/ot/bulk-reject
 *
 * Bulk-rejects OT entries. Same two-stage dispatch as single reject:
 *   - pending_manager: caller must be the Reporting Manager.
 *   - pending_hr: caller must hold workforce.ot.approve.
 *
 * Body: { ids: number[], rejectionReason: string }
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { decideChainReject } from '@/lib/approvalChainEngine';
import { resolveOwnEmployeeId, isReportingManagerOf } from '@/lib/reportingManager';
import { checkMonthNotFrozen } from '@/lib/attendanceFreeze';
import { refreshMonthlySummary } from '@/lib/biometricConversion';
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
  const records = await prisma.dailyAttendance.findMany({ where: { id: { in: ids }, employee: { companyId: scope.companyId } } });
  if (records.length === 0) {
    return NextResponse.json({ error: 'No matching attendance records found' }, { status: 404 });
  }

  let hasHrPermission = false;
  try {
    const permErr = await checkSpecificPermission(request, 'workforce.ot.approve');
    hasHrPermission = !permErr;
  } catch {
    hasHrPermission = false;
  }

  const ownEmployeeId = await resolveOwnEmployeeId(userId);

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
      // Masters > Approval Chain first; legacy Manager → HR below.
      const rej = await decideChainReject((await prisma.employee.findUnique({ where: { id: record.employeeId }, select: { companyId: true } }))?.companyId ?? 0, 'OT', { currentStage: record.otApprovalStage, status: record.otApprovalStatus }, { request, userId, subjectEmployeeId: record.employeeId, hrPermission: 'workforce.ot.approve', managerLevel: 'l1' as const });
      if (rej.kind === 'forbidden') {
        results.push({ id: record.id, status: 'skipped', message: rej.message });
        skipped++;
        continue;
      }
      if (rej.kind === 'allowed') {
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
        await refreshMonthlySummary(record.employeeId, record.date.getUTCFullYear(), record.date.getUTCMonth() + 1);
        results.push({ id: record.id, status: 'ok' });
        rejected++;
        continue;
      }
      if (record.otApprovalStatus === 'pending_manager') {
        if (!ownEmployeeId || !(await isReportingManagerOf(ownEmployeeId, record.employeeId))) {
          results.push({ id: record.id, status: 'skipped', message: 'Not the reporting manager' });
          skipped++;
          continue;
        }
        await prisma.dailyAttendance.update({
          where: { id: record.id },
          data: {
            otApprovalStatus: 'rejected',
            otRejectionReason: rejectionReason,
            otManagerActionByUserId: userId,
            otManagerActionAt: new Date(),
          },
        });
        await refreshMonthlySummary(record.employeeId, record.date.getUTCFullYear(), record.date.getUTCMonth() + 1);
        results.push({ id: record.id, status: 'ok' });
        rejected++;
      } else if (record.otApprovalStatus === 'pending_hr') {
        if (!hasHrPermission) {
          results.push({ id: record.id, status: 'skipped', message: 'HR permission required' });
          skipped++;
          continue;
        }
        await prisma.dailyAttendance.update({
          where: { id: record.id },
          data: {
            otApprovalStatus: 'rejected',
            otRejectionReason: rejectionReason,
            otHrActionByUserId: userId,
            otHrActionAt: new Date(),
          },
        });
        await refreshMonthlySummary(record.employeeId, record.date.getUTCFullYear(), record.date.getUTCMonth() + 1);
        results.push({ id: record.id, status: 'ok' });
        rejected++;
      } else {
        results.push({ id: record.id, status: 'skipped', message: `Already ${record.otApprovalStatus ?? 'processed'}` });
        skipped++;
      }
    } catch (err) {
      results.push({ id: record.id, status: 'error', message: safeErrorMessage(err, 'Unknown error') });
    }
  }

  return NextResponse.json({ rejected, skipped, total: ids.length, results });
}
