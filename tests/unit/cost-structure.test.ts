import { describe, expect, it } from 'vitest';
import { costCentreOn, costMatrix, monthProjectShares } from '@/lib/masters/costStructure';

const d = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const row = (from: string, to: string | null, costCentreId: number | null) => ({ effectiveFrom: d(from), effectiveTo: to ? d(to) : null, costCentreId });

describe('costCentreOn', () => {
  const moved = [row('2026-01-01', '2026-10-31', 1), row('2026-11-01', null, 2)];

  it('uses the cost centre of that month, not the current one', () => {
    expect(costCentreOn(moved, d('2026-10-31'))).toBe(1);
    expect(costCentreOn(moved, d('2026-11-30'))).toBe(2);
  });

  it('gives earlier months the first tag when the employee was never tagged before', () => {
    expect(costCentreOn([row('2026-01-01', '2026-11-24', null), row('2026-11-25', null, 5)], d('2026-10-31'))).toBe(5);
  });

  it('stays unassigned in a month where the tag had been cleared', () => {
    const cleared = [row('2026-01-01', '2026-08-31', 1), row('2026-09-01', '2026-11-24', null), row('2026-11-25', null, 2)];
    expect(costCentreOn(cleared, d('2026-10-31'))).toBeNull();
  });

  it('ignores a row superseded on its own start day', () => {
    expect(costCentreOn([row('2026-11-25', '2026-11-24', 9), row('2026-11-25', null, 3)], d('2026-11-30'))).toBe(3);
  });

  it('is null with no history', () => {
    expect(costCentreOn([], d('2026-10-31'))).toBeNull();
  });
});

describe('monthProjectShares', () => {
  const start = d('2026-11-01');
  const end = d('2026-11-30');
  const a = (projectId: number, percent: number, from: string, to: string | null = null) => ({ projectId, percent, from: d(from), to: to ? d(to) : null });

  it('keeps a full-month split as entered', () => {
    expect(monthProjectShares([a(1, 60, '2026-01-01'), a(2, 40, '2026-01-01')], start, end)).toEqual([
      { projectId: 1, percentage: 60 },
      { projectId: 2, percentage: 40 },
    ]);
  });

  it('weights a mid-month move by days', () => {
    expect(monthProjectShares([a(1, 100, '2026-01-01', '2026-11-12'), a(2, 100, '2026-11-13')], start, end)).toEqual([
      { projectId: 1, percentage: 40 },
      { projectId: 2, percentage: 60 },
    ]);
  });

  it('allocates a mid-month joiner in full', () => {
    expect(monthProjectShares([a(1, 100, '2026-11-20')], start, end)).toEqual([{ projectId: 1, percentage: 100 }]);
  });

  it('skips an employee below 100%, or with nothing in the month', () => {
    expect(monthProjectShares([a(1, 60, '2026-01-01')], start, end)).toBeNull();
    expect(monthProjectShares([a(1, 100, '2026-12-01')], start, end)).toBeNull();
    expect(monthProjectShares([], start, end)).toBeNull();
  });

  it('always totals exactly 100', () => {
    const third = monthProjectShares([a(1, 33.34, '2026-01-01'), a(2, 33.33, '2026-01-01'), a(3, 33.33, '2026-01-01')], start, end)!;
    expect(Math.round(third.reduce((s, x) => s + x.percentage, 0) * 100) / 100).toBe(100);
    const days = monthProjectShares([a(1, 100, '2026-01-01', '2026-11-07'), a(2, 100, '2026-11-08', '2026-11-18'), a(3, 100, '2026-11-19')], start, end)!;
    expect(Math.round(days.reduce((s, x) => s + x.percentage, 0) * 100) / 100).toBe(100);
  });
});

describe('costMatrix', () => {
  it('splits each salary once and adds up to the payroll total', () => {
    const cells = costMatrix([
      { costCentreId: 1, gross: 50000, shares: [{ projectId: 10, percentage: 60 }, { projectId: 11, percentage: 40 }] },
      { costCentreId: 1, gross: 40000, shares: [{ projectId: 10, percentage: 50 }] },
      { costCentreId: null, gross: 30000, shares: [] },
    ]);
    expect(cells.get('1:10')).toBe(50000);
    expect(cells.get('1:11')).toBe(20000);
    expect(cells.get('1:0')).toBe(20000);
    expect(cells.get('0:0')).toBe(30000);
    expect([...cells.values()].reduce((s, v) => s + v, 0)).toBe(120000);
  });
});
