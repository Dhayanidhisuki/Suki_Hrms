/**
 * What an OT decision does to a "worked late" web check-out (src/lib/lateCheckout.ts).
 * The recorded out is only the click time, so it stands only if that OT is approved in full:
 *   - rejected, or approved as 0: the day closes at shift end;
 *   - approved in part: the day closes at shift end + the approved minutes.
 * The click time stays in AttendanceSourceDay.lastSeenAt, and the earlier figures in the
 * day's history. Call it after the decision itself has been saved.
 */

import { prisma } from './prisma';
import { upsertDailyAttendanceWithHistory } from './attendanceHistory';
import { lateCheckoutRef, shiftEndFor } from './lateCheckout';

export interface DecidedDay {
  employeeId: number;
  date: Date;
  inTime: Date | null;
  outTime: Date | null;
  workingMinutes: number;
  outSourceRef: string | null;
}

/** `approved` OT minutes out of the `payable` figure the queue offered (0 = rejected). */
export async function applyLateCheckoutDecision(day: DecidedDay, approved: number, payable: number, userId: number): Promise<void> {
  if (day.outSourceRef !== lateCheckoutRef('worked') || !day.inTime || !day.outTime) return;
  if (approved > 0 && approved >= payable) return;

  const shiftEnd = await shiftEndFor(day.employeeId, day.date, day.inTime);
  const outTime = new Date(shiftEnd.getTime() + approved * 60_000);
  if (outTime.getTime() >= day.outTime.getTime()) return;
  const removed = Math.round((day.outTime.getTime() - outTime.getTime()) / 60_000);

  // The web punch is what a later re-merge reads, so it has to agree with the day.
  await prisma.attendanceSourceDay.updateMany({
    where: { employeeId: day.employeeId, date: day.date, source: 'hrms', sourceRowId: lateCheckoutRef('worked') },
    data: { outTime },
  });
  await upsertDailyAttendanceWithHistory(
    prisma,
    day.employeeId,
    day.date,
    { outTime, workingMinutes: Math.max(0, day.workingMinutes - removed), otMinutesCalculated: approved },
    { userId, changedBySource: 'manual' },
    // The decision just saved is never re-queued by this change.
    { preserveDecidedApprovals: true }
  );
}
