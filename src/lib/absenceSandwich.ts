/**
 * Sandwich on absences (Suki, 2026-12-05) — pure functions, no database.
 *
 * The leave sandwich rule (leave/sandwichRules.ts) only runs when a leave is
 * applied. An employee who simply does not come in (A) — or has LOP — on both
 * sides of a weekly off / holiday would otherwise still be paid for that off
 * day. Under the company rule ALWAYS_LOP such an off day is LOP too:
 *
 *   A | WO | A        → the WO is LOP
 *   LOP | H | WO | A  → H and WO are LOP (a run of off days counts whole)
 *   A | WO | P        → no sandwich (worked on one side)
 *   A | WO | HD / L   → no sandwich (half day or paid leave on one side —
 *                       paid leave on both sides is the leave rule's job)
 *   A | WO | (future / not yet known) → no sandwich yet
 *
 * A worked off day is never sandwiched. A holiday counts only when the
 * company's holiday rule says holidays count like weekly offs.
 * Display (the monthly grid) and pay (the monthly summary) use the same result.
 */

import { dayCode, type DayCodeRecord } from './attendanceDayMarks';

/** How a day takes part in the rule. */
export type SandwichSlot =
  /** A weekly off / holiday still paid as one (no punch, no leave, no LOP on it). */
  | 'OFF'
  /** A full unpaid day: absent (incl. a past working day with no record) or LOP. */
  | 'UNPAID'
  /** Anything else: present, half day, paid leave, on duty, missing punch, worked off day. */
  | 'OTHER'
  /** Not known yet (today, the future) or outside employment — never a side. */
  | 'UNKNOWN';

export interface SlotDay {
  /** YYYY-MM-DD; the list must be consecutive calendar days in order. */
  date: string;
  slot: SandwichSlot;
  /** A declared holiday (not a weekly off). */
  holiday: boolean;
}

export interface SlotContext {
  holiday: boolean;
  weeklyOff: boolean;
  /** The day is over (before today). */
  past: boolean;
  today: boolean;
  employed: boolean;
}

/** The slot of one day — read through the grid's own day code so both agree. */
export function slotOf(rec: (DayCodeRecord & { status: string }) | null | undefined, c: SlotContext): SandwichSlot {
  if (!c.employed) return 'UNKNOWN';
  const code = dayCode(rec, c);
  if (code === 'WO' || code === 'H') {
    // Only an off day that is still paid can become LOP. An off-day row that is
    // already Absent / LOP costs pay on its own — it is an unpaid side instead.
    if (!rec || rec.status === 'WeeklyOff' || rec.status === 'Holiday') return 'OFF';
    return rec.status === 'Absent' || rec.status === 'LOP' ? 'UNPAID' : 'OTHER';
  }
  if (code === 'A' || code === 'LOP') return 'UNPAID';
  if (code === '') return 'UNKNOWN';
  return 'OTHER';
}

/**
 * The off days that become LOP: every run of OFF days with an UNPAID day
 * directly before and after it. `holidaysCount` false: holidays in the run stay
 * paid (they still do not break the run), as the leave rule does.
 */
export function absenceSandwichDates(days: SlotDay[], holidaysCount = true): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < days.length) {
    if (days[i].slot !== 'OFF') {
      i++;
      continue;
    }
    const start = i;
    while (i < days.length && days[i].slot === 'OFF') i++;
    const before = days[start - 1];
    const after = days[i];
    if (before?.slot !== 'UNPAID' || after?.slot !== 'UNPAID') continue;
    for (let k = start; k < i; k++) {
      if (holidaysCount || !days[k].holiday) out.push(days[k].date);
    }
  }
  return out;
}
