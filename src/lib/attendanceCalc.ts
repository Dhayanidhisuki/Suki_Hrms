/**
 * Shared attendance calculation helpers.
 *
 * Used by both the API layer (to compute and persist derived fields) and the
 * UI layer (to display LOM after shift grace and OT after the configured
 * threshold), so the numbers shown on screen always match what payroll uses.
 */

export interface ShiftMasterLite {
  startTime: string; // "HH:mm"
  endTime: string; // "HH:mm"
  graceMinutes: number;
  nightAllowed?: boolean;
}

export interface OtPlanLite {
  applicableAfterMinutes: number;
  maxOtHoursPerDay?: number | null;
  // Floors payable OT to the last completed wall-clock mark of this size
  // (e.g. 60 -> the top of the hour), not to N minutes counted from
  // shift-end — see computeOtPayableMinutes. null/0 = no rounding.
  roundingSlabMinutes?: number | null;
}

export interface LomConfigLite {
  graceMinutesExempt: number;
  dailyLomCap?: number | null;
}

/**
 * A day with in + out punches is Present from this many worked minutes,
 * Half day below it (but above zero), Absent at zero. Shared by biometric
 * conversion (persisting the status) and the Daily Attendance edit modal
 * (suggesting it live as HR keys the times), so the two never disagree.
 * The 7-hour figure is a documented guess pending the client's real policy.
 */
export const HALF_DAY_THRESHOLD_MINUTES = 7 * 60;

export type PunchDerivedStatus = 'Present' | 'HalfDay' | 'Absent';

/** Status a complete in/out pair implies from its worked minutes. */
export function deriveAttendanceStatus(workingMinutes: number): PunchDerivedStatus {
  if (workingMinutes >= HALF_DAY_THRESHOLD_MINUTES) return 'Present';
  return workingMinutes > 0 ? 'HalfDay' : 'Absent';
}

/**
 * The grace a day's late arrival is measured against — the same rule LOM
 * uses (computeLomMinutes): the shift's grace, else the company's LOM
 * "grace minutes exempt", else 0.
 */
export function graceFor(shift: { graceMinutes: number } | null | undefined, lomConfig: { graceMinutesExempt: number } | null | undefined): number {
  return shift?.graceMinutes ?? lomConfig?.graceMinutesExempt ?? 0;
}

/**
 * Late-in to SHOW: the stored late minutes (punch-in minus shift start) less
 * the grace. 09:44 on a 09:30 shift with 10 min grace → 4 min; within grace
 * → 0 (not late). Display only — the stored lateMinutes stays the raw figure,
 * which LOM and payroll take grace off themselves.
 */
export function lateAfterGrace(lateMinutes: number | null | undefined, graceMinutes: number): number {
  return Math.max(0, (lateMinutes || 0) - Math.max(0, graceMinutes || 0));
}

/**
 * Minutes of APPROVED permission that fall inside the late window — from the
 * shift start to the punch-in. Morning permission 09:30–10:00 on a 09:30 shift
 * covers up to 30 late minutes; an evening 17:30–18:30 permission covers none
 * (it excuses an early exit, not lateness). Times are minutes from midnight,
 * as the wall-clock times are stored; a window across midnight (night shift)
 * is matched on either side of it.
 */
export function permissionOverlapWithLate(
  shiftStartMinutes: number,
  lateMinutes: number,
  windows: Array<{ from: number; to: number }>,
): number {
  const late = Math.max(0, lateMinutes || 0);
  if (!late || !windows.length) return 0;
  const start = shiftStartMinutes;
  const end = shiftStartMinutes + late;
  let covered = 0;
  for (const w of windows) {
    let best = 0;
    for (const shift of [0, 1440, -1440]) {
      const from = w.from + shift;
      const to = (w.to < w.from ? w.to + 1440 : w.to) + shift;
      best = Math.max(best, Math.max(0, Math.min(to, end) - Math.max(from, start)));
    }
    covered += best;
  }
  return Math.min(late, covered);
}

/**
 * True when an approved permission overlaps the late window (shift start →
 * punch-in). On such a day NO grace applies (rule agreed 2026-11-29): the
 * permission covers the late minutes, and every late minute it does not
 * cover counts. An evening permission (early exit) never matches, so a day
 * with only that keeps its grace for the morning.
 */
