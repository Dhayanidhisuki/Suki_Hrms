import { describe, it, expect, vi } from 'vitest';

// Earned leave by salary slab (Suki, confirmed 4 Dec 2026).
vi.mock('@/lib/prisma', () => ({ prisma: {} }));

import { buildSlabLedger, creditsOfYear, priceDays, sumDays, takeHomeOn, takeOldest, type CreditMonth, type SlabRules } from '@/lib/leave/elSlabs';

const SUKI: SlabRules = { unit: 20, ceiling: null, carryAllowed: true, carryMax: 30, pay: true, payMax: null };
const A = 660; // 19,800 ÷ 30
const B = 1026.67; // 30,800 ÷ 30

/** `n` months of the year from `from`, each with `worked` days at `rate`. */
const months = (year: number, from: number, n: number, worked: number, rate: number): CreditMonth[] =>
  Array.from({ length: n }, (_, i) => ({ year, month: from + i, worked, rate }));

describe('creditsOfYear', () => {
  it('1 EL per 20 days worked, credited in the month the running total passes 20', () => {
    // 26 days a month: 26 → 1, 52 → 2, 78 → 3, 104 → 5 …
    const s = creditsOfYear(months(2027, 1, 4, 26, A), 20, null);
    expect(s).toEqual([{ year: 2027, fromMonth: 1, rate: A, days: 5 }]);
  });

  it('a salary revision starts a new slab', () => {
    const s = creditsOfYear([...months(2027, 1, 8, 25, A), ...months(2027, 9, 4, 25, B)], 20, null);
    expect(s.map((x) => [x.rate, x.days])).toEqual([[A, 10], [B, 5]]);
  });

  it('the yearly ceiling stops the credit', () => {
    expect(sumDays(creditsOfYear(months(2027, 1, 12, 26, A), 20, 10))).toBe(10);
  });
});

describe('takeOldest / priceDays', () => {
  const slabs = [{ year: 2027, fromMonth: 1, rate: A, days: 20 }, { year: 2027, fromMonth: 9, rate: B, days: 15 }];

  it('uses the oldest slab first, splitting a slab when needed', () => {
    const { taken, rest } = takeOldest(slabs, 25);
    expect(taken.map((s) => [s.rate, s.days])).toEqual([[A, 20], [B, 5]]);
    expect(rest.map((s) => [s.rate, s.days])).toEqual([[B, 10]]);
  });

  it('prices from the slabs, and past them at the fallback rate', () => {
    expect(priceDays(slabs, 5, 999).amount).toBe(3300);
    expect(priceDays(slabs, 36, 1000)).toEqual({ amount: 20 * A + Math.round(15 * B * 100) / 100 + 1000, parts: [{ rate: A, days: 20 }, { rate: B, days: 15 }, { rate: 1000, days: 1 }] });
  });
});

describe('buildSlabLedger — the worked example', () => {
  // Year 1: slab A 20 @ 660 (Jan–Aug), slab B 15 @ 1,026.67 (Sep–Dec), nothing used.
  const y1: CreditMonth[] = [
    { year: 2027, month: 1, worked: 400, rate: A }, // 20 EL in January (an artificial lump keeps the example exact)
    { year: 2027, month: 9, worked: 300, rate: B }, // 15 EL in September
  ];

  it('year 1 end: 35 days, carry 30, pay 5 × ₹660 from the oldest slab', () => {
    const l = buildSlabLedger({ months: y1, usedByYear: new Map(), rules: SUKI, closedThroughYear: 2027 });
    const ye = l.yearEnds[0];
    expect(ye.paid).toEqual([{ year: 2027, fromMonth: 1, rate: A, days: 5 }]);
    expect(ye.carried.map((s) => [s.rate, s.days])).toEqual([[A, 15], [B, 15]]);
    expect(priceDays(ye.paid, 5, 0).amount).toBe(3300);
  });

  it('year 2 end: 20 more → 50, carry 30, pay A15 + B5', () => {
    const y2: CreditMonth[] = [{ year: 2028, month: 6, worked: 400, rate: 1200 }];
    const l = buildSlabLedger({ months: [...y1, ...y2], usedByYear: new Map(), rules: SUKI, closedThroughYear: 2028 });
    const ye2 = l.yearEnds[1];
    expect(ye2.paid.map((s) => [s.year, s.rate, s.days])).toEqual([[2027, A, 15], [2027, B, 5]]);
    expect(ye2.carried.map((s) => [s.year, s.rate, s.days])).toEqual([[2027, B, 10], [2028, 1200, 20]]);
  });

  it('leave taken comes off the oldest slab first', () => {
    const l = buildSlabLedger({ months: y1, usedByYear: new Map([[2027, 3]]), rules: SUKI, closedThroughYear: 2026 });
    expect(l.open.map((s) => [s.rate, s.days])).toEqual([[A, 17], [B, 15]]);
  });

  it('an open year has no year end yet; Full & Final prices all that is open, no 30 cap', () => {
    const l = buildSlabLedger({ months: y1, usedByYear: new Map(), rules: SUKI, closedThroughYear: 2026 });
    expect(l.yearEnds).toEqual([]);
    expect(priceDays(l.open, sumDays(l.open), 0).amount).toBe(Math.round((20 * A + 15 * B) * 100) / 100);
  });

  it('year-end pay off: what does not carry lapses (oldest first)', () => {
    const l = buildSlabLedger({ months: y1, usedByYear: new Map(), rules: { ...SUKI, pay: false }, closedThroughYear: 2027 });
    expect(l.yearEnds[0].paid).toEqual([]);
    expect(sumDays(l.yearEnds[0].lapsed)).toBe(5);
  });
});

describe('takeHomeOn', () => {
  const comp = (type: string, amount: number) => ({ amount, salaryComponent: { type } });
  const revisions = [
    { effectiveFrom: new Date('2027-01-01'), effectiveTo: new Date('2027-08-31'), netSalary: 19800, components: [comp('earning', 22000)] },
    { effectiveFrom: new Date('2027-09-01'), effectiveTo: null, netSalary: null, components: [comp('earning', 32000), comp('deduction', 600)] },
  ];
  it('net salary of the revision in force on the date — never gross', () => {
    expect(takeHomeOn(revisions, new Date('2027-08-31'))).toBe(19800);
  });
  it('no net filled in → earnings − deductions of that revision', () => {
    expect(takeHomeOn(revisions, new Date('2027-09-30'))).toBe(31400);
  });
  it('no salary at all → 0', () => {
    expect(takeHomeOn([], new Date('2027-09-30'))).toBe(0);
  });
});
