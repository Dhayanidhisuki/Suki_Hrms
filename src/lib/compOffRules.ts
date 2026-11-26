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
