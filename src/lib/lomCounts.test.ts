import { describe, expect, it } from 'vitest';
import { countLomDays, lomDaysFromCounts, type LomCountRule } from './lomCounts';
import { computeLomMinutes, lomDayParts } from './attendanceCalc';

const rule = (over: Partial<LomCountRule> = {}): LomCountRule => ({
  countMethod: 'ADD', countsPerStep: 3, earlyCountsPerStep: null, daysPerStep: 0.5, repeatSteps: true, maxDaysPerMonth: null, ...over,
});
const days = (late: number, early: number, over: Partial<LomCountRule> = {}, sameDay = 0) =>
  lomDaysFromCounts({ late, early, sameDay }, rule(over)).days;

describe('lomDaysFromCounts', () => {
  it('3 late + 3 early added = 6 counts = one day', () => {
    expect(lomDaysFromCounts({ late: 3, early: 3, sameDay: 0 }, rule())).toEqual({ counts: 6, days: 1 });
  });
  it('3 late + 3 early, higher only = 3 counts = half day', () => {
    expect(lomDaysFromCounts({ late: 3, early: 3, sameDay: 0 }, rule({ countMethod: 'HIGHER' }))).toEqual({ counts: 3, days: 0.5 });
  });
  it('same-day late and early count once', () => {
    expect(days(3, 3, { countMethod: 'SAME_DAY' }, 3)).toBe(0.5);
    expect(days(3, 3, { countMethod: 'SAME_DAY' }, 0)).toBe(1);
  });
  it('separate limits: 4 lates and 3 earlies, each half a day', () => {
    const sep = { countMethod: 'SEPARATE' as const, countsPerStep: 4, earlyCountsPerStep: 3 };
    expect(days(3, 2, sep)).toBe(0);
    expect(days(4, 2, sep)).toBe(0.5);
    expect(days(4, 3, sep)).toBe(1);
    expect(days(3, 3, { countMethod: 'SEPARATE' })).toBe(1);
  });
  it('below the limit costs nothing; steps repeat or stop; month cap', () => {
    expect(days(2, 0)).toBe(0);
    expect(days(1, 1)).toBe(0);
    expect(days(5, 0)).toBe(0.5);
    expect(days(9, 0)).toBe(1.5);
    expect(days(9, 0, { repeatSteps: false })).toBe(0.5);
    expect(days(9, 0, { maxDaysPerMonth: 1 })).toBe(1);
    expect(days(3, 0, { countsPerStep: 4 })).toBe(0); // "more than 3"
  });
  it('counts days, not minutes', () => {
    expect(countLomDays([{ late: 40, early: 0 }, { late: 1, early: 5 }, { late: 0, early: 0 }])).toEqual({ late: 2, early: 1, sameDay: 1 });
  });
});

describe('lomDayParts', () => {
  const shift = { startTime: '09:30', endTime: '18:00', graceMinutes: 5 };
  it('takes grace off late only, and permission off late first', () => {
    expect(lomDayParts(5, 0, shift, null)).toEqual({ late: 0, early: 0 });
    expect(lomDayParts(25, 10, shift, null)).toEqual({ late: 20, early: 10 });
    expect(lomDayParts(25, 10, shift, null, 25)).toEqual({ late: 0, early: 5 });
    expect(lomDayParts(25, 10, shift, null, 60)).toEqual({ late: 0, early: 0 });
  });
  it('adds up to the LOM minutes when there is no cap', () => {
    for (const [l, e, p, w] of [[0, 0, 0, 510], [30, 0, 0, 490], [30, 0, 0, 520], [30, 20, 10, 460], [100, 0, 15, 500], [10, 40, 60, 460]]) {
      const parts = lomDayParts(l, e, shift, null, p, w);
      expect(parts.late + parts.early).toBe(computeLomMinutes(l, e, shift, null, p, w));
    }
    expect(computeLomMinutes(65, 60, shift, { graceMinutesExempt: 0, dailyLomCap: 30 })).toBe(30);
  });
});
