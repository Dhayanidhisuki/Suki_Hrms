/**
 * Classifies one DailyAttendance day into a display/aggregation bucket.
 *
 * Single source of truth for "what bucket is this day" — extracted from
 * Monthly Attendance so a second hand-copied classification never drifts
 * from it the way src/app/api/dashboard/overview/route.ts's own
 * ABSENT_STATUSES = ['Absent', 'LOP'] already has (that file is a separate
 * page's aggregation and is intentionally not touched here). Any new
 * aggregation over DailyAttendance rows should import dayStatus() from
 * here rather than re-deriving the same precedence by hand.
 */

export type DayStatusBucket =
  | 'none'
  | 'present'
  | 'absent'
  | 'lop'
  | 'leave'
  | 'overtime'
  | 'early-out'
  | 'weekly-off'
  | 'holiday'
  | 'permission'
  | 'half-day'
  | 'missing-punch';

export interface DayStatusFields {
  status: string;
  workingMinutes: number;
  earlyOutMinutes: number;
  otMinutesCalculated: number;
  otMinutesApproved: number | null;
}

export function dayStatus(day: DayStatusFields | undefined | null): DayStatusBucket {
  if (!day) return 'none';
  if (day.status === 'WeeklyOff') return 'weekly-off';
  if (day.status === 'Holiday') return 'holiday';
  if (day.status === 'Leave') return 'leave';
  if (day.status === 'Permission') return 'permission';
  // LOP, Half Day, and MissingPunch all come back from the API as their own
  // distinct status strings — checked ahead of the Absent/workingMinutes===0
  // catch-all below, which would otherwise silently swallow every such day
  // (workingMinutes is 0 on an LOP day, and just as often 0 on a
  // MissingPunch day — no complete in/out pair to compute a duration from)
  // into plain "Absent".
  if (day.status === 'LOP') return 'lop';
  if (day.status === 'HalfDay') return 'half-day';
  if (day.status === 'MissingPunch') return 'missing-punch';
  if (day.status === 'Absent' || day.workingMinutes === 0) return 'absent';
  if ((day.otMinutesApproved ?? day.otMinutesCalculated) > 0) return 'overtime';
  if (day.earlyOutMinutes > 0) return 'early-out';
  return 'present';
}
