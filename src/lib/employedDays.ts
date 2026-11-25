/**
 * Which days of a salary month an employee was employed, and what a day with no
 * attendance record means for pay (rules agreed 2026-11-25):
 *
 *   before joining / after exit      not paid, weekly offs and holidays included
 *   employed, past day, no record    LOP at Freeze (weekly off / holiday stay so)
 *   employed, day still to come      paid, when the month is frozen before its end
 *
 * A day outside employment with a punch or leave on it is left as it is.
 * Pure — blankDays.ts does the database side.
 */

export interface EmploymentDates {
  joinDate?: Date | null;
  exitDate?: Date | null;
}

export interface DayRow {
  date: Date;
  status: string;
  inTime: Date | null;
  outTime: Date | null;
}

export interface EmploymentSpan {
  /** First and last employed day, "YYYY-MM-DD"; null = no limit. */
  from: string | null;
  to: string | null;
}

const IST_MS = 330 * 60_000;

/** The calendar day in India. Dates are stored as UTC midnight or as IST midnight; both land on the right day. */
export function istDay(d: Date): string {
  return new Date(d.getTime() + IST_MS).toISOString().slice(0, 10);
}

/** The day before `at`, in India — the last day that is over. */
export function dayBefore(at: Date): string {
  return istDay(new Date(at.getTime() - 86_400_000));
}

const dayOf = (r: DayRow) => r.date.toISOString().slice(0, 10);
const punched = (r: DayRow) => !!(r.inTime || r.outTime);

/**
 * An exit date is ignored when the employee came back: rejoined after it, or
 * punched after it (Reactivate keeps the exit form on file).
 */
export function employmentSpan(e: EmploymentDates, rows: DayRow[]): EmploymentSpan {
  const from = e.joinDate ? istDay(e.joinDate) : null;
  let to = e.exitDate ? istDay(e.exitDate) : null;
  if (to && from && from > to) to = null;
  if (to) {
    const last = to;
    if (rows.some((r) => punched(r) && dayOf(r) > last)) to = null;
  }
  return { from, to };
}

export function isEmployedOn(iso: string, span: EmploymentSpan): boolean {
  return (!span.from || iso >= span.from) && (!span.to || iso <= span.to);
}

/**
 * Days outside employment that must come off the payable days: those with no
 * record, or only a weekly off / holiday. LOP and absent rows are already counted.
 */
export function unpaidOutsideDays(dates: string[], span: EmploymentSpan, rows: DayRow[]): number {
  const byDay = new Map(rows.map((r) => [dayOf(r), r]));
  return dates.filter((iso) => {
    if (isEmployedOn(iso, span)) return false;
    const r = byDay.get(iso);
    return !r || (!punched(r) && (r.status === 'WeeklyOff' || r.status === 'Holiday'));
  }).length;
}

/** Employed days up to and including `through` that have no record at all. */
export function blankDates(dates: string[], span: EmploymentSpan, rows: DayRow[], through: string): string[] {
  const have = new Set(rows.map(dayOf));
  return dates.filter((iso) => iso <= through && !have.has(iso) && isEmployedOn(iso, span));
}
