/**
 * Shift-aware punch pairing for the biometric sync.
 *
 * The device rolls punches up per calendar date, which breaks any shift that
 * crosses midnight (or is worked on a day other than the roster says). This
 * module rebuilds each employee's punch stream and pairs it by SHIFT instead:
 *
 *  - A punch that does not close an open shift is a check-in. It is matched
 *    to the shift whose start time is nearest, as long as the distance is
 *    within that shift's own punchToleranceMinutes (Masters > Shift Masters).
 *    A tie goes to the shift rostered for that day.
 *  - The check-out is the LAST punch within the matched shift's end plus
 *    OPEN_SHIFT_CARRY_MINUTES, extended by any later punch that is no shift's
 *    check-in (up to MAX_SHIFT_SPAN_MINUTES after the check-in). It may fall
 *    on the next calendar date, and it is never read as the next day's
 *    check-in. OT past the plan limit is
 *    not trimmed here: raw OT stays visible, payable OT is capped at
 *    approval (otPayable.ts) and HR can edit it.
 *  - A check-in that is not within any shift's tolerance is reported in
 *    `unmatched` so HR can be told, and is left as a lone punch on its own
 *    date (MissingPunch) rather than guessed.
 *
 * Pure: no DB access, so it is unit-testable.
 */

import type { ParsedDeviceDay } from './biometricApi';

/** How long after a shift's end a punch still closes that shift. */
export const OPEN_SHIFT_CARRY_MINUTES = 4 * 60;

/** Longest a shift can run, check-in to check-out, when closed by a punch that matches no shift start. */
export const MAX_SHIFT_SPAN_MINUTES = 24 * 60;

const MIN = 60_000;
const DAY_MS = 24 * 60 * MIN;

export interface MatchShift {
  id: number;
  startMinutes: number;
  standardMinutes: number;
  toleranceMinutes: number;
}

export interface MatchedDay extends ParsedDeviceDay {
  /** The shift this day's check-in matched; undefined for an unmatched lone punch. */
  matchedShiftId?: number;
}

export interface UnmatchedPunch {
  date: Date;
  at: Date;
}

export interface RegroupResult {
  days: MatchedDay[];
  unmatched: UnmatchedPunch[];
}

function utcMidnight(d: Date): number {
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

/** The nearest start instance (any shift, the day before/of/after) within tolerance. */
function nearestShiftStart(
  at: Date,
  shifts: MatchShift[],
  rosteredShiftId: number | null
): { shift: MatchShift; startMs: number } | null {
  const base = utcMidnight(at);
  let best: { shift: MatchShift; startMs: number; dist: number } | null = null;
  for (const shift of shifts) {
    for (const k of [-1, 0, 1]) {
      const startMs = base + k * DAY_MS + shift.startMinutes * MIN;
      const dist = Math.abs(at.getTime() - startMs);
      if (dist > shift.toleranceMinutes * MIN) continue;
      const better =
        !best ||
        dist < best.dist ||
        (dist === best.dist && shift.id === rosteredShiftId && best.shift.id !== rosteredShiftId);
      if (better) best = { shift, startMs, dist };
    }
  }
  return best ? { shift: best.shift, startMs: best.startMs } : null;
}

/**
 * Re-pairs one employee's device days by shift. `rosteredShiftId(date)` is the
 * shift rostered (or overridden) for a date, used only to break exact ties.
 */
export function regroupEmployeeDays(
  employeeDays: ParsedDeviceDay[],
  shifts: MatchShift[],
  rosteredShiftId: (date: Date) => number | null
): RegroupResult {
  const first = employeeDays[0];
  if (!first) return { days: [], unmatched: [] };

  // One ordered stream of distinct punch times (the rollup gives at most
  // firstIn + lastOut per date; anything in between is already lost).
  const stamps = new Set<number>();
  for (const d of employeeDays) {
    if (d.firstIn) stamps.add(d.firstIn.at.getTime());
    if (d.lastOut) stamps.add(d.lastOut.at.getTime());
  }
  const stream = [...stamps].sort((a, b) => a - b);

  const byDate = new Map<number, MatchedDay>();
  const unmatched: UnmatchedPunch[] = [];
  const make = (ms: number): { date: Date; punch: { date: Date; at: Date } } => {
    const at = new Date(ms);
    const date = new Date(utcMidnight(at));
    return { date, punch: { date, at } };
  };

  let i = 0;
  while (i < stream.length) {
    const inMs = stream[i];
    const inAt = new Date(inMs);
    const match = nearestShiftStart(inAt, shifts, rosteredShiftId(new Date(utcMidnight(inAt))));

    if (!match) {
      const { date, punch } = make(inMs);
      unmatched.push({ date, at: inAt });
      if (!byDate.has(date.getTime())) {
        byDate.set(date.getTime(), { userid: first.userid, username: first.username, date, firstIn: punch, lastOut: null, eventCount: 1 });
      }
      i += 1;
      continue;
    }

    const windowEnd = match.startMs + match.shift.standardMinutes * MIN + OPEN_SHIFT_CARRY_MINUTES * MIN;
    let j = i;
    while (j + 1 < stream.length && stream[j + 1] <= windowEnd) j += 1;
    // A later punch that is no shift's check-in still closes this open shift
    // (a long double shift), up to MAX_SHIFT_SPAN_MINUTES after the check-in.
    while (
      j + 1 < stream.length &&
      stream[j + 1] - inMs <= MAX_SHIFT_SPAN_MINUTES * MIN &&
      !nearestShiftStart(new Date(stream[j + 1]), shifts, null)
    ) {
      j += 1;
    }

    const shiftDate = new Date(utcMidnight(new Date(match.startMs)));
    const inPunch = make(inMs).punch;
    const outPunch = j > i ? make(stream[j]).punch : null;
    const key = shiftDate.getTime();
    const existing = byDate.get(key);
    if (existing && existing.matchedShiftId !== undefined) {
      // Two shifts on one calendar date (a double shift): keep one row per
      // date spanning both, so the upsert key stays unique.
      existing.lastOut = outPunch ?? existing.lastOut;
      existing.eventCount += j - i + 1;
    } else {
      byDate.set(key, {
        userid: first.userid,
        username: first.username,
        date: shiftDate,
        firstIn: inPunch,
        lastOut: outPunch,
        eventCount: j - i + 1,
        matchedShiftId: match.shift.id,
      });
    }
    i = j + 1;
  }

  return { days: [...byDate.values()].sort((a, b) => a.date.getTime() - b.date.getTime()), unmatched };
}
