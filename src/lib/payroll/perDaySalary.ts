/**
 * Per Day Salary (Payroll Overview) — what each day of attendance is worth.
 * A live estimate: month-end payroll stays the final figure.
 *
 *   one day's salary   monthly gross ÷ days in that date's salary cycle
 *                      (daily wage: the daily rate; hourly: rate × 8)
 *   paid share         the day's attendance, counted as payroll counts it
 *                      (refreshMonthlySummary): present, on duty and paid
 *                      leave 1, half day ½, absent / LOP / missing punch 0.
 *                      Weekly off and holiday are paid, except for daily-wage
 *                      staff and, until they are saved, for anyone who neither
 *                      worked nor was on leave in that cycle. A working day with no record yet is not counted.
 *                      Today, until the punch-out is in, is in progress: not counted and not unpaid.
 *   deductions         PF + ESI + PT + TDS + loan EMI of the salary month,
 *                      spread over its days
 *
 * Salary only: no overtime, late / early cuts or additions. Pure — no DB.
 */

export type WageType = 'monthly' | 'daily' | 'hourly';
export type DayKind = 'paid' | 'half' | 'off' | 'unpaid' | 'none' | 'progress';

export interface DayInput {
  /** DailyAttendance.status, or null when the day has no row. */
  status: string | null;
  /** The linked leave's isPaid for a half-day leave; null when no leave is linked. */
  leavePaid: boolean | null;
  weeklyOff: boolean;
  holiday: boolean;
  /** The person worked or was on leave on at least one day of this salary cycle. */
  hasAttendance: boolean;
  /** The day is today, so it may still be running. */
  today?: boolean;
}

export function paidShare(day: DayInput, wageType: WageType): { share: number; kind: DayKind } {
  const off = { share: wageType === 'daily' ? 0 : 1, kind: 'off' as const };
  if (day.today && (day.status === 'MissingPunch' || (day.status === null && !day.weeklyOff && !day.holiday))) return { share: 0, kind: 'progress' };
  switch (day.status) {
    case null:
      // An off day with nothing saved is paid only alongside real attendance:
      // a cycle HRMS holds no attendance for must not come out as paid offs.
      if (day.weeklyOff || day.holiday) return day.hasAttendance ? off : { share: 0, kind: 'off' };
      return { share: 0, kind: 'none' };
    case 'WeeklyOff':
    case 'Holiday':
      return off;
    case 'Absent':
    case 'MissingPunch':
    case 'LOP':
      return { share: 0, kind: 'unpaid' };
    case 'HalfDay':
      return day.leavePaid === true ? { share: 1, kind: 'paid' } : { share: 0.5, kind: 'half' };
    default:
      return { share: 1, kind: 'paid' };
  }
}

/** One full day's gross. `gross` is the monthly, daily or hourly amount, by wage type. */
export function dayRate(gross: number, wageType: WageType, cycleDays: number): number {
  if (wageType === 'daily') return gross;
  if (wageType === 'hourly') return gross * 8;
  return cycleDays > 0 ? gross / cycleDays : 0;
}

export interface SalaryComponentAmount {
  amount: number;
  type: string;
  includeInGross: boolean;
  grossTier: string | null;
}

/** Gross as payroll adds it up: earnings, without CTC-only and non-payroll components. */
export function grossOf(components: SalaryComponentAmount[]): number {
  return components.reduce(
    (sum, c) => (c.type === 'earning' && c.includeInGross && c.grossTier !== 'NON_PAYROLL' ? sum + c.amount : sum),
    0
  );
}

/** The revision in force on a date: the latest started and not ended before it. */
export function revisionOn<T extends { effectiveFrom: Date; effectiveTo: Date | null }>(revisions: T[], date: Date): T | null {
  let best: T | null = null;
  const dayEnd = date.getTime() + 86_400_000 - 1;
  for (const r of revisions) {
    if (r.effectiveFrom.getTime() > dayEnd) continue;
    if (r.effectiveTo && r.effectiveTo < date) continue;
    if (!best || r.effectiveFrom > best.effectiveFrom) best = r;
  }
  return best;
}

export const round2 = (n: number) => Math.round(n * 100) / 100;

export interface NamedRange {
  label: string;
  from: string;
  to: string;
}

/**
 * What the section is called for the dates picked: the first named range that
 * matches ("This week"), else the date for one day, else the number of days.
 * A range whose end is still to come counts up to today, so "This cycle" is
 * named whether it was picked to its last day or to today.
 */
export function salaryRangeTitle(from: string, to: string, named: NamedRange[], today: string): string {
  const cap = (iso: string) => (iso > today && from <= today ? today : iso);
  const match = named.find((n) => n.from === from && cap(n.to) === cap(to));
  if (match) return `Salary · ${match.label}`;
  const a = Date.parse(`${from}T00:00:00Z`);
  const days = Math.round((Date.parse(`${to}T00:00:00Z`) - a) / 86_400_000) + 1;
  if (days === 1) {
    return `Salary · ${new Date(a).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}`;
  }
  return `Salary · ${days} days`;
}
