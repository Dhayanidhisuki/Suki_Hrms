/**
 * The salary cycle — which dates a salary month covers (2026-11-24).
 *
 * Read from Masters > Payroll Settings > Workflow, per company; nothing is
 * hard-coded. Two values work together, and one without the other does
 * nothing (calendar months):
 *   "Salary cycle ends on day"  25 = 26th of the previous month to the 25th,
 *                               so "November" is 26 Oct – 25 Nov; 29-31 stop
 *                               at the month's last day when it is shorter
 *   "Cycle starts from"         the first date that follows it; every earlier
 *                               date stays in its calendar month
 *
 * The start date is either the first day of a cycle (26 Oct: the calendar
 * month before it is cut short, 1–25 Oct) or the 1st of a month (1 Nov: the
 * first cycle is cut short, 1–25 Nov). A month cut short is paid as its days
 * out of the calendar month's (`divisor`): 25 of 30.
 *
 * Every date belongs to exactly one cycle, named by the month it ends in.
 * This file is pure (safe in client components); salaryCycleDb.ts reads the
 * company's rule.
 */

export interface CycleRule {
  /** Last day of the cycle, 1-31. */
  cutoffDay: number;
  /** First date that follows the cut-off, "YYYY-MM-DD". */
  from: string;
}

export interface SalaryCycle {
  year: number;
  month: number; // 1-12, the month the cycle ends in
  /** First day, UTC midnight. */
  start: Date;
  /** Last day, UTC midnight. */
  end: Date;
  /** Day after the last, UTC midnight — for `lt` filters. */
  endExclusive: Date;
  /** Number of days in the cycle. */
  days: number;
  /** Days a full month's salary stands for: `days`, unless the change-over cuts the month short. */
  divisor: number;
}

type Rule = CycleRule | null | undefined;

const DAY_MS = 86_400_000;

function lastDayOf(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** The day of (year, month) a cut-off cycle ends on. */
function endDayOf(year: number, month: number, cutoff: number): number {
  return Math.min(cutoff, lastDayOf(year, month));
}

/** First day of the cut-off cycle named (year, month), before any start date. */
function cutoffStart(year: number, month: number, cutoff: number): Date {
  const prev = new Date(Date.UTC(year, month - 2, 1));
  const y = prev.getUTCFullYear();
  const m = prev.getUTCMonth() + 1;
  return new Date(Date.UTC(y, m - 1, endDayOf(y, m, cutoff) + 1));
}

function cutoffMonthOf(date: Date, cutoff: number): { year: number; month: number } {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + 1;
  if (date.getUTCDate() <= endDayOf(year, month, cutoff)) return { year, month };
  return month === 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 };
}

