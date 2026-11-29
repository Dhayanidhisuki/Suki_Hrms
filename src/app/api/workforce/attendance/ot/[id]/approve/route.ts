/**
 * POST /api/workforce/attendance/ot/[id]/approve
 *
 * [id] is the DailyAttendance row's own id — OT isn't a separate request
 * table, it's tracked directly on the day (see schema.prisma's
 * DailyAttendance.otApprovalStatus comment). Who may act follows Masters >
 * Approval Chain only (src/lib/otFlow.ts): with no flow set the OT waits.
 *
 *   - not the last approver: forwards to the next one.
 *   - any approver (2026-11-29) may send { approvedMinutes } — or { creditDays }
 *     for a comp-off day; before the last step it is kept as the proposal the
 *     next approver starts from (ApprovalEdit).
 *   - last approver: decides. Body may include
 *     { approvedMinutes?: number, creditDays?: number }.
 *     How the day is settled is the day's own rule, not a choice: an employee
 *     not eligible for OT (JobInfo.overtimeAllowed off) working a weekly off /
 *     declared holiday gets comp-off (creditDays, default by the Leave Policy
 *     hour slabs) — otMinutesApproved stays null, nothing to bill as overtime
 *     pay; everything else is paid OT. An employee who wants the other one
 *     raises an OT conversion request. (A `settlementType` field older pages
 *     sent was never used and is no longer read — 2026-11-29.)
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
import { notifyEssRequest, formatPeriod } from '@/lib/ess/notifyRequest';
import { loadOtPlanLite, otPayLimits, isValidOtPayEdit } from '@/lib/otPayable';
import { decideChainApproval } from '@/lib/approvalChainEngine';
import { alignWaitingOt, NO_OT_FLOW_MESSAGE } from '@/lib/otFlow';
import { applyLateCheckoutDecision } from '@/lib/lateCheckoutDecision';
import { getCompanyId } from '@/lib/companyScope';
import { refuseSelfApproval } from '@/lib/selfApproval';
import { safeErrorMessage } from '@/lib/safeError';
import { CREDIT_DAY_CHOICES, latestProposal, recordApprovalEdits, stageLabelFor, type EditChange } from '@/lib/approvalEdits';

// Unknown fields (e.g. the old settlementType) are dropped, so older pages still work.
const bodySchema = z.object({
  approvedMinutes: z.number().int().min(0).optional(),
  creditDays: z.number().refine((v) => (CREDIT_DAY_CHOICES as readonly number[]).includes(v), 'creditDays must be 0.5, 1, 1.5 or 2').optional(),
});

const hoursText = (m: number) => `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
  }

  const { id } = await params;
  const attendanceId = Number(id);
  // Security audit 2026-11-07 (A3): company-scoped lookup.
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const record = await prisma.dailyAttendance.findFirst({ where: { id: attendanceId, employee: { companyId: scope.companyId } } });
  if (!record) {
    return NextResponse.json({ error: 'Attendance record not found' }, { status: 404 });
  }

  // Security audit 2026-11-07 (A4): no self-approval.
  const selfErr = await refuseSelfApproval(request, record.employeeId);
  if (selfErr) return selfErr;

  // ── Masters > Approval Chain (the only flow OT follows) ────────────────
  const notPending = () => NextResponse.json({ error: `OT is already ${record.otApprovalStatus ?? 'not pending'} — nothing to approve` }, { status: 409 });
  if (!record.otApprovalStatus?.startsWith('pending')) return notPending();
  if ((await alignWaitingOt(scope.companyId, [record.id])).length === 0) {
    return NextResponse.json({ error: NO_OT_FLOW_MESSAGE }, { status: 409 });
  }
  const queued = await prisma.dailyAttendance.findUniqueOrThrow({ where: { id: record.id }, select: { otApprovalStage: true, otApprovalStatus: true } });
  const chainStep = await decideChainApproval(scope.companyId, 'OT', { currentStage: queued.otApprovalStage, status: queued.otApprovalStatus }, { request, userId, subjectEmployeeId: record.employeeId, hrPermission: 'workforce.ot.approve', managerLevel: 'l1' as const });
  if (chainStep.kind === 'legacy') return notPending();
  if (chainStep.kind === 'forbidden') return NextResponse.json({ error: chainStep.message }, { status: 403 });

  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  // COMP_OFF is allowed when the day is a weekly off (per department config)
  // or a declared holiday / yearly leave. BRD: "work on weekly off means
  // consider as Comp-off & OT". Any other day is always settled as OT.
  const employee = await prisma.employee.findUnique({ where: { id: record.employeeId }, select: { companyId: true } });
  if (!employee) return NextResponse.json({ error: 'Employee not found' }, { status: 404 });
  const isWeeklyOff = await isWeeklyOffForEmployee(employee.companyId, record.employeeId, record.date);
  const isHoliday = await isHolidayOrYearlyLeave(employee.companyId, record.date);
  // OT-eligible employees are paid overtime, not Comp-Off — mutually
  // exclusive by JobInfo.overtimeAllowed, so their OT can only ever be
  // settled as OT regardless of what the approver requested.
  const jobInfo = await prisma.jobInfo.findFirst({ where: { employeeId: record.employeeId, effectiveTo: null }, select: { overtimeAllowed: true } });
  const otEligible = jobInfo?.overtimeAllowed ?? false;
  // An ineligible employee's weekly-off / holiday work can only be comp-off:
  // these days are queued with no overtime minutes (nothing to pay), so
  // settling one as OT would approve a payroll line for nothing.
  const settlementType = (isWeeklyOff || isHoliday) && !otEligible ? 'COMP_OFF' : 'OT';

  // Approver changes (2026-11-29): any approver may change the OT Pay minutes
  // (or a comp-off day's days). Before the last step they are a proposal the next
  // approver starts from; the last step writes them.
  const stageLabel = stageLabelFor(request, queued.otApprovalStatus, queued.otApprovalStage);
  const shiftRow = await prisma.dailyAttendance.findUnique({ where: { id: attendanceId }, select: { shiftMaster: { select: { endTime: true } } } });
  const limits = otPayLimits(record.otMinutesCalculated, await loadOtPlanLite(), shiftRow?.shiftMaster?.endTime, record.outSourceRef);
  const proposedMinutes = await latestProposal('OT', attendanceId, 'payMinutes');
  const currentMinutes = proposedMinutes != null ? Math.min(Number(proposedMinutes), limits.max) : limits.payable;
  if (parsed.data.approvedMinutes !== undefined && settlementType === 'OT' && !isValidOtPayEdit(parsed.data.approvedMinutes, limits)) {
    return NextResponse.json(
      { error: `OT Pay must be a whole number of minutes, at most ${limits.max}` },
      { status: 400 }
    );
  }
  const policyDays = settlementType === 'COMP_OFF' ? await compOffDaysEarned(employee.companyId, record.employeeId, record.date) : 0;
  const proposedDays = settlementType === 'COMP_OFF' ? await latestProposal('OT', attendanceId, 'creditDays') : null;
  const currentDays = proposedDays != null ? Number(proposedDays) : policyDays;
  const saveChanges = async () => {
    const changes: EditChange[] = [];
    if (settlementType === 'OT' && parsed.data.approvedMinutes !== undefined && parsed.data.approvedMinutes !== currentMinutes) {
      changes.push({ field: 'payMinutes', from: String(currentMinutes), to: String(parsed.data.approvedMinutes) });
    }
    if (settlementType === 'COMP_OFF' && parsed.data.creditDays !== undefined && parsed.data.creditDays !== currentDays) {
      changes.push({ field: 'creditDays', from: String(currentDays), to: String(parsed.data.creditDays) });
    }
    await recordApprovalEdits(prisma, { companyId: scope.companyId, flow: 'OT', requestId: attendanceId, userId, stageLabel, changes });
  };

  if (chainStep.kind === 'advance') {
    const freezeErr = await checkMonthNotFrozen(record.employeeId, record.date);
    if (freezeErr) return freezeErr;
    await saveChanges();
    await upsertDailyAttendanceWithHistory(
      prisma,
      record.employeeId,
      record.date,
      { otApprovalStatus: chainStep.status, otApprovalStage: chainStep.stage, otManagerActionByUserId: userId, otManagerActionAt: new Date() },
      { userId, changedBySource: 'manual' }
    );
    await refreshSummaryForDate(record.employeeId, record.date);
    const updated = await prisma.dailyAttendance.findUnique({ where: { id: attendanceId } });
    return NextResponse.json(updated);
  }
  // Last approver of the flow: decide.
  const freezeErr = await checkMonthNotFrozen(record.employeeId, record.date);
  if (freezeErr) return freezeErr;

  if (settlementType === 'COMP_OFF') {
    // grantCompOff throws when the COMPOFF leave type was never set up. Say
    // so — an unhandled throw returned an empty 500 body that crashed the
    // approval page. Nothing has been written at this point.
    // The approver's days, else the latest proposal, else the Leave Policy hour
    // slabs (½ day for 4 h ...; 1 day when none are set).
    const coDays = parsed.data.creditDays ?? currentDays;
    try {
      await grantCompOff(record.employeeId, record.date, coDays);
    } catch (err) {
      return NextResponse.json(
        { error: safeErrorMessage(err, 'Could not grant the comp-off day') },
        { status: 409 }
      );
    }
    await creditCompOff(record.employeeId, coDays, record.date, 'OT_APPROVAL', attendanceId, `OT approved as comp-off on ${record.date.toISOString().slice(0, 10)}`);
    await saveChanges();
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
    await refreshSummaryForDate(record.employeeId, record.date);
    const updated = await prisma.dailyAttendance.findUnique({ where: { id: attendanceId } });
    await notifyEssRequest({
      kind: 'OT',
      action: 'APPROVED',
      employeeId: record.employeeId,
      requestId: attendanceId,
      period: formatPeriod(record.date),
      reason: undefined,
      linkPath: '/ess/ot-request',
    });

    return NextResponse.json(updated);
  }

  const payMinutes = limits.payable;
  // The approver's minutes, else the latest proposal, else the plan's OT Pay.
  const approvedMinutes = parsed.data.approvedMinutes ?? currentMinutes;
  await saveChanges();
  await upsertDailyAttendanceWithHistory(
    prisma,
    record.employeeId,
    record.date,
    {
      otApprovalStatus: 'approved',
      otSettlementType: 'OT',
      // Approving pays OT Pay minutes (after the plan's threshold / slab / cap), not raw OT.
      otMinutesApproved: approvedMinutes,
      otHrActionByUserId: userId,
      otHrActionAt: new Date(),
    },
    { userId, changedBySource: 'manual' }
  );
  // A "worked late" web check-out keeps its click time only when approved in full.
  await applyLateCheckoutDecision(record, approvedMinutes, payMinutes, userId);
  await refreshSummaryForDate(record.employeeId, record.date);
  const updated = await prisma.dailyAttendance.findUnique({ where: { id: attendanceId } });
  await notifyEssRequest({
    kind: 'OT',
    action: 'APPROVED',
    employeeId: record.employeeId,
    requestId: attendanceId,
    period: formatPeriod(record.date),
    reason: approvedMinutes !== payMinutes ? `Approved ${hoursText(approvedMinutes)} (worked ${hoursText(payMinutes)})` : undefined,
    linkPath: '/ess/ot-request',
  });

  return NextResponse.json(updated);
}
