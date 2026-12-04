/**
 * Pure comp-off rules (no database): each earned day's use-by date, and which
 * earned day each use / lapse / cash payout came out of. DB side in
 * compOffCredits.ts.
 */

export type UnusedAction = 'LEAVE_ONLY' | 'ENCASH_ONLY' | 'EITHER';
export type RateBasis = 'GROSS' | 'BASIC' | 'FLAT';

export interface CompOffRule {
  /** Days from the day worked; null = no use-by date (nothing lapses). */
  useWithinDays: number | null;
  /** Requests stop this many days before the use-by date. */
  requestCloseDays: number;
  unusedAction: UnusedAction;
  rateBasis: RateBasis;
  flatRate: number | null;
}

const DAY = 86_400_000;
const utc = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

export function useByOf(earned: Date, rule: Pick<CompOffRule, 'useWithinDays'>): Date | null {
  return rule.useWithinDays && rule.useWithinDays > 0 ? new Date(utc(earned).getTime() + rule.useWithinDays * DAY) : null;
}

/** Comp-Off master settings that bound the date off around the day worked. */
export interface OffDayWindowPolicy {
  /**
   * Date off up to this many days BEFORE the day worked; null = no limit, 0 = not before,
   * OFF_BEFORE_SAME_MONTH (-1) = from the 1st of the month the day was worked.
   */
  offBeforeDays: number | null;
  /** Date off up to this many days AFTER the day worked; null/0 = fall back to expiryMonths. */
  useWithinDays: number | null;
  /** Months after the day worked; 0 = no upper bound. */
  expiryMonths: number;
}

/** offBeforeDays value meaning "from the 1st of the month worked": Sunday 22 Nov can cover an LOP day from 1 Nov. */
export const OFF_BEFORE_SAME_MONTH = -1;

const ymdShift = (ymd: string, days: number, months = 0) => {
  const d = new Date(`${ymd}T00:00:00Z`);
  if (months) d.setUTCMonth(d.getUTCMonth() + months);
  if (days) d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

/** Earliest / latest date off ('YYYY-MM-DD', inclusive) for a day worked; null = open on that side. */
export function offDayWindow(workedYmd: string, p: OffDayWindowPolicy): { min: string | null; max: string | null } {
  const min =
    p.offBeforeDays == null
      ? null
      : p.offBeforeDays === OFF_BEFORE_SAME_MONTH
        ? `${workedYmd.slice(0, 8)}01`
        : ymdShift(workedYmd, -Math.max(0, p.offBeforeDays));
  const max =
    p.useWithinDays && p.useWithinDays > 0
      ? ymdShift(workedYmd, p.useWithinDays)
      : p.expiryMonths > 0
        ? ymdShift(workedYmd, 0, p.expiryMonths)
        : null;
  return { min, max };
}

/** Why `leaveYmd` is outside the date-off window for `workedYmd`, or null when it is inside. */
export function offDayWindowError(workedYmd: string, leaveYmd: string, p: OffDayWindowPolicy): string | null {
  const { min, max } = offDayWindow(workedYmd, p);
  const show = (ymd: string) =>
    new Date(`${ymd}T00:00:00Z`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
  if (min && leaveYmd < min) {
    if (p.offBeforeDays === OFF_BEFORE_SAME_MONTH) {
      return `The Comp-Off date off cannot be before the 1st of the month worked — ${show(min)} or later.`;
    }
    return p.offBeforeDays === 0
      ? `The Comp-Off date off cannot be before the day worked (${show(workedYmd)}).`
      : `The Comp-Off date off can be at most ${p.offBeforeDays} day${p.offBeforeDays === 1 ? '' : 's'} before the day worked — ${show(min)} or later.`;
  }
  if (max && leaveYmd > max) return `The Comp-Off date off must be on or before ${show(max)} for a day worked on ${show(workedYmd)}.`;
  return null;
}

/** Last day a leave or cash request may still be raised for the day. */
export function requestDeadline(useBy: Date | null, rule: Pick<CompOffRule, 'requestCloseDays'>): Date | null {
  return useBy ? new Date(useBy.getTime() - Math.max(0, rule.requestCloseDays) * DAY) : null;
}

export const canTakeLeave = (rule: Pick<CompOffRule, 'unusedAction'>) => rule.unusedAction !== 'ENCASH_ONLY';
export const canEncash = (rule: Pick<CompOffRule, 'unusedAction'>) => rule.unusedAction !== 'LEAVE_ONLY';

export interface Txn {
  id: number;
  date: Date;
  type: string; // CREDIT | DEBIT | EXPIRE | ENCASH
  days: number; // + credit, − otherwise
  /** For a cash payout from a request: the earned day it was for. */
  creditTxnId?: number | null;
}

export type CreditState = 'available' | 'taken' | 'lapsed' | 'encashed';

export interface CreditDay {
  creditTxnId: number;
  earnedOn: Date;
  days: number;
  remaining: number;
  /** What used it up (when remaining is 0): the last thing that took from it. */
  state: CreditState;
}

/**
 * Splits uses, lapses and cash payouts over the earned days: a payout for a
 * named day comes out of that day, everything else out of the oldest day with
 * something left (first in, first out).
 */
export function allocate(txns: Txn[]): CreditDay[] {
  const sorted = [...txns].sort((a, b) => a.date.getTime() - b.date.getTime() || a.id - b.id);
  const credits: CreditDay[] = [];
  const stateOf: Record<string, CreditState> = { DEBIT: 'taken', EXPIRE: 'lapsed', ENCASH: 'encashed' };
  for (const t of sorted) {
    if (t.type === 'CREDIT') {
      credits.push({ creditTxnId: t.id, earnedOn: t.date, days: t.days, remaining: t.days, state: 'available' });
      continue;
    }
    let need = Math.abs(t.days);
    const take = (c: CreditDay) => {
      const n = Math.min(need, c.remaining);
      if (n <= 0) return;
      c.remaining = Math.round((c.remaining - n) * 100) / 100;
      need = Math.round((need - n) * 100) / 100;
      if (c.remaining === 0) c.state = stateOf[t.type] ?? 'taken';
    };
    const named = t.creditTxnId ? credits.find((c) => c.creditTxnId === t.creditTxnId) : undefined;
    if (named) take(named);
    for (const c of credits) {
      if (need <= 0) break;
      take(c);
    }
  }
  return credits;
}
