/**
 * Comp-Off "Date Off" rule for a PAST day: a comp-off taken on a day that has
 * already gone by can only settle a day the employee was unpaid for — the
 * day's attendance must be LOP or Absent. Today and future days are the
 * normal "take a day off" case and are not restricted here.
 *
 * Used by the ESS Comp-Off calendar (GET /api/workforce/comp-off-eligible-dates
 * → `offDates`) and enforced on submit (POST /api/workforce/my-leave).
 */

import { prisma } from './prisma';
import { istWallClock, utcMidnight } from './attendancePunch';

/** DailyAttendance.status values a past comp-off may settle. */
export const COMP_OFF_SETTLES_STATUSES = ['LOP', 'Absent'] as const;

/** Today's date in IST as 'YYYY-MM-DD'. */
export function todayIstYmd(now: Date = new Date()): string {
  return utcMidnight(istWallClock(now)).toISOString().slice(0, 10);
}

/** Whether a past date-off is allowed for a day with this attendance status (null = no attendance row). */
export function pastOffDayAllowed(status: string | null | undefined): boolean {
  return !!status && (COMP_OFF_SETTLES_STATUSES as readonly string[]).includes(status);
}

/** Past days (before today, IST) the employee was LOP or Absent, as 'YYYY-MM-DD', oldest first. */
export async function pastUnpaidDays(employeeId: number, sinceYmd: string, now: Date = new Date()): Promise<string[]> {
  const rows = await prisma.dailyAttendance.findMany({
    where: {
      employeeId,
      status: { in: [...COMP_OFF_SETTLES_STATUSES] },
      date: { gte: new Date(`${sinceYmd}T00:00:00Z`), lt: new Date(`${todayIstYmd(now)}T00:00:00Z`) },
    },
    select: { date: true },
    orderBy: { date: 'asc' },
  });
  return rows.map((r) => r.date.toISOString().slice(0, 10));
}

/** Error message when `leaveYmd` is a past day that was not LOP / Absent, otherwise null. */
export async function compOffOffDayError(employeeId: number, leaveYmd: string, now: Date = new Date()): Promise<string | null> {
  if (leaveYmd >= todayIstYmd(now)) return null;
  const day = await prisma.dailyAttendance.findFirst({
    where: { employeeId, date: new Date(`${leaveYmd}T00:00:00Z`) },
    select: { status: true },
  });
  if (pastOffDayAllowed(day?.status)) return null;
  const shown = new Date(`${leaveYmd}T00:00:00Z`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
  return `A past Comp-Off date off must be a LOP or Absent day. ${shown} is ${day?.status ?? 'not marked'} in attendance.`;
}
