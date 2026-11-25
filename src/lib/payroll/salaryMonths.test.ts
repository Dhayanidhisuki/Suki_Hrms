import { describe, expect, it } from 'vitest';
import { makeCycleRule } from '../salaryCycle';
import { countReasons, salaryMonthsBetween, stageTotals } from './salaryMonths';

const keys = (from: string, to: string, rule = null as ReturnType<typeof makeCycleRule>) =>
  salaryMonthsBetween(from, to, rule).map((m) => `${m.year}-${m.month}`);

describe('salaryMonthsBetween', () => {
  const rule = makeCycleRule(25, '2026-10-26');

  it('is the calendar month without a cycle', () => {
    expect(keys('2026-11-25', '2026-11-25')).toEqual(['2026-11']);
    expect(keys('2026-10-31', '2026-11-01')).toEqual(['2026-10', '2026-11']);
  });

  it('follows a 26-25 cycle', () => {
    expect(keys('2026-11-25', '2026-11-25', rule)).toEqual(['2026-11']);
    expect(keys('2026-11-26', '2026-11-26', rule)).toEqual(['2026-12']);
    expect(keys('2026-12-26', '2026-12-26', rule)).toEqual(['2027-1']);
    expect(salaryMonthsBetween('2026-11-10', '2026-11-10', rule)[0]).toMatchObject({ from: '2026-10-26', to: '2026-11-25' });
  });
});

describe('stageTotals', () => {
  const line = (status: string, payStatus: string | null, net: number) => ({ status, payStatus, grossEarnings: net + 10, otherEarningsTotal: 5, netSalary: net });

  it('adds up each payment status, in order', () => {
    expect(stageTotals([line('PROCESSED', 'CREDITED', 100), line('OK', null, 50), line('OK', null, 25), line('HOLD', null, 0)])).toEqual([
      { stage: 'PENDING', employees: 2, earnings: 105, net: 75 },
      { stage: 'HOLD', employees: 1, earnings: 15, net: 0 },
      { stage: 'CREDITED', employees: 1, earnings: 115, net: 100 },
    ]);
  });

  it('keeps payment holds apart and never reads an unknown status as credited', () => {
    expect(stageTotals([line('PROCESSED', 'HOLD', 10), line('SOMETHING', null, 99)]).map((t) => t.stage)).toEqual(['PAY_HOLD']);
  });
});

describe('countReasons', () => {
  it('groups and orders', () => {
    expect(countReasons(['A', 'B', 'A', null, ' '])).toEqual([
      { reason: 'A', employees: 2 },
      { reason: 'No reason given', employees: 2 },
      { reason: 'B', employees: 1 },
    ]);
  });
});
