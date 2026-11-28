/**
 * POST /api/workforce/attendance/ot/[id]/approve
 *
 * [id] is the DailyAttendance row's own id — OT isn't a separate request
 * table, it's tracked directly on the day (see schema.prisma's
 * DailyAttendance.otApprovalStatus comment). Same two-stage dispatch as
 * Mispunch's approve route: which check applies depends on the row's
 * current otApprovalStatus.
 *
 *   - pending_manager: caller must be this employee's own Reporting
 *     Manager (hierarchy check). Advances to pending_hr.
 *   - pending_hr: caller must hold workforce.ot.approve. Body may include
 *     { settlementType: 'OT' | 'COMP_OFF', approvedMinutes?: number }.
 *     COMP_OFF is only allowed when the day is a Sunday or a declared
 *     holiday (HolidayMaster) — BRD: "Always Sunday is weekly off... work
 *     means consider as Comp-off & OT", extended to Holiday once
 *     HolidayMaster existed to detect it. Any other day is always settled
 *     as OT regardless of what's sent.
 *     COMP_OFF grants 1 Compensatory Off day instead of approving paid OT
 *     minutes (otMinutesApproved stays null in that case — nothing to bill
 *     as overtime pay).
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
import { notifyEssRequest, formatPeriod } from '@/lib/ess/notifyRequest';
import { loadOtPlanLite, otPayLimits, isValidOtPayEdit } from '@/lib/otPayable';
import { decideChainApproval } from '@/lib/approvalChainEngine';
import { getCompanyId } from '@/lib/companyScope';
import { refuseSelfApproval } from '@/lib/selfApproval';
import { safeErrorMessage } from '@/lib/safeError';

const bodySchema = z.object({
  settlementType: z.enum(['OT', 'COMP_OFF']).default('OT'),
  approvedMinutes: z.number().int().min(0).optional(),
});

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

  // ── Masters > Approval Chain ───────────────────────────────────────────
  // OT that entered the queue under configured approvers follows them; other
  // days use the built-in Manager → HR stages below.
  const chainStep = await decideChainApproval((await prisma.employee.findUnique({ where: { id: record.employeeId }, select: { companyId: true } }))?.companyId ?? 0, 'OT', { currentStage: record.otApprovalStage, status: record.otApprovalStatus }, { request, userId, subjectEmployeeId: record.employeeId, hrPermission: 'workforce.ot.approve', managerLevel: 'l1' as const });
  if (chainStep.kind === 'forbidden') return NextResponse.json({ error: chainStep.message }, { status: 403 });
  if (chainStep.kind === 'advance') {
    const freezeErr = await checkMonthNotFrozen(record.employeeId, record.date);
    if (freezeErr) return freezeErr;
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
  const chainFinal = chainStep.kind === 'final';

  if (!chainFinal && record.otApprovalStatus === 'pending_manager') {
    const ownEmployeeId = await resolveOwnEmployeeId(userId);
    if (!isAdminRequest(request) && (!ownEmployeeId || !(await isReportingManagerOf(ownEmployeeId, record.employeeId)))) {
      return NextResponse.json({ error: "Forbidden — only this employee's Reporting Manager can approve this stage" }, { status: 403 });
    }
    const freezeErr = await checkMonthNotFrozen(record.employeeId, record.date);
    if (freezeErr) return freezeErr;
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
    const updated = await prisma.dailyAttendance.findUnique({ where: { id: attendanceId } });
    return NextResponse.json(updated);
  }

  if (chainFinal || record.otApprovalStatus === 'pending_hr') {
    if (!chainFinal) {
      const permErr = await checkSpecificPermission(request, 'workforce.ot.approve');
      if (permErr) return permErr;
    }

    const freezeErr = await checkMonthNotFrozen(record.employeeId, record.date);
    if (freezeErr) return freezeErr;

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

    if (settlementType === 'COMP_OFF') {
      // grantCompOff throws when the COMPOFF leave type was never set up. Say
      // so — an unhandled throw returned an empty 500 body that crashed the
      // approval page. Nothing has been written at this point.
      // Leave Policy hour slabs (½ day for 4 h ...); 1 day when none are set.
      const coDays = await compOffDaysEarned(employee.companyId, record.employeeId, record.date);
      try {
        await grantCompOff(record.employeeId, record.date, coDays);
      } catch (err) {
        return NextResponse.json(
          { error: safeErrorMessage(err, 'Could not grant the comp-off day') },
          { status: 409 }
        );
      }
      await creditCompOff(record.employeeId, coDays, record.date, 'OT_APPROVAL', attendanceId, `OT approved as comp-off on ${record.date.toISOString().slice(0, 10)}`);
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

    const shiftRow = await prisma.dailyAttendance.findUnique({ where: { id: attendanceId }, select: { shiftMaster: { select: { endTime: true } } } });
    const limits = otPayLimits(record.otMinutesCalculated, await loadOtPlanLite(), shiftRow?.shiftMaster?.endTime);
    const payMinutes = limits.payable;
    if (parsed.data.approvedMinutes !== undefined && !isValidOtPayEdit(parsed.data.approvedMinutes, limits)) {
      return NextResponse.json(
        { error: `OT Pay must be a whole number of minutes, at most ${limits.max} (the OT worked)` },
        { status: 400 }
      );
    }
    await upsertDailyAttendanceWithHistory(
      prisma,
      record.employeeId,
      record.date,
      {
        otApprovalStatus: 'approved',
        otSettlementType: 'OT',
        // Approving pays OT Pay minutes (after the plan's threshold / slab / cap), not raw OT.
        otMinutesApproved: parsed.data.approvedMinutes ?? payMinutes,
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

  return NextResponse.json({ error: `OT is already ${record.otApprovalStatus ?? 'not pending'} — nothing to approve` }, { status: 409 });
}
