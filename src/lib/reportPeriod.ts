/**
 * Report period: Monthly / Weekly / Day.
 *
 * Shared by the `PeriodFilter` control (client) and the report GET routes
 * (server). Pure date maths only — no server imports — so both sides agree on
 * what a week is and which query params a period sends.
 *
 * Query params a page sends:
 *   Monthly → `year=2026&month=11` (unchanged — every existing caller keeps working)
 *   Weekly  → `period=week&from=2026-11-09&to=2026-11-15`
 *   Day     → `period=day&from=2026-11-16&to=2026-11-16`
 *
 * A week runs Monday → Sunday (the same week DateInput's calendar shows).
 * Dates are UTC-midnight calendar days, matching how DailyAttendance.date and
 * the month bounds in the report routes are stored and compared.
 */

import { cycleLabel, salaryCycle, type CycleRule } from './salaryCycle';

export type PeriodMode = 'month' | 'week' | 'day';

/** What the control holds. `date` is the anchor day for week/day ("YYYY-MM-DD"). */
export interface ReportPeriod {
  mode: PeriodMode;
  year: number;
  month: number; // 1-12
  date: string;
}

export const PERIOD_MODES: PeriodMode[] = ['month', 'week', 'day'];
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86400000;
/** Longest range a week/day request may ask for (guards against a year-long scan). */
export const MAX_RANGE_DAYS = 31;

const pad = (n: number) => String(n).padStart(2, '0');
export const isoOf = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
export const utcDay = (iso: string) => new Date(`${iso}T00:00:00Z`);
const addDaysIso = (iso: string, days: number) => isoOf(new Date(utcDay(iso).getTime() + days * DAY_MS));