/** A cycle may start on the 1st of a month or on the day after a cut-off. */
export function startDateAllowed(cutoffDay: number, from: string): boolean {
  const date = new Date(`${from}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== from) return false;
  if (date.getUTCDate() === 1) return true;
  const { year, month } = cutoffMonthOf(date, cutoffDay);
  return cutoffStart(year, month, cutoffDay).getTime() === date.getTime();
}

/** The rule from its two stored values; null = calendar months. */
export function makeCycleRule(cutoffDay: number | null | undefined, from: string | null | undefined): CycleRule | null {
  if (cutoffDay == null || !from || !Number.isInteger(cutoffDay) || cutoffDay < 1 || cutoffDay > 31) return null;
  return startDateAllowed(cutoffDay, from) ? { cutoffDay, from } : null;
}

/**
 * The rule for a first cycle picked as two dates, or what is wrong with them.
 * Both blank, or a whole calendar month, is the calendar month (null).
 */
export function ruleFromDates(from: string, to: string): { rule: CycleRule | null } | { error: string } {
  if (!from && !to) return { rule: null };
  if (!from || !to) return { error: 'Choose both dates' };
  const start = new Date(`${from}T00:00:00.000Z`);
  const end = new Date(`${to}T00:00:00.000Z`);
  if (end < start) return { error: 'The to date must be after the from date' };
  const sameMonth = from.slice(0, 7) === to.slice(0, 7);
  const first = start.getUTCDate() === 1;
  if (first && sameMonth && end.getUTCDate() === lastDayOf(end.getUTCFullYear(), end.getUTCMonth() + 1)) return { rule: null };
  if (first && !sameMonth) return { error: 'A cycle that starts on the 1st must end in the same month' };
  const rule = makeCycleRule(first ? end.getUTCDate() : start.getUTCDate() - 1, from);
  const cycle = rule && cycleOf(start, rule);
  if (!cycle || cycle.start.getTime() !== start.getTime()) return { error: 'Choose one month, like 26 Oct to 25 Nov' };
  if (cycle.end.getTime() !== end.getTime()) return { error: `A cycle is one month: from ${shortDate(start)} it ends on ${shortDate(cycle.end)}` };
  return { rule };
}

/** The to date that goes with a from date: one month. "" when the from date is blank. */
export function oneMonthEnd(from: string): string {
  if (!from) return '';
  const start = new Date(`${from}T00:00:00.000Z`);
  if (Number.isNaN(start.getTime())) return '';
  const y = start.getUTCFullYear();
  const m = start.getUTCMonth() + 1;
  if (start.getUTCDate() === 1) return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const next = new Date(Date.UTC(y, m, 1));
  const ny = next.getUTCFullYear();
  const nm = next.getUTCMonth() + 1;
  return new Date(Date.UTC(ny, nm - 1, endDayOf(ny, nm, start.getUTCDate() - 1))).toISOString().slice(0, 10);
}

function shortDate(d: Date): string {
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

export function salaryCycle(year: number, month: number, rule: Rule): SalaryCycle {
  let start = new Date(Date.UTC(year, month - 1, 1));
  let end = new Date(Date.UTC(year, month, 0));
  let cutShort = false;
  if (rule) {
    const from = new Date(`${rule.from}T00:00:00.000Z`);
    const first = cutoffMonthOf(from, rule.cutoffDay);
    if (year * 12 + month >= first.year * 12 + first.month) {
      const full = cutoffStart(year, month, rule.cutoffDay);
      cutShort = full < from;
      start = cutShort ? from : full;
      end = new Date(Date.UTC(year, month - 1, endDayOf(year, month, rule.cutoffDay)));
    } else if (end >= from) {
      cutShort = true;
      end = new Date(from.getTime() - DAY_MS);
    }
  }
  const endExclusive = new Date(end.getTime() + DAY_MS);
  const days = Math.round((endExclusive.getTime() - start.getTime()) / DAY_MS);
  return { year, month, start, end, endExclusive, days, divisor: cutShort ? lastDayOf(year, month) : days };
}

/** The salary month a date falls in (the date's UTC calendar day). */
export function cycleMonthOf(date: Date, rule: Rule): { year: number; month: number } {
  if (rule && date.toISOString().slice(0, 10) >= rule.from) return cutoffMonthOf(date, rule.cutoffDay);
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1 };
}

export function cycleOf(date: Date, rule: Rule): SalaryCycle {
  const { year, month } = cycleMonthOf(date, rule);
  return salaryCycle(year, month, rule);
}

/** Every cycle touched by [from, to], in order. */
export function cyclesBetween(from: Date, to: Date, rule: Rule): SalaryCycle[] {
  const out: SalaryCycle[] = [];
  for (let c = cycleOf(from, rule); c.start <= to; c = cycleOf(c.endExclusive, rule)) out.push(c);
  return out;
}

/** True when a month keeps the same dates, and pays the same, under both rules. */
export function sameCycle(year: number, month: number, a: Rule, b: Rule): boolean {
  const x = salaryCycle(year, month, a);
  const y = salaryCycle(year, month, b);
  return x.start.getTime() === y.start.getTime() && x.end.getTime() === y.end.getTime() && x.divisor === y.divisor;
}

/** The cycle's dates as "YYYY-MM-DD". */
export function cycleDates(cycle: Pick<SalaryCycle, 'start' | 'days'>): string[] {
  return Array.from({ length: cycle.days }, (_, i) => new Date(cycle.start.getTime() + i * DAY_MS).toISOString().slice(0, 10));
}

/** "26 Oct – 25 Nov 2026" (the year on both ends when they differ). */
export function cycleLabel(cycle: Pick<SalaryCycle, 'start' | 'end'>): string {
  const fmt = (d: Date, withYear: boolean) =>
    d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}), timeZone: 'UTC' });
  return `${fmt(cycle.start, cycle.start.getUTCFullYear() !== cycle.end.getUTCFullYear())} – ${fmt(cycle.end, true)}`;
}
