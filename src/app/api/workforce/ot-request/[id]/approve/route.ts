/**
 * POST /api/workforce/ot-request/[id]/approve
 *
 * Follows Masters > Approval Chain (src/lib/otFlow.ts); with no flow set the
 * request waits. Approvers before the last one only forward it — no
 * DailyAttendance write — though any of them may change the minutes, kept as a
 * proposal the next one starts from. The last approver decides, optionally with
 * { approvedMinutes } (0 up to the minutes requested): written via
 * upsertDailyAttendanceWithHistory, touching only otMinutesCalculated/
 * otMinutesApproved/otApprovalStatus — the day's own status, in/out times,
 * and everything else on that row are left exactly as they are. Refuses if
 * the employee's current JobInfo has overtimeAllowed=false, the same
 * eligibility rule the biometric OT auto-queue already applies.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { decideChainApproval } from '@/lib/approvalChainEngine';
import { alignWaitingOtClaims, NO_OT_FLOW_MESSAGE } from '@/lib/otFlow';
import { getCompanyId, findEmployeeInCompany } from '@/lib/companyScope';
import { checkMonthNotFrozen } from '@/lib/attendanceFreeze';
import { upsertDailyAttendanceWithHistory } from '@/lib/attendanceHistory';
import { refreshSummaryForDate } from '@/lib/biometricConversion';
import { isWeeklyOffForEmployee, isHolidayOrYearlyLeave } from '@/lib/weeklyOff';
import { notifyEssRequest, formatPeriod } from '@/lib/ess/notifyRequest';
import { refuseSelfApproval } from '@/lib/selfApproval';
import { latestProposal, recordApprovalEdits, stageLabelFor } from '@/lib/approvalEdits';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { id } = await params;
  const requestId = Number(id);
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
  }

  const record = await prisma.oTRequest.findUnique({ where: { id: requestId } });
  if (!record || !(await findEmployeeInCompany(record.employeeId, scope.companyId))) {
    return NextResponse.json({ error: 'OT request not found' }, { status: 404 });
  }

  // Security audit 2026-11-07 (A4): no self-approval.
  const selfErr = await refuseSelfApproval(request, record.employeeId);
  if (selfErr) return selfErr;

  // ── Masters > Approval Chain (the only flow OT follows) ────────────────
  const notPending = () => NextResponse.json({ error: `Request is already ${record.status} — nothing to approve` }, { status: 409 });
  if (!record.status.startsWith('pending')) return notPending();
  if ((await alignWaitingOtClaims(scope.companyId, [record.id])).length === 0) {
    return NextResponse.json({ error: NO_OT_FLOW_MESSAGE }, { status: 409 });
  }
  const queued = await prisma.oTRequest.findUniqueOrThrow({ where: { id: record.id }, select: { approvalStage: true, status: true } });
  const step = await decideChainApproval(scope.companyId, 'OT', { currentStage: queued.approvalStage, status: queued.status }, { request, userId, subjectEmployeeId: record.employeeId, hrPermission: 'workforce.ot.approve', managerLevel: 'l1' as const });
  if (step.kind === 'legacy') return notPending();
  if (step.kind === 'forbidden') return NextResponse.json({ error: step.message }, { status: 403 });

  const actor = queued.status === 'pending_manager'
    ? { managerActionByUserId: userId, managerActionAt: new Date() }
    : { hrActionByUserId: userId, hrActionAt: new Date() };

  // Any approver may change the minutes (2026-11-29): before the last step it is
  // a proposal the next approver starts from (ApprovalEdit).
  const body = (await request.json().catch(() => null)) as { approvedMinutes?: unknown } | null;
  const edited = body?.approvedMinutes;
  if (edited !== undefined && !(typeof edited === 'number' && Number.isInteger(edited) && edited >= 0 && edited <= record.requestedMinutes)) {
    return NextResponse.json(
      { error: `OT minutes must be a whole number from 0 to ${record.requestedMinutes} (the minutes requested)` },
      { status: 400 }
    );
  }
  const proposal = await latestProposal('OT_REQUEST', requestId, 'payMinutes');
  const current = proposal != null ? Math.min(Number(proposal), record.requestedMinutes) : record.requestedMinutes;
  const saveChange = async () => {
    if (typeof edited !== 'number' || edited === current) return;
    await recordApprovalEdits(prisma, {
      companyId: scope.companyId,
      flow: 'OT_REQUEST',
      requestId,
      userId,
      stageLabel: stageLabelFor(request, queued.status, queued.approvalStage),
      changes: [{ field: 'payMinutes', from: String(current), to: String(edited) }],
    });
  };
  if (step.kind === 'advance') {
    await saveChange();
    const updated = await prisma.oTRequest.update({
      where: { id: requestId },
      data: { status: step.status, approvalStage: step.stage, ...actor },
    });
    return NextResponse.json({ message: `Forwarded to ${step.label}`, data: updated });
  }

  // ── Last approver: decide ──────────────────────────────────────────────
  const minutes = typeof edited === 'number' ? edited : current;

  const freezeErr = await checkMonthNotFrozen(record.employeeId, record.date);
  if (freezeErr) return freezeErr;

  const jobInfo = await prisma.jobInfo.findFirst({
    where: { employeeId: record.employeeId, effectiveTo: null },
    select: { overtimeAllowed: true },
  });
  if (!jobInfo?.overtimeAllowed) {
    return NextResponse.json(
      { error: 'This employee is not eligible for overtime (JobInfo.overtimeAllowed is off) — approve their eligibility first.' },
      { status: 400 }
    );
  }

  // A biometric-flagged OT claim can independently be sitting in the same
  // date's row awaiting its own decision. Approving this request would
  // silently mark that other claim 'approved' too, short-circuiting
  // whatever review it was still under — resolve it on the OT Approval
  // page first rather than let the two conflate.
  const existingCheck = await prisma.dailyAttendance.findUnique({
    where: { employeeId_date: { employeeId: record.employeeId, date: record.date } },
    select: { otApprovalStatus: true },
  });
  if (existingCheck?.otApprovalStatus === 'pending_manager' || existingCheck?.otApprovalStatus === 'pending_hr') {
    return NextResponse.json(
      {
        error:
          'This date already has a separate OT claim awaiting approval on the OT Approval page. Resolve that first, then approve this request.',
      },
      { status: 409 }
    );
  }

  await saveChange();
  await prisma.$transaction(async (tx) => {
    const existing = await tx.dailyAttendance.findUnique({
      where: { employeeId_date: { employeeId: record.employeeId, date: record.date } },
    });

    // Only decide the day's overall status when there is no row yet — a
    // request against a day that already has one (the normal case: they
    // worked their shift and some OT besides) must not have its status,
    // in/out times, or anything else disturbed by an OT-only approval.
    const freshDayValues = existing
      ? {}
      : {
          status: (await isWeeklyOffForEmployee(scope.companyId, record.employeeId, record.date))
            ? 'WeeklyOff'
            : (await isHolidayOrYearlyLeave(scope.companyId, record.date))
              ? 'Holiday'
              : 'Present',
        };

    await upsertDailyAttendanceWithHistory(
      tx,
      record.employeeId,
      record.date,
      {
        ...freshDayValues,
        otMinutesCalculated: (existing?.otMinutesCalculated ?? 0) + record.requestedMinutes,
        otMinutesApproved: (existing?.otMinutesApproved ?? 0) + minutes,
        otApprovalStatus: 'approved',
        otHrActionByUserId: userId,
        otHrActionAt: new Date(),
        remarks: existing?.remarks
          ? `${existing.remarks} | OT Request #${record.id} approved: +${minutes}m`
          : `OT Request #${record.id} approved: +${minutes}m — ${record.reason}`,
      },
      { userId, changedBySource: 'manual' }
    );

    await tx.oTRequest.update({
      where: { id: requestId },
      data: { status: 'approved', ...actor },
    });
  });

  await refreshSummaryForDate(record.employeeId, record.date);

  await notifyEssRequest({
    companyId: scope.companyId,
    kind: 'OT',
    action: 'APPROVED',
    employeeId: record.employeeId,
    requestId: record.id,
    period: formatPeriod(record.date),
    linkPath: `/ess/ot-request?open=${record.id}`,
  });

  const updated = await prisma.oTRequest.findUnique({ where: { id: requestId } });
  return NextResponse.json(updated);
}
