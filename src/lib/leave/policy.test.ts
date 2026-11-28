import { describe, it, expect } from 'vitest';
import {
  checkApplyRules,
  balanceHandledByPolicy,
  joinYearCredit,
  yearEndSplit,
  compOffDaysForMinutes,
  roundDays,
  toPolicyFields,
  type LeavePolicyFields,
  type ApplyFacts,
} from './policy';

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);

const CL: LeavePolicyFields = toPolicyFields({
  code: 'CL',
  name: 'Casual Leave',
  isPaid: true,
  policyEffectiveFrom: d('2026-12-01'),
  probationEligible: true,
  backDatedAllowed: true,
});

const facts = (over: Partial<ApplyFacts> = {}): ApplyFacts => ({
  from: d('2026-12-18'),
  count: 1,
  today: d('2026-12-10'),
  actor: 'EMPLOYEE',
  joinDate: d('2020-01-01'),
  probationEndDate: null,
  gender: 'Male',
  employeeTypeCode: 'STAFF',
  categoryId: 1,
  unitId: 1,
  usedThisMonth: 0,
  usedOnProbation: 0,
  available: 5,
  hasDocument: false,
  ...over,
});

describe('checkApplyRules — switch', () => {
  it('does nothing while policyEffectiveFrom is empty, whatever is stored', () => {
    const lm = { ...CL, policyEffectiveFrom: null, noticeDays: 30, noticeAction: 'BLOCK', maxDaysPerApplication: 0.5, probationEligible: false };
    expect(checkApplyRules(lm, facts({ count: 3, available: 0, probationEndDate: d('2027-06-01') }))).toEqual({ blocks: [], flags: [], lopDays: 0 });
  });
  it('does nothing for leave dated before the effective date', () => {
    const lm = { ...CL, maxDaysPerApplication: 1 };
    expect(checkApplyRules(lm, facts({ from: d('2026-11-28'), count: 3 })).blocks).toEqual([]);
  });
});

describe('checkApplyRules — who can take it', () => {
  it('service days', () => {
    const lm = { ...CL, minServiceDays: 240 };
    expect(checkApplyRules(lm, facts({ joinDate: d('2026-10-12') })).blocks[0]).toMatch(/after 240 days/);
    expect(checkApplyRules(lm, facts({ joinDate: d('2025-01-01') })).blocks).toEqual([]);
  });
  it('probation not allowed / limited', () => {
    const p = { probationEndDate: d('2027-04-12') };
    expect(checkApplyRules({ ...CL, probationEligible: false }, facts(p)).blocks[0]).toMatch(/during probation/);
    expect(checkApplyRules({ ...CL, probationMaxDays: 2 }, facts({ ...p, usedOnProbation: 1.5, count: 1 })).blocks[0]).toMatch(/at most 2/);
    expect(checkApplyRules({ ...CL, probationMaxDays: 2 }, facts({ ...p, usedOnProbation: 1, count: 1 })).blocks).toEqual([]);
  });
  it('gender, type, category, unit', () => {
    expect(checkApplyRules({ ...CL, applicableGender: 'FEMALE' }, facts()).blocks).toHaveLength(1);
    expect(checkApplyRules({ ...CL, applicableGender: 'FEMALE' }, facts({ gender: 'Female' })).blocks).toHaveLength(0);
    expect(checkApplyRules({ ...CL, applicableEmployeeTypes: 'WORKMAN,TRAINEE' }, facts()).blocks).toHaveLength(1);
    expect(checkApplyRules({ ...CL, applicableCategoryIds: '2,3' }, facts({ categoryId: 3 })).blocks).toHaveLength(0);
    expect(checkApplyRules({ ...CL, applicableUnitIds: '2' }, facts({ unitId: 1 })).blocks).toHaveLength(1);
  });
});

describe('checkApplyRules — applying', () => {
  it('min / max per request and per month', () => {
    expect(checkApplyRules({ ...CL, minDaysPerApplication: 1 }, facts({ count: 0.5 })).blocks).toHaveLength(1);
    expect(checkApplyRules({ ...CL, maxDaysPerApplication: 3 }, facts({ count: 4 })).blocks).toHaveLength(1);
    expect(checkApplyRules({ ...CL, maxDaysPerMonth: 3 }, facts({ count: 2, usedThisMonth: 2 })).blocks).toHaveLength(1);
    expect(checkApplyRules({ ...CL, maxDaysPerMonth: 3 }, facts({ count: 1, usedThisMonth: 2 })).blocks).toHaveLength(0);
  });
  it('notice: warn flags, block refuses the employee but only flags HR', () => {
    const late = facts({ from: d('2026-12-11') });
    expect(checkApplyRules({ ...CL, noticeDays: 2 }, late)).toMatchObject({ blocks: [], flags: [expect.stringMatching(/Late notice: applied 1 day\(s\) before, 2 needed/)] });
    expect(checkApplyRules({ ...CL, noticeDays: 2, noticeAction: 'BLOCK' }, late).blocks).toHaveLength(1);
    expect(checkApplyRules({ ...CL, noticeDays: 2, noticeAction: 'BLOCK' }, { ...late, actor: 'HR' })).toMatchObject({ blocks: [], flags: [expect.any(String)] });
    expect(checkApplyRules({ ...CL, noticeDays: 2 }, facts()).flags).toEqual([]);
  });
  it('past dates', () => {
    const past = facts({ from: d('2026-12-02') });
    expect(checkApplyRules({ ...CL, backDatedAllowed: false }, past).blocks).toHaveLength(1);
    expect(checkApplyRules({ ...CL, backDatedLimitDays: 7 }, past).blocks).toHaveLength(1);
    expect(checkApplyRules({ ...CL, backDatedLimitDays: 8 }, past).blocks).toHaveLength(0);
    expect(checkApplyRules({ ...CL, backDatedAllowed: false }, { ...past, actor: 'HR' }).flags).toHaveLength(1);
  });
  it('document flag', () => {
    expect(checkApplyRules({ ...CL, documentRequiredBeyondDays: 2 }, facts({ count: 3 })).flags[0]).toMatch(/Document needed/);
    expect(checkApplyRules({ ...CL, documentRequiredBeyondDays: 2 }, facts({ count: 3, hasDocument: true })).flags).toEqual([]);
  });
});

