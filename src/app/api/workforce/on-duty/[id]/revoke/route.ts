/**
 * POST /api/workforce/on-duty/[id]/revoke  { reason }
 *   — Admin only (src/lib/approvalRevoke.ts): withdraws an APPROVED On-Duty
 *     request.
 *
 * What the HR-stage approve wrote, and how it is undone:
 *   OnDutyRequest.status 'approved' → 'revoked' (final); rejectionReason →
 *     "Revoked by Admin: <reason>". approvedByUserId / approvedAt stay as they
 *     were — the revoke itself is in the AuditLog.
 *   Every date fromDate..toDate was written status='OnDuty' with the remark
 *     "On-Duty request #id: …" → each such day is re-derived from the punches
 *     actually captured (AttendanceSourceDay), else weekly off / holiday /
 *     Absent — restoreDayFromEvidence. Leave-linked days are left alone, and so
 *     is any day rewritten since the approval (its remark no longer carries
 *     this request's stamp).
 *   The picked site (siteId) is not written anywhere by the approval: it only
 *     lets the web punch through at that site (or anywhere, for "Others") on
 *     the approved dates — src/lib/attendancePunch.ts checkPunchGeofence reads
 *     status 'approved' only, so a revoked request stops counting by itself.
 * Each touched calendar month's summary is refreshed as the approve route does.
 *
 * Refused: any date in a frozen / Ready-for-Payroll / paid month; the Admin's
 * own request.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { refreshSummariesForCalendarMonth } from '@/lib/biometricConversion';
import { notifyEssRequest, formatPeriod } from '@/lib/ess/notifyRequest';
import {
  REVOKED_STATUS,
  buildRestoreContext,
  eachDay,
  logRevoke,
  notApprovedError,
  refuseSelfRevoke,
  restoreDayFromEvidence,
  revokeGate,
  revokeLockError,
  revokeNote,
} from '@/lib/approvalRevoke';
import { calendarMonthsOf, dayOwnedBy, revokedDayRemark } from '@/lib/revokeDayOwnership';
import { applyLiveOdDecision, isLiveOd } from '@/lib/liveOnDutyDecision';

const TX_OPTS = { maxWait: 10_000, timeout: 60_000 };

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await revokeGate(request);
  if (!gate.ok) return gate.response;
  const { userId, companyId, reason } = gate;

  const { id } = await params;
  const requestId = Number(id);
  if (!Number.isInteger(requestId) || requestId <= 0) {
    return NextResponse.json({ error: 'On-Duty request not found' }, { status: 404 });
  }
  const record = await prisma.onDutyRequest.findFirst({ where: { id: requestId, employee: { companyId } } });
  if (!record) {
    return NextResponse.json({ error: 'On-Duty request not found' }, { status: 404 });
  }

  const selfErr = await refuseSelfRevoke(request, record.employeeId);
  if (selfErr) return selfErr;

  if (record.status !== 'approved') return notApprovedError(record.status);

  const lockErr = await revokeLockError(record.employeeId, record.fromDate, record.toDate);
  if (lockErr) return lockErr;

  const dates = eachDay(record.fromDate, record.toDate);
  const ctx = await buildRestoreContext(companyId, record.employeeId, record.fromDate, record.toDate, userId);
  const remark = revokedDayRemark('On-Duty request', requestId, reason);

  const result = await prisma.$transaction(async (tx) => {
    const flipped = await tx.onDutyRequest.updateMany({
      where: { id: requestId, status: 'approved' },
      data: { status: REVOKED_STATUS, rejectionReason: revokeNote(reason) },
    });
    if (flipped.count === 0) return null;

    const rows = await tx.dailyAttendance.findMany({
      where: { employeeId: record.employeeId, date: { gte: record.fromDate, lte: record.toDate } },
      select: { date: true, remarks: true },
    });
    const ownedDays = new Set(rows.filter((r) => dayOwnedBy(r, 'onDuty', requestId)).map((r) => r.date.getTime()));

    const restored: { date: string; status: string }[] = [];
    let leftAlone = 0;
    for (const date of dates) {
      if (!ownedDays.has(date.getTime())) {
        leftAlone++;
        continue;
      }
      const status = await restoreDayFromEvidence(tx, record.employeeId, date, ctx, remark);
      if (status) restored.push({ date: date.toISOString().slice(0, 10), status });
      else leftAlone++;
    }

    await logRevoke(
      {
        companyId,
        entityType: 'OnDutyRequest',
        entityId: requestId,
        userId,
        reason,
        before: {
          status: record.status,
          rejectionReason: record.rejectionReason,
          employeeId: record.employeeId,
          fromDate: record.fromDate,
          toDate: record.toDate,
          siteId: record.siteId,
        },
        after: { status: REVOKED_STATUS, restoredDays: restored, daysLeftAlone: leftAlone },
      },
      tx
    );
    return { restored, leftAlone };
  }, TX_OPTS);

  if (!result) {
    return NextResponse.json({ error: 'This request was changed by someone else just now — reload and try again.' }, { status: 409 });
  }

  // Live OD never marked the day 'OnDuty': re-derive it so the OD time stops counting.
  if (isLiveOd(record)) await applyLiveOdDecision(record, 'revoked', companyId, userId);

  for (const { year, month } of calendarMonthsOf(dates)) {
    await refreshSummariesForCalendarMonth(record.employeeId, year, month);
  }

  await notifyEssRequest({
    companyId,
    kind: 'ON_DUTY',
    action: 'REVOKED',
    employeeId: record.employeeId,
    requestId,
    period: formatPeriod(record.fromDate, record.toDate),
    reason,
    linkPath: `/ess/on-duty?open=${requestId}`,
  });

  const n = result.restored.length;
  return NextResponse.json({
    message:
      `On-Duty request revoked — ${n} day${n === 1 ? '' : 's'} put back to what the punches show.` +
      (result.leftAlone ? ` ${result.leftAlone} day${result.leftAlone === 1 ? ' was' : 's were'} changed since the approval and left as is.` : ''),
    id: requestId,
    status: REVOKED_STATUS,
    restoredDays: result.restored,
    daysLeftAlone: result.leftAlone,
  });
}
