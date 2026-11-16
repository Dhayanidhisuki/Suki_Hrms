import { describe, expect, it } from 'vitest';
import { adjustOthers, changeGross, costOf, grossOf, previewComponentEdit, resplit, type SplitRule, type StatutorySetup } from './salary-split';

const rules: SplitRule[] = [
  { salaryComponentId: 1, code: 'BASIC', name: 'Basic', percent: 40 },
  { salaryComponentId: 2, code: 'HRA', name: 'HRA', percent: 20 },
  { salaryComponentId: 3, code: 'SPL', name: 'Special Allowance', percent: 40 },
];
const amounts = (lines: { amount: number }[]) => lines.map((l) => l.amount);
const none: StatutorySetup = { pf: null, esi: null };

describe('resplit', () => {
  it('splits the gross by the master percentages', () => {
    expect(amounts(resplit(30000, rules))).toEqual([12000, 6000, 12000]);
  });
  it('always adds up to the gross despite rounding', () => {
    const lines = resplit(30001, [
      { salaryComponentId: 1, code: 'A', name: 'A', percent: 33.33 },
      { salaryComponentId: 2, code: 'B', name: 'B', percent: 33.33 },
      { salaryComponentId: 3, code: 'C', name: 'C', percent: 33.34 },
    ]);
    expect(grossOf(lines)).toBe(30001);
  });
  it('uses the percentages relative to their total when they do not add to 100', () => {
    expect(amounts(resplit(10000, [rules[0], rules[1]]))).toEqual([6667, 3333]);
  });
  it('returns nothing when the company has no split rules', () => {
    expect(resplit(30000, [])).toEqual([]);
  });
});

describe('adjustOthers (gross stays the same)', () => {
  it('spreads the change over the other components by master % — the chat example', () => {
    const r = adjustOthers(resplit(30000, rules), rules, 2, 7500);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(amounts(r.lines)).toEqual([11250, 7500, 11250]);
    expect(grossOf(r.lines)).toBe(30000);
  });
  it('gives the difference back to the others when a component is lowered', () => {
    const r = adjustOthers(resplit(30000, rules), rules, 2, 3000);
    expect(r.ok && amounts(r.lines)).toEqual([13500, 3000, 13500]);
  });
  it('refuses when another component would go below 0', () => {
    const r = adjustOthers(resplit(30000, rules), rules, 2, 31000);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/below 0/);
  });
  it('refuses a negative amount', () => {
    expect(adjustOthers(resplit(30000, rules), rules, 2, -1).ok).toBe(false);
  });
  it('keeps the gross exact with uneven weights', () => {
    const r = adjustOthers(resplit(30000, rules), rules, 1, 12345);
    expect(r.ok && grossOf(r.lines)).toBe(30000);
  });
});

describe('changeGross', () => {
  it('changes only that component and moves the gross — the chat example', () => {
    const r = changeGross(resplit(30000, rules), 2, 7500);
    expect(r.ok && amounts(r.lines)).toEqual([12000, 7500, 12000]);
    expect(r.ok && grossOf(r.lines)).toBe(31500);
  });
});

describe('costOf', () => {
  const setup: StatutorySetup = {
    pf: { employerRate: 12, ceiling: 15000, rules: new Map() },
    esi: { employerRate: 3.25, ceiling: 21000 },
  };
  it('adds employer PF capped at the wage ceiling; no ESI above its ceiling', () => {
    const t = costOf(resplit(30000, rules), setup);
    expect(t).toEqual({ monthlyGross: 30000, employerPf: 1800, employerEsi: 0, monthlyCtc: 31800, annualCtc: 381600 });
  });
  it('adds employer ESI while gross is within the ESI ceiling', () => {
    const t = costOf(resplit(20000, rules), setup);
    expect(t.employerEsi).toBe(650);
    expect(t.employerPf).toBe(1800);
    expect(t.annualCtc).toBe((20000 + 1800 + 650) * 12);
  });
  it('uses PF component rules when the PF master has them', () => {
    const t = costOf(resplit(30000, rules), { pf: { employerRate: 12, ceiling: 0, rules: new Map([[1, { calculationType: 'percentage', value: 100 }]]) }, esi: null });
    expect(t.employerPf).toBe(1440); // 12% of Basic 12,000
  });
  it('is just gross × 12 with no statutory setup', () => {
    expect(costOf(resplit(30000, rules), none).annualCtc).toBe(360000);
  });
});

describe('previewComponentEdit', () => {
  it('shows both options for the Save dialog', () => {
    const p = previewComponentEdit(resplit(30000, rules), rules, none, 2, 7500);
    expect(p.before.monthlyGross).toBe(30000);
    expect(p.adjustOthers.ok && p.adjustOthers.totals.monthlyGross).toBe(30000);
    expect(p.changeGross.ok && p.changeGross.totals.monthlyGross).toBe(31500);
  });
});
