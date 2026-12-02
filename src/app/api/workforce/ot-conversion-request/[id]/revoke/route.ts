/**
 * POST /api/workforce/ot-conversion-request/[id]/revoke  { reason }
 *   — Admin only (src/lib/approvalRevoke.ts): withdraws an APPROVED OT <->
 *     comp-off conversion, putting the day back to how it was settled before
 *     (src/lib/otConversion.ts approveConversion is what is undone).
 *
 *   OtConversionRequest.status 'approved' → 'revoked' (final);
 *     rejectionReason → "Revoked by Admin: <reason>".
 *   OT_TO_COMPOFF (the day had been paid OT, approval made it comp-off and
 *     credited the days, CREDIT sourceType OT_CONVERSION + grantCompOff):
 *     the credit is taken back with a reversing DEBIT row and the COMPOFF
 *     LeaveBalance lowered (src/lib/otRevoke.ts) — refused (409) when that
 *     comp-off is already used, naming what to cancel first; the day goes
 *     back to settled as OT with the approved minutes it had (from the day's
 *     history; the OT plan's OT Pay if the history has none).
 *   COMPOFF_TO_OT (the day had been comp-off, approval debited the days and
 *     made it paid OT at the calculated minutes): the debited days are
 *     credited back (CREDIT dated the day worked, so the use-by date is the
 *     original one; CompOffBalance.used and the COMPOFF LeaveBalance put back)
 *     and the day goes back to settled as comp-off with no OT minutes.
 *     Payroll pays a non-OT-eligible employee's OT only for an APPROVED
 *     COMPOFF_TO_OT conversion (otCalculation.ts / paidOtDays.ts), so a
 *     revoked one is no longer paid.
 * The day's salary-month summary is refreshed.
 *
 * Refused: the month frozen / Ready for Payroll / paid; the Admin's own
 * request; the day settled differently since the conversion; a comp-off
 * request raised on the day after it became OT (reject / revoke it first).
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { upsertDailyAttendanceWithHistory } from '@/lib/attendanceHistory';
import { refreshSummaryForDate } from '@/lib/biometricConversion';
import { notifyEssRequest, formatPeriod } from '@/lib/ess/notifyRequest';
import { loadOtPlanLite, otPayLimits } from '@/lib/otPayable';
import { REVOKED_STATUS, logRevoke, notApprovedError, refuseSelfRevoke, revokeGate, revokeLockError, revokeNote } from '@/lib/approvalRevoke';
import { REVOKE_TX_OPTS, RevokeRefused, dayHistory, findCompOffCredit, findCompOffDebit, restoreCompOffDebit, reverseCompOffCredit } from '@/lib/otRevoke';
import { daysLabel, minutesBeforeConversion } from '@/lib/otRevokeRules';

const ymd = (d: Date) => d.toISOString().slice(0, 10);

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await revokeGate(request);
  if (!gate.ok) return gate.response;
  const { userId, companyId, reason } = gate;

  const { id } = await params;
  const requestId = Number(id);
  if (!Number.isInteger(requestId) || requestId <= 0) {
    return NextResponse.json({ error: 'Request not found' }, { status: 404 });
  }
  const conv = await prisma.otConversionRequest.findFirst({ where: { id: requestId, employee: { companyId } } });
  if (!conv) {
    return NextResponse.json({ error: 'Request not found' }, { status: 404 });
  }

  const selfErr = await refuseSelfRevoke(request, conv.employeeId);
  if (selfErr) return selfErr;

  if (conv.status !== 'approved') return notApprovedError(conv.status);

  const lockErr = await revokeLockError(conv.employeeId, conv.workedDate);
  if (lockErr) return lockErr;

  const toCompOff = conv.direction === 'OT_TO_COMPOFF';
  const dayKey = { employeeId_date: { employeeId: conv.employeeId, date: conv.workedDate } };
  const day = await prisma.dailyAttendance.findUnique({ where: dayKey, include: { shiftMaster: { select: { endTime: true } } } });
  const settledNow = toCompOff ? 'COMP_OFF' : 'OT';
  if (!day || day.otApprovalStatus !== 'approved' || day.otSettlementType !== settledNow) {
    return NextResponse.json(
      { error: `The day ${ymd(conv.workedDate)} is no longer settled the way this conversion left it (${day?.otApprovalStatus ?? 'no attendance'}${day?.otSettlementType ? `, ${day.otSettlementType}` : ''}) — nothing to put back safely.` },
      { status: 409 }
    );
  }
  if (!toCompOff) {
    // Once the day was OT, a comp-off request could be raised on it; that rests on this conversion.
    const claim = await prisma.compOffRequest.findFirst({
      where: { employeeId: conv.employeeId, workedDate: conv.workedDate, status: { in: ['pending', 'approved'] } },
      select: { id: true, status: true },
    });
    if (claim) {
      return NextResponse.json(
        { error: `Comp-off request #${claim.id} for this day is ${claim.status} — ${claim.status === 'approved' ? 'revoke' : 'reject'} it first, then revoke the conversion.` },
        { status: 409 }
      );
    }
  }

  const note = revokeNote(reason);
  const credit = toCompOff ? await findCompOffCredit(prisma, conv.employeeId, 'OT_CONVERSION', requestId) : null;
  const debit = toCompOff ? null : await findCompOffDebit(prisma, conv.employeeId, 'OT_CONVERSION', requestId);
  // OT_TO_COMPOFF cleared the approved OT minutes: take them from the day's history.
  const restoreMinutes = toCompOff
    ? minutesBeforeConversion(await dayHistory(prisma, conv.employeeId, conv.workedDate), conv.decidedAt, conv.decidedByUserId) ??
      otPayLimits(day.otMinutesCalculated, await loadOtPlanLite(), day.shiftMaster?.endTime, day.outSourceRef).payable
    : null;

  let done: boolean;
  try {
    done = await prisma.$transaction(async (tx) => {
      const flipped = await tx.otConversionRequest.updateMany({
        where: { id: requestId, status: 'approved' },
        data: { status: REVOKED_STATUS, rejectionReason: note },
      });
      if (flipped.count === 0) return false;

      if (toCompOff) {
        if (credit) {
          await reverseCompOffCredit(tx, {
            employeeId: conv.employeeId,
            days: credit.days,
            creditTxnId: credit.id,
            sourceType: 'OT_CONVERSION',
            sourceId: requestId,
            reason: `${note} — OT-to-comp-off conversion for ${ymd(conv.workedDate)} undone`,
            leaveYear: conv.workedDate.getUTCFullYear(),
          });
        }
        await upsertDailyAttendanceWithHistory(
          tx,
          conv.employeeId,
          conv.workedDate,
          { otSettlementType: 'OT', otMinutesApproved: restoreMinutes },
          { userId, changedBySource: 'manual' }
        );
      } else {
        if (debit) {
          await restoreCompOffDebit(tx, {
            employeeId: conv.employeeId,
            days: debit.days,
            earnedOn: conv.workedDate,
            sourceType: 'OT_CONVERSION',
            sourceId: requestId,
            reason: `${note} — comp-off-to-OT conversion for ${ymd(conv.workedDate)} undone, comp-off given back`,
          });
        }
        await upsertDailyAttendanceWithHistory(
          tx,
          conv.employeeId,
          conv.workedDate,
          { otSettlementType: 'COMP_OFF', otMinutesApproved: null },
          { userId, changedBySource: 'manual' }
        );
      }

      await logRevoke(
        {
          companyId,
          entityType: 'OtConversionRequest',
          entityId: requestId,
          userId,
          reason,
          before: {
            status: conv.status,
            direction: conv.direction,
            employeeId: conv.employeeId,
            workedDate: ymd(conv.workedDate),
            day: { otSettlementType: day.otSettlementType, otMinutesApproved: day.otMinutesApproved },
          },
          after: {
            status: REVOKED_STATUS,
            day: toCompOff ? { otSettlementType: 'OT', otMinutesApproved: restoreMinutes } : { otSettlementType: 'COMP_OFF', otMinutesApproved: null },
            compOffDaysTakenBack: credit?.days ?? 0,
            compOffDaysGivenBack: debit?.days ?? 0,
          },
        },
        tx
      );
      return true;
    }, REVOKE_TX_OPTS);
  } catch (err) {
    if (err instanceof RevokeRefused) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }

  if (!done) {
    return NextResponse.json({ error: 'This request was changed by someone else just now — reload and try again.' }, { status: 409 });
  }

  await refreshSummaryForDate(conv.employeeId, conv.workedDate);

  await notifyEssRequest({
    companyId,
    kind: 'OT',
    action: 'REVOKED',
    employeeId: conv.employeeId,
    requestId,
    period: formatPeriod(conv.workedDate),
    reason,
    linkPath: '/ess/comp-off',
  });

  return NextResponse.json({
    message: toCompOff
      ? `Conversion revoked — the day is paid OT again (${restoreMinutes ?? 0} min)${credit ? `, ${daysLabel(credit.days)} of comp-off taken back` : ''}.`
      : `Conversion revoked — the day is comp-off again${debit ? `, ${daysLabel(debit.days)} given back` : ''}; its OT is no longer paid.`,
    id: requestId,
    status: REVOKED_STATUS,
  });
}