/** Today as a local calendar day ("YYYY-MM-DD"). */
export function todayIso(): string {
  const t = new Date();
  return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`;
}

/** Monday of the week that holds `iso`. */
export function weekStartIso(iso: string): string {
  const dow = (utcDay(iso).getUTCDay() + 6) % 7; // Mon = 0
  return addDaysIso(iso, -dow);
}

export function defaultPeriod(mode: PeriodMode = 'month'): ReportPeriod {
  const t = todayIso();
  return { mode, year: Number(t.slice(0, 4)), month: Number(t.slice(5, 7)), date: t };
}

/** A Monthly period for pages that keep their own `year` / `month` state. */
export function monthPeriod(year: number, month: number): ReportPeriod {
  return { mode: 'month', year, month, date: `${year}-${pad(month)}-01` };
}

/** First and last calendar day the period covers ("YYYY-MM-DD", inclusive). */
export function periodRange(p: ReportPeriod): { from: string; to: string } {
  if (p.mode === 'week') {
    const from = weekStartIso(p.date);
    return { from, to: addDaysIso(from, 6) };
  }
  if (p.mode === 'day') return { from: p.date, to: p.date };
  const last = new Date(Date.UTC(p.year, p.month, 0)).getUTCDate();
  return { from: `${p.year}-${pad(p.month)}-01`, to: `${p.year}-${pad(p.month)}-${pad(last)}` };
}

/** The query string (no leading `?`) a page appends to a report API URL. */
export function periodQuery(p: ReportPeriod): string {
  if (p.mode === 'month') return `year=${p.year}&month=${p.month}`;
  const { from, to } = periodRange(p);
  return `period=${p.mode}&from=${from}&to=${to}`;
}

/** "November 2026" / "9 – 15 Nov 2026" / "Mon 16 Nov 2026". */
export function periodLabel(p: ReportPeriod): string {
  if (p.mode === 'month') return `${MONTHS_LONG[p.month - 1]} ${p.year}`;
  const { from, to } = periodRange(p);
  const a = utcDay(from);
  const b = utcDay(to);
  if (p.mode === 'day') return `${WEEKDAYS_SHORT[a.getUTCDay()]} ${a.getUTCDate()} ${MONTHS_SHORT[a.getUTCMonth()]} ${a.getUTCFullYear()}`;
  const sameMonth = a.getUTCMonth() === b.getUTCMonth() && a.getUTCFullYear() === b.getUTCFullYear();
  const sameYear = a.getUTCFullYear() === b.getUTCFullYear();
  const left = sameMonth ? `${a.getUTCDate()}` : `${a.getUTCDate()} ${MONTHS_SHORT[a.getUTCMonth()]}${sameYear ? '' : ` ${a.getUTCFullYear()}`}`;
  return `${left} – ${b.getUTCDate()} ${MONTHS_SHORT[b.getUTCMonth()]} ${b.getUTCFullYear()}`;
}

/** Short file-name part: "2026-11", "2026-11-09_to_2026-11-15", "2026-11-16". */
export function periodFileTag(p: ReportPeriod): string {
  if (p.mode === 'month') return `${p.year}-${pad(p.month)}`;
  const { from, to } = periodRange(p);
  return from === to ? from : `${from}_to_${to}`;
}

/** One period earlier (-1) or later (+1), keeping the mode. */
export function shiftPeriod(p: ReportPeriod, step: -1 | 1): ReportPeriod {
  if (p.mode === 'month') {
    const d = new Date(Date.UTC(p.year, p.month - 1 + step, 1));
    return monthPeriod(d.getUTCFullYear(), d.getUTCMonth() + 1);
  }
  const date = addDaysIso(p.mode === 'week' ? weekStartIso(p.date) : p.date, step * (p.mode === 'week' ? 7 : 1));
  return { ...p, date, year: Number(date.slice(0, 4)), month: Number(date.slice(5, 7)) };
}

/** Switches mode, keeping the user near the same dates. */
export function changeMode(p: ReportPeriod, mode: PeriodMode): ReportPeriod {
  if (mode === p.mode) return p;
  if (mode === 'month') {
    const anchor = p.mode === 'week' ? weekStartIso(p.date) : p.date;
    return monthPeriod(Number(anchor.slice(0, 4)), Number(anchor.slice(5, 7)));
  }
  // From Monthly: today when it falls in that month, else the month's 1st.
  let date = p.date;
  if (p.mode === 'month') {
    const t = todayIso();
    date = Number(t.slice(0, 4)) === p.year && Number(t.slice(5, 7)) === p.month ? t : `${p.year}-${pad(p.month)}-01`;
  }
  if (mode === 'week') {
    const ws = weekStartIso(date);
    // From Monthly, keep the week inside that month: a 1st that isn't a Monday moves to the month's first Monday.
    date = p.mode === 'month' && ws < `${p.year}-${pad(p.month)}-01` ? addDaysIso(ws, 7) : ws;
  }
  return { mode, year: Number(date.slice(0, 4)), month: Number(date.slice(5, 7)), date };
}

/** True when a remembered value has the expected shape (guards old sessionStorage entries). */
export function isReportPeriod(v: unknown): v is ReportPeriod {
  const p = v as ReportPeriod;
  return !!p && PERIOD_MODES.includes(p.mode) && Number.isInteger(p.year) && Number.isInteger(p.month) && typeof p.date === 'string' && ISO_RE.test(p.date);
}

// ── Server side ────────────────────────────────────────────────────────────

/** What a report route works with after reading the period params. */
export interface ParsedReportPeriod {
  /** 'month' when only year/month were sent. */
  mode: PeriodMode;
  /** True for week/day — the route should filter rows by `start..end` and treat monthly-only figures accordingly. */
  isRange: boolean;
  /** The month the range starts in (used to find that month's payroll run / monthly summary). */
  year: number;
  month: number;
  /** UTC midnight of the first day. */
  start: Date;
  /** UTC midnight of the last day (inclusive). */
  end: Date;
  /** UTC midnight of the day after the last day — for `lt` comparisons. */
  endExclusive: Date;
  from: string;
  to: string;
  /** Number of calendar days covered. */
  days: number;
  label: string;
}

/**
 * Reads `period` / `from` / `to`, falling back to `year` / `month`. A month
 * covers the company's salary cycle when its cut-off day is passed
 * (salaryCycle.ts), else the calendar month.
 * Returns `{ error }` for bad input, or `null` when neither form was sent
 * (the route keeps its existing "year and month are required" reply).
 */
export function parseReportPeriod(sp: URLSearchParams, cycleRule: CycleRule | null = null): ParsedReportPeriod | { error: string } | null {
  const from = sp.get('from');
  const to = sp.get('to');
  if (from || to) {
    if (!from || !to || !ISO_RE.test(from) || !ISO_RE.test(to)) return { error: 'from and to must be YYYY-MM-DD dates' };
    const start = utcDay(from);
    const end = utcDay(to);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || isoOf(start) !== from || isoOf(end) !== to) {
      return { error: 'from and to must be real dates' };
    }
    if (end < start) return { error: 'to must be on or after from' };
    const days = Math.round((end.getTime() - start.getTime()) / DAY_MS) + 1;
    if (days > MAX_RANGE_DAYS) return { error: `A date range can cover at most ${MAX_RANGE_DAYS} days — use Monthly for longer periods` };
    // A one-day range is a Day; anything longer is reported as a week-style range.
    const mode: PeriodMode = days === 1 ? 'day' : 'week';
    const p: ReportPeriod = { mode, year: start.getUTCFullYear(), month: start.getUTCMonth() + 1, date: from };
    return {
      mode,
      isRange: true,
      year: p.year,
      month: p.month,
      start,
      end,
      endExclusive: new Date(end.getTime() + DAY_MS),
      from,
      to,
      days,
      label: days === 1 || (days === 7 && weekStartIso(from) === from) ? periodLabel(p) : `${from} – ${to}`,
    };
  }
  const year = parseInt(sp.get('year') ?? '', 10);
  const month = parseInt(sp.get('month') ?? '', 10);
  if (!Number.isInteger(year) || !Number.isInteger(month) || year < 1900 || month < 1 || month > 12) return null;
  const p = monthPeriod(year, month);
  const cycle = salaryCycle(year, month, cycleRule);
  const r = { from: isoOf(cycle.start), to: isoOf(cycle.end) };
  const { start, end } = cycle;
  const calendar = periodRange(p);
  return {
    mode: 'month',
    isRange: false,
    year,
    month,
    start,
    end,
    endExclusive: new Date(end.getTime() + DAY_MS),
    from: r.from,
    to: r.to,
    days: cycle.days,
    label: r.from === calendar.from && r.to === calendar.to ? periodLabel(p) : `${periodLabel(p)} (${cycleLabel(cycle)})`,
  };
}

export function isPeriodError(v: ParsedReportPeriod | { error: string } | null): v is { error: string } {
  return !!v && 'error' in v;
}
