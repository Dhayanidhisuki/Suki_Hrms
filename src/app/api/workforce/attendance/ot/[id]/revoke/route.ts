/**
 * POST /api/workforce/attendance/ot/[id]/revoke  { reason }
 *   — Admin only (src/lib/approvalRevoke.ts): withdraws an APPROVED OT day.
 *     [id] is the DailyAttendance row, as for approve / reject.
 *
 * What the last approver's approve (single or bulk) wrote, and how it is undone:
 *   otApprovalStatus 'approved' → 'revoked' (final — the auto-queue in
 *     attendanceHistory.ts never re-queues a revoked day); otRejectionReason →
 *     "Revoked by Admin: <reason>"; otMinutesApproved and otSettlementType
 *     cleared, so payroll (otCalculation.ts / paidOtDays.ts read only
 *     approved + OT + minutes > 0) pays nothing for the day. The change goes
 *     through upsertDailyAttendanceWithHistory, so the approved values stay in
 *     the day's history.
 *   Settled as COMP_OFF: the comp-off credit (CompOffTransaction CREDIT,
 *     sourceType OT_APPROVAL, sourceId = the day) is taken back with a
 *     reversing DEBIT row, and the COMPOFF LeaveBalance grantCompOff raised is
 *     lowered — src/lib/otRevoke.ts. Refused (409) when that comp-off is
 *     already used, naming the leave / cash request to cancel first.
 *   Settled as OT, "worked late" web check-out: like a rejection, the day
 *     closes at the shift end (applyLateCheckoutDecision with 0) — the click
 *     time only ever stood for OT that was approved.
 *   Approver edits (ApprovalEdit) are the trail and stay.
 * The day's salary-month summary is refreshed as the approve route does.
 *
 * Refused: the month frozen / Ready for Payroll / paid; the Admin's own OT; a
 * day whose approved OT comes from an employee OT request (revoke that
 * request); a day with a pending / approved OT conversion or Comp-Off request
 * (reject / revoke that first — they were granted on this approval).
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { upsertDailyAttendanceWithHistory } from '@/lib/attendanceHistory';
import { refreshSummaryForDate } from '@/lib/biometricConversion';
import { applyLateCheckoutDecision } from '@/lib/lateCheckoutDecision';
import { notifyEssRequest, formatPeriod } from '@/lib/ess/notifyRequest';
import { REVOKED_STATUS, logRevoke, notApprovedError, refuseSelfRevoke, revokeGate, revokeLockError, revokeNote } from '@/lib/approvalRevoke';
import { REVOKE_TX_OPTS, RevokeRefused, findCompOffCredit, reverseCompOffCredit } from '@/lib/otRevoke';
import { daysLabel } from '@/lib/otRevokeRules';

const ymd = (d: Date) => d.toISOString().slice(0, 10);

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await revokeGate(request);
  if (!gate.ok) return gate.response;
  const { userId, companyId, reason } = gate;

  const { id } = await params;
  const attendanceId = Number(id);
  if (!Number.isInteger(attendanceId) || attendanceId <= 0) {
    return NextResponse.json({ error: 'Attendance record not found' }, { status: 404 });
  }
  const record = await prisma.dailyAttendance.findFirst({ where: { id: attendanceId, employee: { companyId } } });
  if (!record) {
    return NextResponse.json({ error: 'Attendance record not found' }, { status: 404 });
  }

  const selfErr = await refuseSelfRevoke(request, record.employeeId);
  if (selfErr) return selfErr;

  if (record.otApprovalStatus !== 'approved') return notApprovedError(record.otApprovalStatus ?? 'not queued for approval');

  const lockErr = await revokeLockError(record.employeeId, record.date);
  if (lockErr) return lockErr;

  // Requests that rest on this approval go first.
  const day = { employeeId: record.employeeId, date: record.date };
  const claim = await prisma.oTRequest.findFirst({ where: { ...day, status: 'approved' }, select: { id: true } });
  if (claim) {
    return NextResponse.json(
      { error: `The approved OT on ${ymd(record.date)} includes the employee's OT request #${claim.id} — revoke that request from OT Requests first.` },
      { status: 409 }
    );
  }
  const conversion = await prisma.otConversionRequest.findFirst({
    where: { employeeId: record.employeeId, workedDate: record.date, status: { in: ['pending', 'approved'] } },
    select: { id: true, status: true },
  });
  if (conversion) {
    return NextResponse.json(
      { error: `OT conversion request #${conversion.id} for this day is ${conversion.status} — ${conversion.status === 'approved' ? 'revoke' : 'reject'} it first, then revoke the OT.` },
      { status: 409 }
    );
  }
  const compOffClaim = await prisma.compOffRequest.findFirst({
    where: { employeeId: record.employeeId, workedDate: record.date, status: { in: ['pending', 'approved'] } },
    select: { id: true, status: true },
  });
  if (compOffClaim) {
    return NextResponse.json(
      { error: `Comp-off request #${compOffClaim.id} for this day is ${compOffClaim.status} — ${compOffClaim.status === 'approved' ? 'revoke' : 'reject'} it first, then revoke the OT.` },
      { status: 409 }
    );
  }

  const compOff = record.otSettlementType === 'COMP_OFF';
  const credit = compOff ? await findCompOffCredit(prisma, record.employeeId, 'OT_APPROVAL', attendanceId) : null;
  const note = revokeNote(reason);

  let result: { reversedDays: number } | null;
  try {
    result = await prisma.$transaction(async (tx) => {
      // Race-safe: only one revoke (or nothing else) gets past an approved day.
      const flipped = await tx.dailyAttendance.updateMany({
        where: { id: attendanceId, otApprovalStatus: 'approved' },
        data: { otRejectionReason: note },
      });
      if (flipped.count === 0) return null;

      if (credit) {
        await reverseCompOffCredit(tx, {
          employeeId: record.employeeId,
          days: credit.days,
          creditTxnId: credit.id,
          sourceType: 'OT_APPROVAL',
          sourceId: attendanceId,
          reason: `${note} — comp-off for OT on ${ymd(record.date)} taken back`,
          leaveYear: record.date.getUTCFullYear(),
        });
      }

      await upsertDailyAttendanceWithHistory(
        tx,
        record.employeeId,
        record.date,
        {
          otApprovalStatus: REVOKED_STATUS,
          otApprovalStage: null,
          otMinutesApproved: null,
          otSettlementType: null,
          // The approver's action fields stay (the approver's history keeps the day); the revoke is in the AuditLog.
        },
        { userId, changedBySource: 'manual' }
      );

      await logRevoke(
        {
          companyId,
          entityType: 'DailyAttendanceOT',
          entityId: attendanceId,
          userId,
          reason,
          before: {
            employeeId: record.employeeId,
            date: ymd(record.date),
            otApprovalStatus: record.otApprovalStatus,
            otSettlementType: record.otSettlementType,
            otMinutesApproved: record.otMinutesApproved,
            otHrActionByUserId: record.otHrActionByUserId,
          },
          after: { otApprovalStatus: REVOKED_STATUS, compOffDaysTakenBack: credit?.days ?? 0, compOffCreditTxnId: credit?.id ?? null },
        },
        tx
      );
      return { reversedDays: credit?.days ?? 0 };
    }, REVOKE_TX_OPTS);
  } catch (err) {
    if (err instanceof RevokeRefused) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }

  if (!result) {
    return NextResponse.json({ error: 'This OT was changed by someone else just now — reload and try again.' }, { status: 409 });
  }

  // A "worked late" web check-out keeps its click time only for approved OT.
  if (!compOff) {
    const now = await prisma.dailyAttendance.findUnique({ where: { id: attendanceId } });
    if (now) await applyLateCheckoutDecision(now, 0, 0, userId);
  }
  await refreshSummaryForDate(record.employeeId, record.date);

  await notifyEssRequest({
    companyId,
    kind: 'OT',
    action: 'REVOKED',
    employeeId: record.employeeId,
    requestId: attendanceId,
    period: formatPeriod(record.date),
    reason,
    linkPath: '/ess/ot-request',
  });

  return NextResponse.json({
    message: compOff
      ? `OT approval revoked — ${result.reversedDays > 0 ? `${daysLabel(result.reversedDays)} of comp-off taken back` : 'no comp-off had been credited'}.`
      : `OT approval revoked — ${record.otMinutesApproved ?? 0} approved minute${record.otMinutesApproved === 1 ? '' : 's'} will not be paid.`,
    id: attendanceId,
    status: REVOKED_STATUS,
    compOffDaysTakenBack: result.reversedDays,
  });
}