export function permissionCoversLate(
  shiftStartMinutes: number | null,
  lateMinutes: number | null | undefined,
  permissionWindows: Array<{ from: number; to: number }> | null | undefined,
): boolean {
  if (shiftStartMinutes == null || !(lateMinutes && lateMinutes > 0) || !permissionWindows?.length) return false;
  return permissionOverlapWithLate(shiftStartMinutes, lateMinutes, permissionWindows) > 0;
}

/**
 * Late-in to SHOW. Without a permission in the late window: raw late − grace.
 * With one: raw late − the permission inside the late window, NO grace
 * (2026-11-29). 09:30 shift, grace 10, 09:30–10:00 approved: in 10:00 → 0;
 * in 10:05 → 35 − 30 = 5; in 09:50 → 0. Display only.
 */
export function lateShownMinutes(
  lateMinutes: number | null | undefined,
  graceMinutes: number,
  shiftStartMinutes: number | null,
  permissionWindows: Array<{ from: number; to: number }>,
): number {
  if (shiftStartMinutes == null || !permissionCoversLate(shiftStartMinutes, lateMinutes, permissionWindows)) {
    return lateAfterGrace(lateMinutes, graceMinutes);
  }
  const late = Math.max(0, lateMinutes || 0);
  return Math.max(0, late - permissionOverlapWithLate(shiftStartMinutes, late, permissionWindows));
}

/**
 * Parse "HH:mm" into minutes from midnight.
 */
export function parseShiftTime(t: string): number {
  // Shift masters historically carry "HH.mm" ("09.30") alongside "HH:mm" —
  // a naive split(':') reads that as 9.3 hours (09:18), which silently
  // miscomputes late/early/OT for every row on such a shift. Normalise
  // separators first; also accept bare "0930".
  const s = t.trim().replace(/[.\s]+/g, ':');
  const bare = /^(\d{3,4})$/.exec(s);
  if (bare) return Number(s.slice(0, s.length - 2)) * 60 + Number(s.slice(-2));
  const [h, m] = s.split(':').map(Number);
  return h * 60 + (m || 0);
}

/**
 * Returns true if the shift end time is earlier than or equal to the start
 * time, meaning the shift crosses midnight (e.g. 22:00 -> 06:00).
 */
export function shiftCrossesMidnight(shift: ShiftMasterLite): boolean {
  const start = parseShiftTime(shift.startTime);
  const end = parseShiftTime(shift.endTime);
  return end <= start;
}

/** Length of a shift in minutes, overnight-aware (22:00–06:00 is 480). */
export function shiftLengthMinutes(shift: ShiftMasterLite): number {
  const start = parseShiftTime(shift.startTime);
  const end = parseShiftTime(shift.endTime);
  return end > start ? end - start : 24 * 60 - start + end;
}

/**
 * Late arrival made up by staying late (rule agreed 2026-11-11).
 *
 * An employee who came in later than the grace allows has made up for it when
 * they stayed after the shift end for at least the late minutes beyond grace,
 * without leaving early. With no early-out, "stayed after shift end ≥ late −
 * grace" is the same as "worked ≥ shift length − grace", which is what this
 * checks — so it works from the stored worked minutes alone.
 *
 * When it holds:
 *   - LOM: the late minutes are not charged (computeLomMinutes);
 *   - OT: only time worked beyond the full shift counts, not all clock time
 *     after the shift end — the stay-late time first makes up the late
 *     arrival, so the same minutes are never both excused and paid as OT
 *     (deriveStatusAndMinutes, computeAttendanceMetrics).
 *
 * Example, 09:30–18:30 shift (540 min), 10 min grace: in 10:30, out 19:40 →
 * 60 late (50 after grace), 550 worked ≥ 530, so LOM 0 and OT 550 − 540 = 10.
 * Out 19:00 instead → 510 worked < 530: LOM stays 50 and OT is unchanged.
 */
export function lateMadeUp(input: {
  lateMinutes: number;
  earlyOutMinutes: number;
  workedMinutes: number;
  shiftMinutes: number;
  graceMinutes: number;
}): boolean {
  const late = input.lateMinutes || 0;
  const grace = Math.max(0, input.graceMinutes || 0);
  if (late <= grace) return false; // nothing to make up
  if ((input.earlyOutMinutes || 0) > 0) return false;
  if (!(input.shiftMinutes > 0)) return false;
  return (input.workedMinutes || 0) >= input.shiftMinutes - grace;
}

