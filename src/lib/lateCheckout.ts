/**
 * Late check-out for the web punch (SOP "Missed Punch-Out & OT — App Development", 27 Nov 2026).
 *
 * An employee who punched in on an earlier day and never punched out has an "open day". While a
 * day is open, the web punch card shows only Check Out (for that day); Punch In for today
 * appears once it is closed, so yesterday's out and today's in are always two separate clicks.
 *
 * What the Check Out click is worth:
 *   - Within LATE_CHECKOUT_AFTER_MINUTES of shift end (e.g. a night shift punching out next
 *     morning): an ordinary punch-out at the click time.
 *   - Later than that, not OT-eligible: the day closes at shift end, no OT.
 *   - Later than that, OT-eligible, "forgot to punch out": closes at shift end, no OT.
 *   - Later than that, OT-eligible, "worked late": closes at the click time; the OT engine
 *     calculates OT from shift end and it goes to the normal OT approval queue — nothing is
 *     paid until approved (managers can approve fewer minutes than calculated).
 *
 * The click time is always kept: AttendanceSourceDay.lastSeenAt on the open day's web row.
 * The outcome is tagged on that row's sourceRowId (it flows to DailyAttendance.outSourceRef),
 * so the OT approval screen can mark these rows "Late checkout".
 */

import { prisma } from './prisma';
import { earliestIn, latestOut } from './attendancePunch';
import { resolveDailyShiftWithOverride, resolveEmployeeShiftConfig } from './biometricConversion';

/** A Check Out more than this long after shift end is a late check-out. */
export const LATE_CHECKOUT_AFTER_MINUTES = 120;

/** How far back an open day is looked for (covers a weekend between the open day and today). */
const LOOKBACK_DAYS = 4;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Statuses an open day can sit behind: days nobody works. Anything else in between means the open day is stale. */
const NON_WORKING_STATUSES = new Set(['WeeklyOff', 'Holiday']);

/** Approval-owned statuses — the merge never replaces them, so such a day is never offered for check-out. */
const DECISION_STATUSES = new Set(['Leave', 'OnDuty', 'Permission', 'WFH']);

export const LATE_CHECKOUT_REF_PREFIX = 'late-checkout';
export type LateCheckoutOutcome = 'worked' | 'forgot' | 'shift_end';
export const lateCheckoutRef = (o: LateCheckoutOutcome) => `${LATE_CHECKOUT_REF_PREFIX}:${o}`;

export interface OpenDay {
  /** The open day's date (UTC midnight, like every @db.Date column). */
  date: Date;
  /** Its check-in, IST wall clock (UTC fields read as IST digits). */
  inTime: Date;
  inSource: string;
  /** Shift end for that day, IST wall clock. */
  shiftEnd: Date;
  otEligible: boolean;
}

/** Shift end for the shift occurrence the check-in belongs to, as an IST wall clock. */
export async function shiftEndFor(employeeId: number, date: Date, inTime: Date): Promise<Date> {
  const config = await resolveEmployeeShiftConfig(employeeId);
  const shift = await resolveDailyShiftWithOverride(employeeId, date, config);
  if (shift.startMinutes === null || shift.endMinutes === null) {
    // No shift assigned: the flat standard day from the check-in.
    return new Date(inTime.getTime() + shift.standardMinutes * 60_000);
  }
  let end = date.getTime() + shift.endMinutes * 60_000;
  if (shift.endMinutes <= shift.startMinutes) end += DAY_MS; // overnight shift ends the next morning
  return new Date(end);
}

/**
 * The employee's open day, if any: the most recent earlier day with a check-in and no
 * check-out, offered only while today has no check-in and nothing but week-offs / holidays
 * lie between it and today. Older open days go through the Mis-punch request instead.
 */
export async function findOpenDay(employeeId: number, today: Date): Promise<OpenDay | null> {
  const from = new Date(today.getTime() - LOOKBACK_DAYS * DAY_MS);

  const [sourceRows, dailyRows] = await Promise.all([
    prisma.attendanceSourceDay.findMany({
      where: { employeeId, date: { gte: from, lte: today } },
      select: { date: true, source: true, inTime: true, outTime: true },
    }),
    prisma.dailyAttendance.findMany({
      where: { employeeId, date: { gte: from, lte: today } },
      select: { date: true, status: true, inTime: true, outTime: true },
    }),
  ]);

  // Already checked in today (any source): yesterday is no longer closable from here.
  const todayKey = today.getTime();
  if (earliestIn(sourceRows.filter((r) => r.date.getTime() === todayKey))) return null;
  if (dailyRows.some((r) => r.date.getTime() === todayKey && r.inTime)) return null;

  const earlier = sourceRows.filter((r) => r.date.getTime() < todayKey);
  if (earlier.length === 0) return null;
  const candidateKey = Math.max(...earlier.map((r) => r.date.getTime()));
  const candidateRows = earlier.filter((r) => r.date.getTime() === candidateKey);

  const firstIn = earliestIn(candidateRows);
  if (!firstIn || latestOut(candidateRows)) return null;

  const candidateDaily = dailyRows.find((r) => r.date.getTime() === candidateKey);
  if (candidateDaily?.outTime || (candidateDaily && DECISION_STATUSES.has(candidateDaily.status))) return null;

  // A working day recorded between the open day and today makes the open day stale.
  const between = dailyRows.filter((r) => r.date.getTime() > candidateKey && r.date.getTime() < todayKey);
  if (between.some((r) => !NON_WORKING_STATUSES.has(r.status))) return null;

  const date = new Date(candidateKey);
  // A pending or approved mis-punch request already owns this day.
  const mispunch = await prisma.mispunchCorrection.findFirst({
    where: { employeeId, date, status: { not: 'rejected' } },
    select: { id: true },
  });
  if (mispunch) return null;

  const [shiftEnd, jobInfo] = await Promise.all([
    shiftEndFor(employeeId, date, firstIn.inTime),
    prisma.jobInfo.findFirst({ where: { employeeId, effectiveTo: null }, select: { overtimeAllowed: true } }),
  ]);

  // Shift ended before they came in (wrong roster, swapped shift): closing at shift end would put
  // the out before the in. Leave the day as Missing Punch for the Mis-punch request.
  if (shiftEnd.getTime() <= firstIn.inTime.getTime()) return null;

  return { date, inTime: firstIn.inTime, inSource: firstIn.source, shiftEnd, otEligible: jobInfo?.overtimeAllowed ?? false };
}

/** Whether a Check Out at `clickWall` (IST wall clock) for `open` counts as a late check-out. */
export function isLateCheckout(open: OpenDay, clickWall: Date): boolean {
  return clickWall.getTime() - open.shiftEnd.getTime() > LATE_CHECKOUT_AFTER_MINUTES * 60_000;
}

/**
 * The out time to record for the open day and the tag that marks it.
 * `reason` matters only for an OT-eligible late check-out (required there).
 */
export function resolveCheckoutOut(
  open: OpenDay,
  clickWall: Date,
  reason: 'worked' | 'forgot' | null
): { outTime: Date; ref: string | null } | { error: string } {
  if (!isLateCheckout(open, clickWall)) return { outTime: clickWall, ref: null };
  if (!open.otEligible) return { outTime: open.shiftEnd, ref: lateCheckoutRef('shift_end') };
  if (reason === 'worked') return { outTime: clickWall, ref: lateCheckoutRef('worked') };
  if (reason === 'forgot') return { outTime: open.shiftEnd, ref: lateCheckoutRef('forgot') };
  return { error: 'Tell us whether you worked late or forgot to punch out.' };
}
