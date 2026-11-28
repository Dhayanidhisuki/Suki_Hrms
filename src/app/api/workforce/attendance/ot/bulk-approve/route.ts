/**
 * POST /api/workforce/attendance/ot/bulk-approve
 *
 * Bulk-approves OT entries. Two-stage dispatch per row:
 *   - pending_manager: caller must be the employee's Reporting Manager.
 *     Advances to pending_hr (settlementType is ignored at this stage).
 *   - pending_hr: caller must hold workforce.ot.approve. Body's
 *     settlementType ('OT' | 'COMP_OFF') applies to Sunday/Holiday rows
 *     only; weekday rows are always settled as OT.
 *
 * Body: { ids: number[], settlementType?: 'OT' | 'COMP_OFF' }
 * Returns per-row results so the UI can show partial failures.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { resolveOwnEmployeeId, isReportingManagerOf } from '@/lib/reportingManager';
import { isAdminRequest } from '@/lib/adminApproval';
import { checkMonthNotFrozen } from '@/lib/attendanceFreeze';
import { grantCompOff } from '@/lib/leaveAccrual';
import { creditCompOff } from '@/lib/compOffTransactions';
import { compOffDaysEarned } from '@/lib/compOffCredits';
import { isWeeklyOffForEmployee, isHolidayOrYearlyLeave } from '@/lib/weeklyOff';
import { upsertDailyAttendanceWithHistory } from '@/lib/attendanceHistory';
import { refreshSummaryForDate } from '@/lib/biometricConversion';
import { loadOtPlanLite, otPayLimits, isValidOtPayEdit } from '@/lib/otPayable';
import { decideChainApproval } from '@/lib/approvalChainEngine';
import { getCompanyId } from '@/lib/companyScope';
import { isCallersOwnEmployee, SELF_APPROVAL_MESSAGE } from '@/lib/selfApproval';
import { safeErrorMessage } from '@/lib/safeError';

const bodySchema = z.object({
  ids: z.array(z.number().int().positive()).min(1, 'At least one ID required'),
  settlementType: z.enum(['OT', 'COMP_OFF']).default('OT'),
  // OT Pay minutes edited in the table, by attendance id (others use the computed OT Pay).
  approvedMinutes: z.record(z.string(), z.number().int().min(0)).optional(),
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

  const { ids, approvedMinutes: editedMinutes } = parsed.data;

  // Fetch all requested rows in one query.
  // Security audit 2026-11-07 (A3): company-scoped lookup.
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const records = await prisma.dailyAttendance.findMany({
    where: { id: { in: ids }, employee: { companyId: scope.companyId } },
    include: { employee: { select: { companyId: true } }, shiftMaster: { select: { endTime: true } } },
  });
  const otPlan = await loadOtPlanLite();

  if (records.length === 0) {
    return NextResponse.json({ error: 'No matching attendance records found' }, { status: 404 });
  }

  // Determine whether the caller can act on pending_hr rows (HR permission).
  let hasHrPermission = false;
  try {
    const permErr = await checkSpecificPermission(request, 'workforce.ot.approve');
    hasHrPermission = !permErr;
  } catch {
    hasHrPermission = false;
  }

  // Determine whether the caller is a reporting manager (resolved once).
  const ownEmployeeId = await resolveOwnEmployeeId(userId);

  const results: { id: number; status: 'ok' | 'skipped' | 'error'; message?: string }[] = [];
  let approved = 0;
  let skipped = 0;

  for (const record of records) {
    try {
      // Security audit 2026-11-07 (A4): no self-approval.
      if (await isCallersOwnEmployee(request, record.employeeId)) {
        results.push({ id: record.id, status: 'skipped', message: SELF_APPROVAL_MESSAGE });
        skipped++;
        continue;
      }
      // Masters > Approval Chain first; legacy Manager → HR below.
      const step = await decideChainApproval(record.employee.companyId, 'OT', { currentStage: record.otApprovalStage, status: record.otApprovalStatus }, { request, userId, subjectEmployeeId: record.employeeId, hrPermission: 'workforce.ot.approve', managerLevel: 'l1' as const });
      if (step.kind === 'forbidden') {
        results.push({ id: record.id, status: 'skipped', message: step.message });
        skipped++;
        continue;
      }
      if (step.kind === 'advance') {
        if (await checkMonthNotFrozen(record.employeeId, record.date)) {
          results.push({ id: record.id, status: 'skipped', message: 'Month is locked' });
          skipped++;
          continue;
        }
        await upsertDailyAttendanceWithHistory(
          prisma,
          record.employeeId,
          record.date,
          { otApprovalStatus: step.status, otApprovalStage: step.stage, otManagerActionByUserId: userId, otManagerActionAt: new Date() },
          { userId, changedBySource: 'manual' }
        );
        await refreshSummaryForDate(record.employeeId, record.date);
        results.push({ id: record.id, status: 'ok', message: `Forwarded to ${step.label}` });
        approved++;
        continue;
      }
      const chainFinal = step.kind === 'final';
      if (!chainFinal && record.otApprovalStatus === 'pending_manager') {
        // Manager stage — check hierarchy.
        if (!isAdminRequest(request) && (!ownEmployeeId || !(await isReportingManagerOf(ownEmployeeId, record.employeeId)))) {
          results.push({ id: record.id, status: 'skipped', message: 'Not the reporting manager' });
          skipped++;
          continue;
        }
        const managerFreezeErr = await checkMonthNotFrozen(record.employeeId, record.date);
        if (managerFreezeErr) {
          results.push({ id: record.id, status: 'skipped', message: 'Month is locked' });
          skipped++;
          continue;
        }
        await upsertDailyAttendanceWithHistory(
          prisma,
          record.employeeId,
          record.date,
          {
            otApprovalStatus: 'pending_hr',
            otManagerActionByUserId: userId,
            otManagerActionAt: new Date(),
          },
          { userId, changedBySource: 'manual' }
        );
        await refreshSummaryForDate(record.employeeId, record.date);
        results.push({ id: record.id, status: 'ok' });
        approved++;
      } else if (chainFinal || record.otApprovalStatus === 'pending_hr') {
        // HR stage — check permission (the chain already checked its own final approver).
        if (!chainFinal && !hasHrPermission) {
          results.push({ id: record.id, status: 'skipped', message: 'HR permission required' });
          skipped++;
          continue;
        }
        const freezeErr = await checkMonthNotFrozen(record.employeeId, record.date);
        if (freezeErr) {
          results.push({ id: record.id, status: 'skipped', message: 'Month is locked' });
          skipped++;
          continue;
        }

        const isWeeklyOff = await isWeeklyOffForEmployee(record.employee.companyId, record.employeeId, record.date);
        const isHoliday = await isHolidayOrYearlyLeave(record.employee.companyId, record.date);
        // OT-eligible employees are paid overtime, not Comp-Off — see
        // src/app/api/workforce/attendance/ot/[id]/approve/route.ts.
        const jobInfo = await prisma.jobInfo.findFirst({ where: { employeeId: record.employeeId, effectiveTo: null }, select: { overtimeAllowed: true } });
        const otEligible = jobInfo?.overtimeAllowed ?? false;
        // Ineligible employee on a weekly off / holiday → comp-off only (see the single approve route).
        const settlementType = (isWeeklyOff || isHoliday) && !otEligible ? 'COMP_OFF' : 'OT';

        if (settlementType === 'COMP_OFF') {
          const coDays = await compOffDaysEarned(record.employee.companyId, record.employeeId, record.date);
          await grantCompOff(record.employeeId, record.date, coDays);
          await creditCompOff(record.employeeId, coDays, record.date, 'OT_APPROVAL', record.id, `Bulk OT approved as comp-off on ${record.date.toISOString().slice(0, 10)}`);
          await upsertDailyAttendanceWithHistory(
            prisma,
            record.employeeId,
            record.date,
            {
              otApprovalStatus: 'approved',
              otSettlementType: 'COMP_OFF',
              otMinutesApproved: null,
              otHrActionByUserId: userId,
              otHrActionAt: new Date(),
            },
            { userId, changedBySource: 'manual' }
          );
        } else {
          const limits = otPayLimits(record.otMinutesCalculated, otPlan, record.shiftMaster?.endTime);
          const edited = editedMinutes?.[String(record.id)];
          if (edited !== undefined && !isValidOtPayEdit(edited, limits)) {
            results.push({ id: record.id, status: 'error', message: `OT Pay must be a whole number of minutes, at most ${limits.max}` });
            skipped++;
            continue;
          }
          const payForRecord = edited ?? limits.payable;
          await upsertDailyAttendanceWithHistory(
            prisma,
            record.employeeId,
            record.date,
            {
              otApprovalStatus: 'approved',
              otSettlementType: 'OT',
              // OT Pay minutes (plan threshold / slab / cap applied), not raw OT.
              otMinutesApproved: payForRecord,
              otHrActionByUserId: userId,
              otHrActionAt: new Date(),
            },
            { userId, changedBySource: 'manual' }
          );
        }
        await refreshSummaryForDate(record.employeeId, record.date);
        results.push({ id: record.id, status: 'ok' });
        approved++;
      } else {
        results.push({ id: record.id, status: 'skipped', message: `Already ${record.otApprovalStatus ?? 'processed'}` });
        skipped++;
      }
    } catch (err) {
      results.push({ id: record.id, status: 'error', message: safeErrorMessage(err, 'Unknown error') });
    }
  }

  return NextResponse.json({ approved, skipped, total: ids.length, results });
}