/**
 * Partial make-up (rule agreed 2026-11-12): time stayed after the shift end
 * first covers a late arrival, minute for minute, even when it doesn't cover
 * all of it. True whenever there is lateness beyond grace to cover and the
 * employee didn't leave early. Then:
 *   - LOM charges only the late minutes NOT covered (computeLomMinutes);
 *   - OT counts only time beyond the full shift, so the covering minutes are
 *     never both excused from LOM and paid as OT.
 * Fully made up (lateMadeUp) is the case where the covered part reaches all of it.
 */
export function lateOffsetByStayingBack(input: {
  lateMinutes: number;
  earlyOutMinutes: number;
  shiftMinutes: number;
  graceMinutes: number;
}): boolean {
  const late = input.lateMinutes || 0;
  const grace = Math.max(0, input.graceMinutes || 0);
  return late > grace && !((input.earlyOutMinutes || 0) > 0) && input.shiftMinutes > 0;
}

/**
 * Late minutes (after grace) still charged once the stay-back time is
 * credited: lateAfterGrace − minutes stayed after the shift end, never below 0.
 * With no early-out, minutes stayed after the shift end = worked − (shift − raw late).
 * Example 09:30–18:30 (540), grace 10: in 11:10, out 19:30 → raw late 100,
 * after grace 90, worked 500, stayed 500 − (540 − 100) = 60 → 30 charged.
 */
export function lateChargedAfterStayBack(lateMinutes: number, graceMinutes: number, workedMinutes: number, shiftMinutes: number): number {
  const late = Math.max(0, lateMinutes || 0);
  const afterGrace = Math.max(0, late - Math.max(0, graceMinutes || 0));
  const stayedAfter = Math.max(0, (workedMinutes || 0) - (shiftMinutes - late));
  return Math.max(0, afterGrace - stayedAfter);
}

/**
 * Minutes the punch-in came before the shift start (wall-clock, as stored).
 * 08:22 on a 09:30 shift → 68. Arrivals more than 12 h before the start are
 * treated as a different day's punch, not an early arrival.
 */
export function earlyArrivalMinutes(inTime: Date | string | null | undefined, shift: ShiftMasterLite | null | undefined): number {
  if (!inTime || !shift) return 0;
  const d = new Date(inTime);
  if (Number.isNaN(d.getTime())) return 0;
  const inMin = d.getUTCHours() * 60 + d.getUTCMinutes();
  const early = parseShiftTime(shift.startTime) - inMin;
  return early > 0 && early < 12 * 60 ? early : 0;
}

/**
 * Early arrival covering an early exit (rule agreed 2026-11-12) — applied
 * ONLY when the day's LOM is approved, never on its own: the approver sees it
 * on the LOM approval queue and approving deducts the LOM less this credit.
 * Minute for minute, and never more than the early-out (it never offsets
 * lateness, and never creates OT). In 08:22, out 17:26 on 09:30–18:30 →
 * early-out 64, came 68 early → credit 64, LOM 0.
 */
export function earlyInCreditMinutes(inTime: Date | string | null | undefined, earlyOutMinutes: number, shift: ShiftMasterLite | null | undefined): number {
  const early = Math.max(0, earlyOutMinutes || 0);
  if (!early) return 0;
  return Math.min(early, earlyArrivalMinutes(inTime, shift));
}

/**
 * Given an ISO in-time, out-time, and the assigned shift master, compute the
 * raw attendance metrics: late minutes, early-out minutes, working minutes,
 * and raw OT minutes (before the OT plan threshold is applied).
 *
 * Handles cross-midnight shifts (night shift 22:00 -> 06:00) where the out
 * punch falls on the next calendar day.
 */
