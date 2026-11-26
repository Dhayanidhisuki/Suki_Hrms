import { describe, expect, it } from 'vitest';
import { componentMonthAmount } from './componentAmount';

// E099, October 2026: 21 of 31 days payable.
const oct = { wageType: 'monthly' as const, payableDays: 21, lopFactor: 21 / 31 };

describe('component amount for the month', () => {
  it('cut for LOP (default): Basic 17,000 → 11,516', () => {
    expect(Math.round(componentMonthAmount(17000, { ...oct, cutForLop: true }))).toBe(11516);
  });
  it('Medical Insurance with "Cut for LOP days" off stays 600 every month', () => {
    expect(componentMonthAmount(600, { ...oct, cutForLop: false })).toBe(600);
    expect(Math.round(componentMonthAmount(600, { ...oct, cutForLop: true }))).toBe(406);
  });
  it('daily and hourly wages always follow payable days', () => {
    expect(componentMonthAmount(500, { wageType: 'daily', payableDays: 21, lopFactor: 0.5, cutForLop: false })).toBe(10500);
    expect(componentMonthAmount(60, { wageType: 'hourly', payableDays: 2, lopFactor: 0.5, cutForLop: false })).toBe(960);
  });
});
