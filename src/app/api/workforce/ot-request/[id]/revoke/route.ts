/**
 * POST /api/workforce/ot-request/[id]/revoke  { reason }
 *   — Admin only (src/lib/approvalRevoke.ts): withdraws an APPROVED OT request
 *     (OT an employee claimed through ESS > OT Request).
 *
 * What the last approver's approve wrote, and how it is undone:
 *   OTRequest.status 'approved' → 'revoked' (final); hrRejectionReason →
 *     "Revoked by Admin: <reason>". The approver's action fields stay; the
 *     revoke itself is in the AuditLog.
 *   The day (DailyAttendance) got +requestedMinutes calculated OT,
 *     +approved minutes, otApprovalStatus 'approved' and the remark
 *     "OT Request #id approved: +Nm":
 *       - the approval created the day (no row before) → the day is
 *         re-derived from the punches actually captured, else weekly off /
 *         holiday / Absent (restoreDayFromEvidence), with no OT decision;
 *       - otherwise the minutes are taken off again and the OT status goes
 *         back to what the day's history shows it was before (withoutOtClaim);
 *       - a day no longer approved (rewritten since) is left as it is.
 *     Payroll reads only approved days' approved minutes, so the claim's
 *     minutes are no longer paid.
 * The day's salary-month summary is refreshed as the approve route does.
 *
 * Refused: the month frozen / Ready for Payroll / paid; the Admin's own request.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { upsertDailyAttendanceWithHistory } from '@/lib/attendanceHistory';
import { refreshSummaryForDate } from '@/lib/biometricConversion';
import { notifyEssRequest, formatPeriod } from '@/lib/ess/notifyRequest';
import { latestProposal } from '@/lib/approvalEdits';
import {
  REVOKED_STATUS,
  buildRestoreContext,
  logRevoke,
  notApprovedError,
  refuseSelfRevoke,
  restoreDayFromEvidence,
  revokeGate,
  revokeLockError,
  revokeNote,
} from '@/lib/approvalRevoke';
import { REVOKE_TX_OPTS, dayHistory } from '@/lib/otRevoke';
import { claimMinutesFromRemarks, otClaimMinutes, traceClaimApproval, withoutOtClaim } from '@/lib/otRevokeRules';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await revokeGate(request);
  if (!gate.ok) return gate.response;
  const { userId, companyId, reason } = gate;

  const { id } = await params;
  const requestId = Number(id);
  if (!Number.isInteger(requestId) || requestId <= 0) {
    return NextResponse.json({ error: 'OT request not found' }, { status: 404 });
  }
  const record = await prisma.oTRequest.findFirst({ where: { id: requestId, employee: { companyId } } });
  if (!record) {
    return NextResponse.json({ error: 'OT request not found' }, { status: 404 });
  }

  const selfErr = await refuseSelfRevoke(request, record.employeeId);
  if (selfErr) return selfErr;

  if (record.status !== 'approved') return notApprovedError(record.status);

  const lockErr = await revokeLockError(record.employeeId, record.date);
  if (lockErr) return lockErr;

  // What the approval did to the day: the minutes it added, and the day before it.
  const dayKey = { employeeId_date: { employeeId: record.employeeId, date: record.date } };
  const dayBefore = await prisma.dailyAttendance.findUnique({ where: dayKey, select: { remarks: true } });
  const history = await dayHistory(prisma, record.employeeId, record.date);
  const minutes =
    claimMinutesFromRemarks([dayBefore?.remarks, ...history.map((h) => h.remarks)], requestId) ??
    otClaimMinutes(record.requestedMinutes, await latestProposal('OT_REQUEST', requestId, 'payMinutes'));
  const trace = traceClaimApproval(history, dayBefore?.remarks ?? null, requestId, record.hrActionByUserId);
  const ctx = trace.kind === 'created' ? await buildRestoreContext(companyId, record.employeeId, record.date, record.date, userId) : null;
  const revokedRemark = `OT Request #${requestId} revoked by Admin: ${reason}`;
  const actor = { userId, changedBySource: 'manual' };

  const result = await prisma.$transaction(async (tx) => {
    const flipped = await tx.oTRequest.updateMany({
      where: { id: requestId, status: 'approved' },
      data: { status: REVOKED_STATUS, hrRejectionReason: revokeNote(reason) },
    });
    if (flipped.count === 0) return null;

    const day = await tx.dailyAttendance.findUnique({ where: dayKey });
    let dayOutcome: 'restored-from-punches' | 'minutes-removed' | 'left-as-is';
    let dayAfter: Record<string, unknown> | null = null;
    if (!day || day.otApprovalStatus !== 'approved') {
      // Rewritten since the approval — nothing of it left on the day.
      dayOutcome = 'left-as-is';
    } else if (trace.kind === 'created' && ctx) {
      const status = await restoreDayFromEvidence(tx, record.employeeId, record.date, ctx, revokedRemark.slice(0, 500), {
        otApprovalStatus: null,
        otMinutesApproved: null,
        otSettlementType: null,
      });
      dayOutcome = status ? 'restored-from-punches' : 'left-as-is';
      dayAfter = { status };
    } else {
      const v = withoutOtClaim(day, { requestedMinutes: record.requestedMinutes, minutes }, trace.kind === 'snapshot' ? trace.before : null);
      await upsertDailyAttendanceWithHistory(
        tx,
        record.employeeId,
        record.date,
        {
          otMinutesCalculated: v.otMinutesCalculated,
          otMinutesApproved: v.otMinutesApproved,
          otApprovalStatus: v.otApprovalStatus,
          remarks: (day.remarks ? `${day.remarks} | ${revokedRemark}` : revokedRemark).slice(0, 500),
        },
        actor
      );
      dayOutcome = 'minutes-removed';
      dayAfter = v;
    }

    await logRevoke(
      {
        companyId,
        entityType: 'OTRequest',
        entityId: requestId,
        userId,
        reason,
        before: {
          status: record.status,
          employeeId: record.employeeId,
          date: record.date.toISOString().slice(0, 10),
          requestedMinutes: record.requestedMinutes,
          approvedMinutes: minutes,
          day: day ? { otMinutesCalculated: day.otMinutesCalculated, otMinutesApproved: day.otMinutesApproved, otApprovalStatus: day.otApprovalStatus } : null,
        },
        after: { status: REVOKED_STATUS, dayOutcome, day: dayAfter },
      },
      tx
    );
    return { dayOutcome };
  }, REVOKE_TX_OPTS);

  if (!result) {
    return NextResponse.json({ error: 'This request was changed by someone else just now — reload and try again.' }, { status: 409 });
  }

  await refreshSummaryForDate(record.employeeId, record.date);

  await notifyEssRequest({
    companyId,
    kind: 'OT',
    action: 'REVOKED',
    employeeId: record.employeeId,
    requestId,
    period: formatPeriod(record.date),
    reason,
    linkPath: `/ess/ot-request?open=${requestId}`,
  });

  return NextResponse.json({
    message:
      result.dayOutcome === 'left-as-is'
        ? 'OT request revoked. The day was changed after the approval, so its attendance was left as it is.'
        : `OT request revoked — ${minutes} approved minute${minutes === 1 ? '' : 's'} taken off ${record.date.toISOString().slice(0, 10)}.`,
    id: requestId,
    status: REVOKED_STATUS,
    dayOutcome: result.dayOutcome,
  });
}