export function computeAttendanceMetrics(
  inTime: Date | string | null,
  outTime: Date | string | null,
  shift: ShiftMasterLite | null
): {
  lateMinutes: number;
  earlyOutMinutes: number;
  workingMinutes: number;
  otMinutesCalculated: number;
} {
  if (!inTime || !outTime || !shift) {
    return { lateMinutes: 0, earlyOutMinutes: 0, workingMinutes: 0, otMinutesCalculated: 0 };
  }

  const inDate = new Date(inTime);
  const outDate = new Date(outTime);

  const inMin = inDate.getUTCHours() * 60 + inDate.getUTCMinutes();
  let outMin = outDate.getUTCHours() * 60 + outDate.getUTCMinutes();

  const shiftStart = parseShiftTime(shift.startTime);
  const shiftEndRaw = parseShiftTime(shift.endTime);
  const crosses = shiftCrossesMidnight(shift);
  const shiftEnd = crosses ? shiftEndRaw + 24 * 60 : shiftEndRaw;

  // If out is on a different calendar day than in, add 24h
  const inDay = inDate.toISOString().slice(0, 10);
  const outDay = outDate.toISOString().slice(0, 10);
  if (inDay !== outDay) {
    outMin += 24 * 60;
  }

  const lateMinutes = Math.max(0, inMin - shiftStart);
  const workingMinutes = outMin - inMin;

  let earlyOutMinutes = 0;
  let otMinutesCalculated = 0;

  if (outMin < shiftEnd) {
    earlyOutMinutes = shiftEnd - outMin;
  } else if (outMin > shiftEnd) {
    otMinutesCalculated = outMin - shiftEnd;
  }

  const worked = Math.max(0, workingMinutes);
  // Late arrival (partly) made up by staying late: the stay-back time covers the
  // lateness first, so only time beyond the full shift is OT.
  const shiftMinutes = shiftEnd - shiftStart;
  if (lateOffsetByStayingBack({ lateMinutes, earlyOutMinutes, shiftMinutes, graceMinutes: shift.graceMinutes })) {
    otMinutesCalculated = Math.max(0, worked - shiftMinutes);
  }

  return { lateMinutes, earlyOutMinutes, workingMinutes: worked, otMinutesCalculated };
}

/**
 * The day's chargeable late and early-out minutes, before the daily cap: grace,
 * stay-back and approved permission taken off as computeLomMinutes describes.
 * Permission covers the late minutes first, then the early-out.
 */
export function lomDayParts(
  lateMinutes: number,
  earlyOutMinutes: number,
  shift: ShiftMasterLite | null,
  lomConfig: LomConfigLite | null,
  permissionExcusedMinutes = 0,
  workedMinutes: number | null = null,
  /** The day's approved permission times (minutes from midnight). One inside the late window switches grace off (2026-11-29). */
  permissionWindows: Array<{ from: number; to: number }> | null = null
): { late: number; early: number } {
  const noGrace = !!shift && permissionCoversLate(parseShiftTime(shift.startTime), lateMinutes, permissionWindows);
  const shiftGrace = noGrace ? 0 : shift?.graceMinutes ?? lomConfig?.graceMinutesExempt ?? 0;
  let late = Math.max(0, (lateMinutes || 0) - shiftGrace);
  // Partial make-up: minutes stayed after the shift end cover the lateness minute for minute.
  if (shift && workedMinutes != null) {
    const shiftMinutes = shiftLengthMinutes(shift);
    if (lateOffsetByStayingBack({ lateMinutes, earlyOutMinutes, shiftMinutes, graceMinutes: shiftGrace })) {
      late = lateChargedAfterStayBack(lateMinutes, shiftGrace, workedMinutes, shiftMinutes);
    }
  }
  const excused = Math.max(0, permissionExcusedMinutes || 0);
  const excusedLate = Math.min(late, excused);
  return { late: late - excusedLate, early: Math.max(0, (earlyOutMinutes || 0) - (excused - excusedLate)) };
}

/**
 * Compute LOM minutes for a single attendance day, using the shift master's
 * grace minutes (preferred) and falling back to the company-level LOM config
 * grace. Applies the daily LOM cap if configured.
 *
 *   lateAfterGrace = max(0, lateMinutes - shiftGrace)
 *   lateAfterGrace -= minutes stayed after the shift end (partial make-up,
 *                    lateChargedAfterStayBack — needs workedMinutes and the shift;
 *                    no credit when the employee also left early)
 *   rawLom = lateAfterGrace + earlyOutMinutes
 *   afterPermission = max(0, rawLom - permissionExcusedMinutes)
 *   lomCapped = dailyCap > 0 ? min(afterPermission, dailyCap) : afterPermission
 *
 * Important: grace is applied to late minutes only, not early-out minutes.
 *
 * `permissionExcusedMinutes` is the day's APPROVED permission, in minutes.
 * Permission is granted precisely so the employee can arrive late or leave
 * early without penalty, so those minutes are deducted from the day's LOM —
 * but only as many as were granted, so a short request cannot excuse a long
 * absence. Pending requests excuse nothing; callers pass approved only.
 *
 * No grace on a permission day (2026-11-29): when `permissionWindows` holds
 * an approved permission inside the late window, grace is 0 — the
 * permission covers the lateness and the rest counts from the first minute.
 * 09:30 shift, grace 10, 09:30–10:00 approved: in 10:15 → 45 − 30 = 15 LOM
 * (was 5). Without windows (or with only an evening permission) grace stays.
 */
