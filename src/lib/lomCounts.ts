/**
 * LOM by counts (Masters > LOM Configuration > "Late / early counts").
 *
 * Instead of adding up late and early minutes, each late-in and early-out
 * OCCURRENCE in the salary month is counted, and every N counts cost a fixed
 * part of a day. Everything is the company's own setting. With 3 counts =
 * half a day, 3 lates and 3 earlies give:
 *   ADD       3 + 3 = 6 counts            → 1 day
 *   HIGHER    the larger of 3 and 3 = 3   → ½ day
 *   SAME_DAY  a day that is both late and early is one count
 *             (both on the same 3 days = 3 → ½ day; on 6 days = 6 → 1 day)
 *   SEPARATE  late and early each have their own limit, days are added
 *
 * Pure — no database, so the settings page previews with the same code
 * payroll uses.
 */

export const LOM_COUNT_METHODS = ['ADD', 'HIGHER', 'SAME_DAY', 'SEPARATE'] as const;
export type LomCountMethod = (typeof LOM_COUNT_METHODS)[number];

/** Minutes one LOM day is worth — the fixed 8-hour day payroll divides by. */
export const LOM_DAY_MINUTES = 8 * 60;

export interface LomCountRule {
  countMethod: LomCountMethod;
  /** Counts that cost one step (for SEPARATE: late counts). */
  countsPerStep: number;
  /** SEPARATE only: early counts that cost one step. null = same as late. */
  earlyCountsPerStep: number | null;
  /** Days deducted per step, e.g. 0.5. */
  daysPerStep: number;
  /** true: 3 → ½, 6 → 1, 9 → 1½. false: one step at most. */
  repeatSteps: boolean;
  /** Most days a month may cost. null = no limit. */
  maxDaysPerMonth: number | null;
}

/** Days of the month on which the employee was late / left early / did both. */
export interface LomDayCounts {
  late: number;
  early: number;
  sameDay: number;
}

function steps(counts: number, perStep: number, repeat: boolean): number {
  if (!(perStep > 0) || !(counts > 0)) return 0;
  const n = Math.floor(counts / perStep);
  return repeat ? n : Math.min(n, 1);
}

export function lomDaysFromCounts(c: LomDayCounts, rule: LomCountRule): { counts: number; days: number } {
  let counts: number;
  let n: number;
  if (rule.countMethod === 'SEPARATE') {
    counts = c.late + c.early;
    n = steps(c.late, rule.countsPerStep, rule.repeatSteps)
      + steps(c.early, rule.earlyCountsPerStep ?? rule.countsPerStep, rule.repeatSteps);
  } else {
    counts = rule.countMethod === 'HIGHER' ? Math.max(c.late, c.early)
      : rule.countMethod === 'SAME_DAY' ? c.late + c.early - c.sameDay
      : c.late + c.early;
    n = steps(counts, rule.countsPerStep, rule.repeatSteps);
  }
  const days = n * rule.daysPerStep;
  const max = rule.maxDaysPerMonth;
  return { counts, days: max != null && max > 0 ? Math.min(days, max) : days };
}

/** One day's chargeable late / early minutes → the month's counts. */
export function countLomDays(days: Array<{ late: number; early: number }>): LomDayCounts {
  const c: LomDayCounts = { late: 0, early: 0, sameDay: 0 };
  for (const d of days) {
    if (d.late > 0) c.late++;
    if (d.early > 0) c.early++;
    if (d.late > 0 && d.early > 0) c.sameDay++;
  }
  return c;
}
