/**
 * POST /api/workforce/attendance/ot/bulk-approve
 *
 * Bulk-approves OT entries, following Masters > Approval Chain per row
 * (src/lib/otFlow.ts; with no flow set nothing can be approved):
 *   - not the last approver: forwards to the next one.
 *   - last approver: decides. Weekly-off / holiday work of an employee not
 *     eligible for OT is settled as Comp-Off; everything else as OT.
 *
 * Body: { ids: number[], approvedMinutes?: { [id]: minutes }, creditDays?: { [id]: days } }
 * — the values any approver typed in the rows (2026-11-29). How each day is
 * settled is its own rule, not a choice; the old settlementType field was never
 * used and is no longer read (older pages that send it still work).
 * Returns per-row results so the UI can show partial failures.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { checkMonthNotFrozen } from '@/lib/attendanceFreeze';
import { grantCompOff } from '@/lib/leaveAccrual';
import { creditCompOff } from '@/lib/compOffTransactions';
import { compOffDaysEarned } from '@/lib/compOffCredits';
import { isWeeklyOffForEmployee, isHolidayOrYearlyLeave } from '@/lib/weeklyOff';
import { upsertDailyAttendanceWithHistory } from '@/lib/attendanceHistory';
import { refreshSummaryForDate } from '@/lib/biometricConversion';
import { loadOtPlanLite, otPayLimits, isValidOtPayEdit } from '@/lib/otPayable';
import { decideChainApproval } from '@/lib/approvalChainEngine';
import { alignWaitingOt, NO_OT_FLOW_MESSAGE } from '@/lib/otFlow';
import { applyLateCheckoutDecision } from '@/lib/lateCheckoutDecision';
import { getCompanyId } from '@/lib/companyScope';
import { isCallersOwnEmployee, SELF_APPROVAL_MESSAGE } from '@/lib/selfApproval';
import { safeErrorMessage } from '@/lib/safeError';
import { CREDIT_DAY_CHOICES, latestProposal, recordApprovalEdits, stageLabelFor } from '@/lib/approvalEdits';

const bodySchema = z.object({
  ids: z.array(z.number().int().positive()).min(1, 'At least one ID required'),
  // OT Pay minutes edited in the table, by attendance id (others use the computed OT Pay).
  approvedMinutes: z.record(z.string(), z.number().int().min(0)).optional(),
  // Comp-off days chosen for comp-off days (employees not eligible for OT), by attendance id.
  creditDays: z.record(z.string(), z.number().refine((v) => (CREDIT_DAY_CHOICES as readonly number[]).includes(v), 'creditDays must be 0.5, 1, 1.5 or 2')).optional(),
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

  const { ids, approvedMinutes: editedMinutes, creditDays: editedCreditDays } = parsed.data;

  // Fetch all requested rows in one query.
  // Security audit 2026-11-07 (A3): company-scoped lookup.
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  // OT follows Masters > Approval Chain only; with no flow set it waits.
  if ((await alignWaitingOt(scope.companyId, ids)).length === 0) {
    return NextResponse.json({ error: NO_OT_FLOW_MESSAGE }, { status: 409 });
  }
  const records = await prisma.dailyAttendance.findMany({
    where: { id: { in: ids }, employee: { companyId: scope.companyId } },
    include: { employee: { select: { companyId: true } }, shiftMaster: { select: { endTime: true } } },
  });
  const otPlan = await loadOtPlanLite();

  if (records.length === 0) {
    return NextResponse.json({ error: 'No matching attendance records found' }, { status: 404 });
  }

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
      const step = await decideChainApproval(record.employee.companyId, 'OT', { currentStage: record.otApprovalStage, status: record.otApprovalStatus }, { request, userId, subjectEmployeeId: record.employeeId, hrPermission: 'workforce.ot.approve', managerLevel: 'l1' as const });
      if (step.kind === 'legacy') {
        results.push({ id: record.id, status: 'skipped', message: `Already ${record.otApprovalStatus ?? 'processed'}` });
        skipped++;
        continue;
      }
      if (step.kind === 'forbidden') {
        results.push({ id: record.id, status: 'skipped', message: step.message });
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

      // Approver changes (2026-11-29): minutes / days typed in the rows, by any
      // approver; a proposal for the next one until the last step writes them.
      const limits = otPayLimits(record.otMinutesCalculated, otPlan, record.shiftMaster?.endTime, record.outSourceRef);
      const edited = settlementType === 'OT' ? editedMinutes?.[String(record.id)] : undefined;
      if (edited !== undefined && !isValidOtPayEdit(edited, limits)) {
        results.push({ id: record.id, status: 'error', message: `OT Pay must be a whole number of minutes, at most ${limits.max}` });
        skipped++;
        continue;
      }
      const editedDays = settlementType === 'COMP_OFF' ? editedCreditDays?.[String(record.id)] : undefined;
      const proposedMinutes = await latestProposal('OT', record.id, 'payMinutes');
      const currentMinutes = proposedMinutes != null ? Math.min(Number(proposedMinutes), limits.max) : limits.payable;
      const proposedDays = settlementType === 'COMP_OFF' ? await latestProposal('OT', record.id, 'creditDays') : null;
      const currentDays = settlementType === 'COMP_OFF'
        ? proposedDays != null ? Number(proposedDays) : await compOffDaysEarned(record.employee.companyId, record.employeeId, record.date)
        : 0;
      const saveChanges = () => recordApprovalEdits(prisma, {
        companyId: scope.companyId,
        flow: 'OT',
        requestId: record.id,
        userId,
        stageLabel: stageLabelFor(request, record.otApprovalStatus, record.otApprovalStage),
        changes: [
          ...(edited !== undefined && edited !== currentMinutes ? [{ field: 'payMinutes', from: String(currentMinutes), to: String(edited) }] : []),
          ...(editedDays !== undefined && editedDays !== currentDays ? [{ field: 'creditDays', from: String(currentDays), to: String(editedDays) }] : []),
        ],
      });

      if (step.kind === 'advance') {
        if (await checkMonthNotFrozen(record.employeeId, record.date)) {
          results.push({ id: record.id, status: 'skipped', message: 'Month is locked' });
          skipped++;
          continue;
        }
        await saveChanges();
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
      // Last approver of the flow: decide.
      const freezeErr = await checkMonthNotFrozen(record.employeeId, record.date);
      if (freezeErr) {
        results.push({ id: record.id, status: 'skipped', message: 'Month is locked' });
        skipped++;
        continue;
      }

      await saveChanges();
      if (settlementType === 'COMP_OFF') {
        const coDays = editedDays ?? currentDays;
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
        const payForRecord = edited ?? currentMinutes;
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
        await applyLateCheckoutDecision(record, payForRecord, limits.payable, userId);
      }
      await refreshSummaryForDate(record.employeeId, record.date);
      results.push({ id: record.id, status: 'ok' });
      approved++;
    } catch (err) {
      results.push({ id: record.id, status: 'error', message: safeErrorMessage(err, 'Unknown error') });
    }
  }

  return NextResponse.json({ approved, skipped, total: ids.length, results });
}