describe('short balance', () => {
  it('BLOCK (default) refuses', () => {
    expect(checkApplyRules(CL, facts({ count: 4, available: 2.5 })).blocks[0]).toMatch(/Insufficient CL/);
  });
  it('LIMIT allows down to −N', () => {
    const lm = { ...CL, negativeMode: 'LIMIT', negativeLimitDays: 2 };
    expect(checkApplyRules(lm, facts({ count: 4, available: 2.5 })).blocks).toEqual([]);
    expect(checkApplyRules(lm, facts({ count: 5, available: 2.5 })).blocks).toHaveLength(1);
    expect(balanceHandledByPolicy(lm, d('2026-12-18'), 2.5, 4)).toBe(true);
  });
  it('LOP: shortfall rounded up to whole days', () => {
    const lm = { ...CL, negativeMode: 'LOP' };
    const r = checkApplyRules(lm, facts({ count: 4, available: 2.5 }));
    expect(r.blocks).toEqual([]);
    expect(r.lopDays).toBe(2);
    expect(balanceHandledByPolicy(lm, d('2026-12-18'), 2.5, 4)).toBe(true);
    expect(balanceHandledByPolicy({ ...lm, policyEffectiveFrom: null }, d('2026-12-18'), 2.5, 4)).toBe(false);
  });
});

describe('credit', () => {
  it('pro-rata with cut-off day', () => {
    // 12 Oct, cut-off 15 → Oct counts → 3 months → 2.5
    expect(joinYearCredit(10, d('2026-10-12'), 2026, 'PRORATA_DAYS', 15, 'NEAREST_HALF')).toBe(2.5);
    // cut-off 10 → Oct does not count → 2 months → 1.67 → 1.5
    expect(joinYearCredit(10, d('2026-10-12'), 2026, 'PRORATA_DAYS', 10, 'NEAREST_HALF')).toBe(1.5);
    expect(joinYearCredit(10, d('2026-10-12'), 2026, 'PRORATA_DAYS', 10, 'UP_HALF')).toBe(2);
    expect(joinYearCredit(10, d('2025-05-01'), 2026, 'PRORATA_DAYS', 15, null)).toBe(10);
    expect(joinYearCredit(10, d('2027-01-05'), 2026, 'PRORATA_DAYS', 15, null)).toBe(0);
    expect(joinYearCredit(10, d('2026-10-12'), 2026, null, 15, null)).toBe(10);
    expect(joinYearCredit(10, d('2026-10-12'), 2026, 'NO_CREDIT_FIRST_PERIOD', 15, null)).toBe(0);
    // Stored as India midnight (18:30 UTC the day before) — still 1 Oct / 1 Jan.
    expect(joinYearCredit(12, new Date('2026-09-30T18:30:00.000Z'), 2026, 'PRORATA_DAYS', 15, null)).toBe(3);
    expect(joinYearCredit(12, new Date('2025-12-31T18:30:00.000Z'), 2026, 'PRORATA_DAYS', 15, null)).toBe(12);
  });
  it('rounding', () => {
    expect(roundDays(1.67, 'NEAREST_HALF')).toBe(1.5);
    expect(roundDays(1.67, 'DOWN_HALF')).toBe(1.5);
    expect(roundDays(1.5, 'UP_HALF')).toBe(1.5);
    expect(roundDays(1.67, 'NONE')).toBe(1.67);
  });
  it('year end: carry → pay → lapse', () => {
    expect(yearEndSplit(52, { carryAllowed: true, carryMax: 45, pay: true, payMax: 5 })).toEqual({ carry: 45, pay: 5, lapse: 2 });
    expect(yearEndSplit(52, { carryAllowed: true, carryMax: 45, pay: false, payMax: null })).toEqual({ carry: 45, pay: 0, lapse: 7 });
    expect(yearEndSplit(6, { carryAllowed: false, carryMax: null, pay: false, payMax: null })).toEqual({ carry: 0, pay: 0, lapse: 6 });
    expect(yearEndSplit(-1, { carryAllowed: true, carryMax: null, pay: true, payMax: null })).toEqual({ carry: 0, pay: 0, lapse: 0 });
  });
});

describe('comp-off hour slabs', () => {
  const slabs = JSON.stringify([[4, 0.5], [8, 1], [12, 1.5], [16, 2], [24, 2.5]]);
  it('highest slab reached', () => {
    expect(compOffDaysForMinutes(slabs, 6 * 60)).toBe(0.5);
    expect(compOffDaysForMinutes(slabs, 8 * 60)).toBe(1);
    expect(compOffDaysForMinutes(slabs, 3 * 60)).toBe(0);
    expect(compOffDaysForMinutes(slabs, 30 * 60)).toBe(2.5);
  });
  it('no / bad slabs keep the old 1 day', () => {
    expect(compOffDaysForMinutes(null, 60)).toBe(1);
    expect(compOffDaysForMinutes('not json', 600)).toBe(1);
    expect(compOffDaysForMinutes('[]', 600)).toBe(1);
  });
});
