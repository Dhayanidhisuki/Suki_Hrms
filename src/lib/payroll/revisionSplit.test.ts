import { describe, expect, it } from 'vitest';
import { earningsTotal, revisionFigures, splitRevisedComponents, type CurrentComponent } from './revisionSplit';

describe('revisionFigures', () => {
  it('percentage rounds the increment to the rupee', () => {
    expect(revisionFigures('PERCENTAGE', 10, 28000)).toEqual({ incrementPercent: 10, incrementAmount: 2800, revisedGross: 30800 });
    expect(revisionFigures('PERCENTAGE', 7.5, 22333)).toEqual({ incrementPercent: 7.5, incrementAmount: 1675, revisedGross: 24008 });
  });
  it('fixed amount works out the percentage to 2 decimals', () => {
    expect(revisionFigures('FIXED_AMOUNT', 2000, 18000)).toEqual({ incrementPercent: 11.11, incrementAmount: 2000, revisedGross: 20000 });
  });
  it('revised gross can go down', () => {
    expect(revisionFigures('REVISED_GROSS', 20000, 21000)).toEqual({ incrementPercent: -4.76, incrementAmount: -1000, revisedGross: 20000 });
  });
  it('no current gross gives 0%', () => {
    expect(revisionFigures('REVISED_GROSS', 15000, 0).incrementPercent).toBe(0);
  });
});

const comp = (id: number, amount: number, inGross = true, type = 'earning'): CurrentComponent => ({ salaryComponentId: id, amount, name: `C${id}`, type, inGross });

describe('splitRevisedComponents', () => {
  it('scales earnings in proportion when there are no % rules', () => {
    const rows = splitRevisedComponents([comp(1, 14000), comp(2, 6000)], 20000, 22000, {});
    expect(rows.map((r) => r.revisedAmount)).toEqual([15400, 6600]);
    expect(earningsTotal(rows)).toBe(22000);
  });
  it('fixed-% components take their share, the rest split what is left', () => {
    const rows = splitRevisedComponents([comp(1, 10000), comp(2, 4000), comp(3, 6000)], 20000, 30000, { 1: 50, 2: 20 });
    expect(rows.find((r) => r.salaryComponentId === 1)?.revisedAmount).toBe(15000);
    expect(rows.find((r) => r.salaryComponentId === 2)?.revisedAmount).toBe(6000);
    expect(rows.find((r) => r.salaryComponentId === 3)?.revisedAmount).toBe(9000);
    expect(earningsTotal(rows)).toBe(30000);
  });
  it('deductions scale with the overall ratio and do not count to gross', () => {
    const rows = splitRevisedComponents([comp(1, 20000), comp(9, 1800, false, 'deduction')], 20000, 22000, {});
    expect(rows.find((r) => r.salaryComponentId === 9)).toMatchObject({ isEarning: false, revisedAmount: 1980 });
    expect(earningsTotal(rows)).toBe(22000);
  });
  it('adds a missing split component when no other earning can take its share', () => {
    const rows = splitRevisedComponents([comp(1, 20000)], 20000, 25000, { 1: 90, 7: 10 }, { 7: 'DA' });
    expect(rows.map((r) => [r.salaryComponentId, r.revisedAmount])).toEqual([[1, 22500], [7, 2500]]);
    expect(rows[1].name).toBe('DA (earning, new)');
  });
  it('gives the rounding rupee to the largest earning', () => {
    const rows = splitRevisedComponents([comp(1, 1), comp(2, 1), comp(3, 1)], 3, 10001, {});
    expect(earningsTotal(rows)).toBe(10001);
  });
});
