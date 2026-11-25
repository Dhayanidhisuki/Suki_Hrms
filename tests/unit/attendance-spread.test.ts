/** One monthly OT / Permission / LOM total → minutes per day (Muster upload, 2026-11-25). */
import { describe, expect, it } from 'vitest';
import { parseHoursTotal, parseMinutesTotal, spreadMonthTotal, type SpreadDay } from '@/lib/attendanceSpread';

const days = (n: number, over: Record<number, Partial<SpreadDay>> = {}): SpreadDay[] =>
  Array.from({ length: n }, (_, i) => ({ worked: true, minutes: 0, ...over[i] }));
const run = (d: SpreadDay[], total: number, step?: number) => {
  const r = spreadMonthTotal(d, total, step);
  if (!r.ok) throw new Error(r.error);
  return r.minutes;
};
const sum = (a: number[]) => a.reduce((t, v) => t + v, 0);

describe('spreadMonthTotal', () => {
  it('11 hours on 25 worked days = 1 hour on the first 11', () => {
    const m = run(days(25), 660);
    expect(m.slice(0, 12)).toEqual([...Array(11).fill(60), 0]);
    expect(sum(m)).toBe(660);
  });

  it('only worked days get it, and the total is always exact', () => {
    const m = run(days(6, { 0: { worked: false }, 3: { worked: false } }), 150);
    expect(m).toEqual([0, 60, 60, 0, 30, 0]);
  });

  it('too few days: the days take more, in half hours (32 h on 22 days)', () => {
    const m = run(days(22), 32 * 60);
    expect(sum(m)).toBe(1920);
    expect(Math.max(...m)).toBe(90);
    expect(m.every((v) => v % 30 === 0)).toBe(true);
  });

  it('keeps what the days already have and places only the difference', () => {
    expect(run(days(4, { 2: { minutes: 45 } }), 105)).toEqual([60, 0, 45, 0]);
  });

  it('less than now comes off from the last day; 0 removes all', () => {
    expect(run(days(4, { 0: { minutes: 60 }, 2: { minutes: 60 }, 3: { minutes: 30 } }), 100)).toEqual([60, 0, 40, 0]);
    expect(run(days(3, { 1: { minutes: 60 } }), 0)).toEqual([0, 0, 0]);
  });

  it('a day that is no longer worked loses its minutes; the total goes to the others', () => {
    expect(run(days(3, { 0: { worked: false, minutes: 60 } }), 60)).toEqual([0, 60, 0]);
  });

  it('days that want some take it first (permission on the late days)', () => {
    expect(run(days(4, { 2: { want: 20 } }), 50)).toEqual([30, 0, 20, 0]);
  });

  it('says so when it cannot fit', () => {
    expect(spreadMonthTotal(days(2, { 0: { worked: false }, 1: { worked: false } }), 60)).toMatchObject({ ok: false });
    expect(spreadMonthTotal(days(2), 20 * 60)).toMatchObject({ ok: false });
  });
});

describe('reading the total', () => {
  it('OT is in hours', () => {
    expect(parseHoursTotal('5.5')).toBe(330);
    expect(parseHoursTotal('11')).toBe(660);
    expect(parseHoursTotal('5:30')).toBe(330);
    expect(parseHoursTotal('0')).toBe(0);
    expect(parseHoursTotal('')).toBeNull();
    for (const bad of ['abc', '-2', '660']) expect(parseHoursTotal(bad)).toBeNaN();
  });
  it('Permission and LOM are in minutes', () => {
    expect(parseMinutesTotal('90')).toBe(90);
    expect(parseMinutesTotal('1:30')).toBe(90);
    expect(parseMinutesTotal('1.5')).toBeNaN();
  });
});
