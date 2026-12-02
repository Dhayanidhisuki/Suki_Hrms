/**
 * POST /api/workforce/wfh/[id]/revoke  { reason }
 *   — Admin only (src/lib/approvalRevoke.ts): withdraws an APPROVED Work From
 *     Home request.
 *
 * What the HR-stage approve wrote, and how it is undone:
 *   WfhRequest.status 'approved' → 'revoked' (final); rejectionReason →
 *     "Revoked by Admin: <reason>". approvedByUserId / approvedAt stay as they
 *     were — the revoke itself is in the AuditLog.
 *   Every date fromDate..toDate was written status='Present' with the remark
 *     "Work From Home request #id: …" → each such day is re-derived from the
 *     punches actually captured (AttendanceSourceDay), else weekly off /
 *     holiday / Absent — restoreDayFromEvidence. Leave-linked days are left
 *     alone, and so is any day rewritten since the approval (its remark no
 *     longer carries this request's stamp).
 *   The approval also lets the web punch through the geofence on those dates
 *     (src/lib/attendancePunch.ts checkPunchGeofence) — that reads only
 *     status 'approved', so a revoked request stops counting by itself.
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

const TX_OPTS = { maxWait: 10_000, timeout: 60_000 };

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await revokeGate(request);
  if (!gate.ok) return gate.response;
  const { userId, companyId, reason } = gate;

  const { id } = await params;
  const requestId = Number(id);
  if (!Number.isInteger(requestId) || requestId <= 0) {
    return NextResponse.json({ error: 'WFH request not found' }, { status: 404 });
  }
  const record = await prisma.wfhRequest.findFirst({ where: { id: requestId, employee: { companyId } } });
  if (!record) {
    return NextResponse.json({ error: 'WFH request not found' }, { status: 404 });
  }

  const selfErr = await refuseSelfRevoke(request, record.employeeId);
  if (selfErr) return selfErr;

  if (record.status !== 'approved') return notApprovedError(record.status);

  const lockErr = await revokeLockError(record.employeeId, record.fromDate, record.toDate);
  if (lockErr) return lockErr;

  const dates = eachDay(record.fromDate, record.toDate);
  const ctx = await buildRestoreContext(companyId, record.employeeId, record.fromDate, record.toDate, userId);
  const remark = revokedDayRemark('Work From Home request', requestId, reason);

  const result = await prisma.$transaction(async (tx) => {
    const flipped = await tx.wfhRequest.updateMany({
      where: { id: requestId, status: 'approved' },
      data: { status: REVOKED_STATUS, rejectionReason: revokeNote(reason) },
    });
    if (flipped.count === 0) return null;

    const rows = await tx.dailyAttendance.findMany({
      where: { employeeId: record.employeeId, date: { gte: record.fromDate, lte: record.toDate } },
      select: { date: true, remarks: true },
    });
    const ownedDays = new Set(rows.filter((r) => dayOwnedBy(r, 'wfh', requestId)).map((r) => r.date.getTime()));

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
        entityType: 'WfhRequest',
        entityId: requestId,
        userId,
        reason,
        before: { status: record.status, rejectionReason: record.rejectionReason, employeeId: record.employeeId, fromDate: record.fromDate, toDate: record.toDate },
        after: { status: REVOKED_STATUS, restoredDays: restored, daysLeftAlone: leftAlone },
      },
      tx
    );
    return { restored, leftAlone };
  }, TX_OPTS);

  if (!result) {
    return NextResponse.json({ error: 'This request was changed by someone else just now — reload and try again.' }, { status: 409 });
  }

  for (const { year, month } of calendarMonthsOf(dates)) {
    await refreshSummariesForCalendarMonth(record.employeeId, year, month);
  }

  await notifyEssRequest({
    companyId,
    kind: 'WFH',
    action: 'REVOKED',
    employeeId: record.employeeId,
    requestId,
    period: formatPeriod(record.fromDate, record.toDate),
    reason,
    linkPath: `/ess/wfh?open=${requestId}`,
  });

  const n = result.restored.length;
  return NextResponse.json({
    message:
      `WFH request revoked — ${n} day${n === 1 ? '' : 's'} put back to what the punches show.` +
      (result.leftAlone ? ` ${result.leftAlone} day${result.leftAlone === 1 ? ' was' : 's were'} changed since the approval and left as is.` : ''),
    id: requestId,
    status: REVOKED_STATUS,
    restoredDays: result.restored,
    daysLeftAlone: result.leftAlone,
  });
}