export function computeLomMinutes(
  lateMinutes: number,
  earlyOutMinutes: number,
  shift: ShiftMasterLite | null,
  lomConfig: LomConfigLite | null,
  permissionExcusedMinutes = 0,
  /** The day's worked minutes. When given (with a shift), time stayed after the shift end is credited against the late minutes. */
  workedMinutes: number | null = null,
  /** The day's approved permission times; one inside the late window means no grace (2026-11-29). */
  permissionWindows: Array<{ from: number; to: number }> | null = null
): number {
  const { late, early } = lomDayParts(lateMinutes, earlyOutMinutes, shift, lomConfig, permissionExcusedMinutes, workedMinutes, permissionWindows);
  const lom = late + early;
  const cap = lomConfig?.dailyLomCap;
  return cap && cap > 0 && lom > cap ? cap : lom;
}

/**
 * Compute payable OT minutes for a single attendance day, applying the OT
 * plan's threshold as a qualification condition, then (when a rounding slab
 * and the shift's end time-of-day are both available) flooring the payable
 * amount to the last completed WALL-CLOCK mark of that slab size — e.g. a
 * 60-minute slab floors to the top of the hour (6:00, 7:00, 8:00pm...), not
 * to 60 minutes counted from shift-end. Example: shift ends 5:30pm, checkout
 * 6:54pm (84 raw minutes) with a 60-min slab -> the last completed hour mark
 * before 6:54pm is 6:00pm, so payable OT is 5:30-6:00pm = 30 minutes, not 60.
 * Finally applies the daily cap.
 *
 *   if otMinutesCalculated < applicableAfterMinutes:
 *     payable = 0
 *   else if roundingSlabMinutes set and shiftEndTimeOfDayMinutes given:
 *     checkoutTod = shiftEndTod + otMinutesCalculated
 *     boundary = floor(checkoutTod / slab) * slab
 *     payable = max(0, boundary - shiftEndTod)
 *   else:
 *     payable = otMinutesCalculated
 *   payable = min(payable, maxDailyCapMinutes)
 */
export function computeOtPayableMinutes(
  otMinutesCalculated: number,
  otPlan: OtPlanLite | null,
  shiftEndTimeOfDayMinutes?: number
): number {
  const threshold = otPlan?.applicableAfterMinutes ?? 0;
  const raw = otMinutesCalculated || 0;
  if (raw < threshold) return 0;

  let payable = raw;
  const slab = otPlan?.roundingSlabMinutes;
  if (slab && slab > 0 && shiftEndTimeOfDayMinutes != null) {
    const shiftEndTod = ((shiftEndTimeOfDayMinutes % 1440) + 1440) % 1440;
    const checkoutTod = shiftEndTod + raw;
    const boundary = Math.floor(checkoutTod / slab) * slab;
    payable = Math.max(0, boundary - shiftEndTod);
  }

  const capMin = otPlan?.maxOtHoursPerDay ? otPlan.maxOtHoursPerDay * 60 : 0;
  if (capMin > 0) return Math.min(payable, capMin);
  return payable;
}

/**
 * Apply a monthly OT hours cap to an already-summed (hours, amount) pair.
 * When the cap bites, the amount is scaled by cappedHours / uncappedHours so
 * the payout shrinks in step with the hours — never clamp hours alone.
 * A null/undefined cap means no cap.
 */
export function applyMonthlyOtCap(
  totalOtHours: number,
  totalOtAmount: number,
  maxOtHoursPerMonth: number | null | undefined
): { totalOtHours: number; totalOtAmount: number } {
  if (maxOtHoursPerMonth == null || totalOtHours <= maxOtHoursPerMonth || totalOtHours <= 0) {
    return { totalOtHours, totalOtAmount };
  }
  const cappedHours = Math.max(0, maxOtHoursPerMonth);
  return {
    totalOtHours: cappedHours,
    totalOtAmount: totalOtAmount * (cappedHours / totalOtHours),
  };
}
