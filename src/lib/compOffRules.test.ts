import { describe, expect, it } from 'vitest';
import { allocate, canEncash, canTakeLeave, requestDeadline, useByOf } from './compOffRules';

const D = (m: number, d: number) => new Date(Date.UTC(2026, m - 1, d));
const iso = (d: Date | null) => d?.toISOString().slice(0, 10) ?? null;

describe('comp-off use-by', () => {
  it('counts use-within days from the day worked; blank = no limit', () => {
    expect(iso(useByOf(D(11, 2), { useWithinDays: 30 }))).toBe('2026-12-02');
    expect(useByOf(D(11, 2), { useWithinDays: null })).toBeNull();
  });
  it('requests close N days before the use-by date', () => {
    expect(iso(requestDeadline(D(12, 2), { requestCloseDays: 3 }))).toBe('2026-11-29');
    expect(iso(requestDeadline(D(12, 2), { requestCloseDays: 0 }))).toBe('2026-12-02');
  });
  it('leave / cash / either', () => {
    expect([canTakeLeave({ unusedAction: 'LEAVE_ONLY' }), canEncash({ unusedAction: 'LEAVE_ONLY' })]).toEqual([true, false]);
    expect([canTakeLeave({ unusedAction: 'ENCASH_ONLY' }), canEncash({ unusedAction: 'ENCASH_ONLY' })]).toEqual([false, true]);
    expect([canTakeLeave({ unusedAction: 'EITHER' }), canEncash({ unusedAction: 'EITHER' })]).toEqual([true, true]);
  });
});

describe('which earned day a use came out of', () => {
  it('leave and lapse take the oldest day first', () => {
    const days = allocate([
      { id: 1, date: D(10, 5), type: 'CREDIT', days: 1 },
      { id: 2, date: D(10, 12), type: 'CREDIT', days: 1 },
      { id: 3, date: D(10, 20), type: 'DEBIT', days: -1 },
    ]);
    expect(days.map((d) => [d.creditTxnId, d.remaining, d.state])).toEqual([[1, 0, 'taken'], [2, 1, 'available']]);
  });

  it('a cash payout for a named day comes out of that day, not the oldest', () => {
    const days = allocate([
      { id: 1, date: D(10, 5), type: 'CREDIT', days: 1 },
      { id: 2, date: D(10, 12), type: 'CREDIT', days: 1 },
      { id: 3, date: D(11, 1), type: 'ENCASH', days: -1, creditTxnId: 2 },
      { id: 4, date: D(11, 6), type: 'EXPIRE', days: -1 },
    ]);
    expect(days.map((d) => [d.creditTxnId, d.remaining, d.state])).toEqual([[1, 0, 'lapsed'], [2, 0, 'encashed']]);
  });

  it('half days', () => {
    const days = allocate([
      { id: 1, date: D(10, 5), type: 'CREDIT', days: 1 },
      { id: 2, date: D(10, 9), type: 'DEBIT', days: -0.5 },
    ]);
    expect(days[0]).toMatchObject({ remaining: 0.5, state: 'available' });
  });
});
