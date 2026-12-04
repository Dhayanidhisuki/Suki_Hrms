/**
 * Monthly Attendance grid: the code a day shows and the corner flags on a
 * Present day (rules agreed 2026-11-25). Display only — nothing here changes a
 * saved day, LOM, OT or payroll.
 *
 * Codes
 *   P    present (two punches, or punched in today)
 *   A    no punch data, or unpaid leave that is not approved
 *   LOP  approved unpaid leave, or a day HR set to Loss of pay by hand
 *   L    approved paid leave      HD  half day      MP  only one punch
 *   OD   approved on duty         WO  week off      H   holiday
 *
 * Flags on P
 *   top left      red = late in · orange = late in, covered by permission · blue = came early
 *   bottom right  red = early out · orange = early out, covered by permission · blue = approved paid OT
 */

import {
  earlyArrivalMinutes,
  lateAfterGrace,
  lateShownMinutes,
  parseShiftTime,
  permissionCoversLate,
  permissionOverlapWithLate,
  shiftCrossesMidnight,
  type ShiftMasterLite,
} from './attendanceCalc';

export type DayCode = 'P' | 'A' | 'LOP' | 'L' | 'HD' | 'MP' | 'OD' | 'WO' | 'H' | '';
export type InMark = 'late' | 'late-permission' | 'early-in' | null;
export type OutMark = 'early-out' | 'early-permission' | null;

/** Arriving a few minutes early is normal; the blue top-left flag starts here. */
export const EARLY_IN_FLAG_MINUTES = 30;

export interface DayCodeRecord {
  status: string;
  inTime: string | Date | null;
  outTime: string | Date | null;
  workingMinutes: number;
  source: string | null;
  leaveApplicationId?: number | null;
  /** LEAVE | HALF | SANDWICH — set when a leave approval wrote the day. */
  leaveDayKind?: string | null;
}

/**
 * A weekly off or holiday that the sandwich rule turned into leave (LOP, or the
 * paid type under "paid side"): the leave approval wrote it with kind SANDWICH.
 */
export function isSandwichDay(rec: DayCodeRecord | null | undefined): boolean {
  return !!rec && rec.leaveDayKind === 'SANDWICH' && rec.leaveApplicationId != null && (rec.status === 'LOP' || rec.status === 'Leave');
}

export interface DayCodeContext {
  holiday: boolean;
  weeklyOff: boolean;
  /** The day is over (before today). */
  past: boolean;
  today: boolean;
  /** Joined already and not yet left. */
  employed: boolean;
}

export function dayCode(rec: DayCodeRecord | null | undefined, c: DayCodeContext): DayCode {
  if (!rec) {
    if (c.weeklyOff) return 'WO';
    if (c.holiday) return 'H';
    return c.past && c.employed ? 'A' : '';
  }
  const punches = (rec.inTime ? 1 : 0) + (rec.outTime ? 1 : 0);
  // A declared holiday stays H unless it was worked or has leave / on duty /
  // permission on it — or the sandwich rule counted it as LOP (it then costs pay).
  if (c.holiday && punches === 0 && !['Leave', 'OnDuty', 'Permission'].includes(rec.status) && !isSandwichDay(rec)) return 'H';

  switch (rec.status) {
    case 'OnDuty':
      return 'OD';
    case 'Leave':
      return 'L';
  }
  if (c.today && rec.inTime && !rec.outTime) return 'P'; // at work now

  switch (rec.status) {
    case 'WeeklyOff':
      return 'WO';
    case 'Holiday':
      return 'H';
    case 'Permission':
      return 'P';
    case 'HalfDay':
      return 'HD';
    case 'LOP':
      // Approved unpaid leave links its application. "SYSTEM_AUTO" is finalise
      // filling a day that had no punch and no leave — that is an absence.
      if (rec.leaveApplicationId != null) return 'LOP';
      return rec.source === 'SYSTEM_AUTO' ? 'A' : 'LOP';
  }
  if (punches === 1) return 'MP';
  if (rec.status === 'MissingPunch') return punches === 0 ? 'A' : 'MP';
  if (rec.status === 'Absent' || rec.workingMinutes === 0) return 'A';
  return 'P';
}

/** An approved permission request's times, in minutes from midnight. */
export type PermissionWindow = { from: number; to: number };

export interface DayMarkInput {
  /** Stored (raw) minutes: grace and permission not taken off. */
  lateMinutes: number | null | undefined;
  earlyOutMinutes: number | null | undefined;
  inTime: string | Date | null;
  shift: ShiftMasterLite | null;
  graceMinutes: number;
  permissions: PermissionWindow[];
}

export function dayMarks(i: DayMarkInput): { in: InMark; out: OutMark } {
  const start = i.shift ? parseShiftTime(i.shift.startTime) : null;
  const early = Math.max(0, i.earlyOutMinutes ?? 0);
  let cameEarly = earlyArrivalMinutes(i.inTime, i.shift);

  // Out: permission covers the early exit first, then minutes worked before the shift make up the rest.
  let out: OutMark = null;
  if (early > 0) {
    let left = early;
    if (i.shift) {
      const end = parseShiftTime(i.shift.endTime) + (shiftCrossesMidnight(i.shift) ? 1440 : 0);
      left -= permissionOverlapWithLate(end - early, early, i.permissions);
    }
    const byPermission = left < early;
    const credit = Math.min(left, cameEarly);
    left -= credit;
    cameEarly -= credit;
    if (left > 0) out = 'early-out';
    else if (byPermission) out = 'early-permission';
  }

  let mark: InMark = null;
  if (lateShownMinutes(i.lateMinutes, i.graceMinutes, start, i.permissions) > 0) mark = 'late';
  else if (permissionCoversLate(start, i.lateMinutes, i.permissions) || lateAfterGrace(i.lateMinutes, i.graceMinutes) > 0) mark = 'late-permission';
  else if (cameEarly >= EARLY_IN_FLAG_MINUTES) mark = 'early-in';
  return { in: mark, out };
}
