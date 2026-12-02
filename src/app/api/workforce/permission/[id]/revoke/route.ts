/**
 * POST /api/workforce/permission/[id]/revoke  { reason }
 *   — Admin only (src/lib/approvalRevoke.ts): withdraws an APPROVED permission.
 *
 * What the HR-stage approve (../approve/route.ts) wrote, and how it is undone:
 *   status 'approved' → 'revoked' (final); rejectionReason → "Revoked by
 *     Admin: <reason>". approvedByUserId / approvedAt stay as they were — the
 *     revoke itself is in the AuditLog.
 *   exceedsAllowance / excessHours (this request's over-allowance flag) →
 *     false / 0, as before approval.
 *   usedHours / usageSettledAt (settlePermissionUsage) → null; the day's
 *     other approved requests are re-settled, since they shared the lateness /
 *     early exit with this one.
 *   The hours go back to the month's allowance: every allowance total (ESS
 *     pool, approve route, summary, approvals usage, monthly summary) counts
 *     status 'approved' / pending only, so a revoked request stops counting.
 *   Requests of the same month approved AFTER this one were flagged with this
 *     one's hours counted in their excess — their excess is reduced by these
 *     hours (src/lib/permissionRevoke.ts), as if this one had never been
 *     approved — except one whose own date is in a locked salary month.
 *   LOM / late marks: approved permission excuses late / early minutes only at
 *     read time (permissionExcuse.ts, lateGrace.ts, attendanceDayMarksDb.ts),
 *     all on status 'approved' — nothing stored on the day to put back.
 *   Comp-off: approved permission counts toward a weekly-off / holiday day's
 *     comp-off minimum hours; the day's comp-off queue is re-checked
 *     (recheckCompOffQueue), so a still-pending entry that no longer
 *     qualifies leaves the queue.
 *   The month's attendance summary (permission hours / excess → LOP) is
 *     refreshed.
 *
 * Refused: not approved; the date is in a frozen / Ready-for-Payroll / paid
 * month; the Admin's own request; the day's comp-off was already APPROVED and
 * would not qualify without this permission (revoke that OT / comp-off day
 * first, attendance/ot/[id]/revoke — the credit is not taken back from here).
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { refreshSummariesForCalendarMonth } from '@/lib/biometricConversion';
import { notifyEssRequest, formatPeriod } from '@/lib/ess/notifyRequest';
import { settlePermissionUsage } from '@/lib/permissionUsage';
import { getAttendanceLock } from '@/lib/attendanceFreeze';
import { recheckCompOffQueue } from '@/lib/attendanceHistory';
import { approvedPermissionMinutes, compOffCandidateFor } from '@/lib/compOffCandidate';
import { approvedAfter, excessAfterRevoke } from '@/lib/permissionRevoke';
import {
  REVOKED_STATUS,
  logRevoke,
  notApprovedError,
  refuseSelfRevoke,
  revokeGate,
  revokeLockError,
  revokeNote,
} from '@/lib/approvalRevoke';

const TX_OPTS = { maxWait: 10_000, timeout: 60_000 };

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await revokeGate(request);
  if (!gate.ok) return gate.response;
  const { userId, companyId, reason } = gate;

  const { id } = await params;
  const requestId = Number(id);
  if (!Number.isInteger(requestId) || requestId <= 0) {
    return NextResponse.json({ error: 'Permission request not found' }, { status: 404 });
  }
  const record = await prisma.permissionRequest.findFirst({ where: { id: requestId, employee: { companyId } } });
  if (!record) {
    return NextResponse.json({ error: 'Permission request not found' }, { status: 404 });
  }

  const selfErr = await refuseSelfRevoke(request, record.employeeId);
  if (selfErr) return selfErr;

  if (record.status !== 'approved') return notApprovedError(record.status);

  const lockErr = await revokeLockError(record.employeeId, record.date);
  if (lockErr) return lockErr;

  const hours = Number(record.hours);

  // A comp-off already approved for this day may have qualified only because
  // this permission's hours counted toward its minimum. That credit is a
  // separate decision this route cannot take back — refuse rather than leave it.
  const day = await prisma.dailyAttendance.findUnique({
    where: { employeeId_date: { employeeId: record.employeeId, date: record.date } },
    select: { status: true, workingMinutes: true, isWeeklyOffWorked: true, isHolidayWorked: true, otApprovalStatus: true },
  });
  if (day && day.otApprovalStatus === 'approved' && (day.isWeeklyOffWorked || day.isHolidayWorked)) {
    const others = Math.max(0, (await approvedPermissionMinutes(prisma, record.employeeId, record.date)) - Math.round(hours * 60));
    const without = await compOffCandidateFor(prisma, record.employeeId, {
      status: day.status,
      workingMinutes: day.workingMinutes,
      isWeeklyOffWorked: day.isWeeklyOffWorked,
      isHolidayWorked: day.isHolidayWorked,
      permissionMinutes: others,
    });
    if (!without.otEligible && !without.candidate) {
      return NextResponse.json(
        {
          error: `The comp-off for ${formatPeriod(record.date)} was approved counting this permission's hours, and the day does not qualify without them. Revoke that day's comp-off (Overtime approval) first.`,
        },
        { status: 409 }
      );
    }
  }

  const monthStart = new Date(Date.UTC(record.date.getUTCFullYear(), record.date.getUTCMonth(), 1));
  const monthEnd = new Date(Date.UTC(record.date.getUTCFullYear(), record.date.getUTCMonth() + 1, 1));
  const actor = { userId, changedBySource: 'manual' };

  const result = await prisma.$transaction(async (tx) => {
    const flipped = await tx.permissionRequest.updateMany({
      where: { id: requestId, status: 'approved' },
      data: {
        status: REVOKED_STATUS,
        rejectionReason: revokeNote(reason),
        exceedsAllowance: false,
        excessHours: 0,
        usedHours: null,
        usageSettledAt: null,
      },
    });
    if (flipped.count === 0) return null;

    // Later approvals of the month counted these hours in their excess.
    const flagged = await tx.permissionRequest.findMany({
      where: {
        employeeId: record.employeeId,
        status: 'approved',
        exceedsAllowance: true,
        date: { gte: monthStart, lt: monthEnd },
        id: { not: requestId },
      },
      select: { id: true, date: true, approvedAt: true, excessHours: true },
    });
    const excessAdjusted: Array<{ id: number; from: number; to: number }> = [];
    for (const r of flagged) {
      if (!approvedAfter(record, r)) continue;
      const before = Number(r.excessHours);
      const next = excessAfterRevoke(before, hours);
      if (next.excessHours === before) continue;
      // A salary month already frozen / with payroll keeps what it was paid on.
      if (await getAttendanceLock(record.employeeId, r.date, tx)) continue;
      await tx.permissionRequest.update({ where: { id: r.id }, data: next });
      excessAdjusted.push({ id: r.id, from: before, to: next.excessHours });
    }

    // Approval re-checked the day's comp-off queue with these hours counted;
    // re-check it now that they no longer count.
    await recheckCompOffQueue(tx, record.employeeId, record.date, actor);
    return { excessAdjusted };
  }, TX_OPTS);

  if (!result) {
    return NextResponse.json({ error: 'This request was changed by someone else just now — reload and try again.' }, { status: 409 });
  }

  // The day's other approved requests shared the lateness / early exit with
  // this one — settle them again (best effort, as on approval).
  await settlePermissionUsage(prisma, record.employeeId, record.date);
  // Every salary month overlapping the calendar month whose excess flags moved.
  await refreshSummariesForCalendarMonth(record.employeeId, record.date.getUTCFullYear(), record.date.getUTCMonth() + 1);

  await logRevoke({
    companyId,
    entityType: 'PermissionRequest',
    entityId: requestId,
    userId,
    reason,
    before: {
      status: record.status,
      employeeId: record.employeeId,
      date: record.date,
      hours,
      exceedsAllowance: record.exceedsAllowance,
      excessHours: Number(record.excessHours),
      usedHours: record.usedHours == null ? null : Number(record.usedHours),
      approvedByUserId: record.approvedByUserId,
      approvedAt: record.approvedAt,
    },
    after: { status: REVOKED_STATUS, exceedsAllowance: false, excessHours: 0, usedHours: null, excessAdjusted: result.excessAdjusted },
  });

  await notifyEssRequest({
    companyId,
    kind: 'PERMISSION',
    action: 'REVOKED',
    employeeId: record.employeeId,
    requestId,
    period: formatPeriod(record.date),
    reason,
    linkPath: `/ess/permission?open=${requestId}`,
  });

  return NextResponse.json({
    message: `Permission approval revoked — ${hours} h back in the month's allowance.`,
    id: requestId,
    status: REVOKED_STATUS,
    hoursReturned: hours,
    excessAdjusted: result.excessAdjusted,
  });
}
