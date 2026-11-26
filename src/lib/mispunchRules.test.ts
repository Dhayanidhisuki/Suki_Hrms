import { describe, expect, it } from 'vitest';
import { countsTowardLimit, describeDeductRule, LEGACY_DEDUCT_RULE, mispunchDeduction, suggestedCorrectionType, usageOf, type LimitRule } from './mispunchRules';

const LIMIT: LimitRule = { maxRequestsPerMonth: 3, countMissingPunch: true, countWrongTime: true, countRejected: false };
const MP = 'MISSING_PUNCH';
const WT = 'WRONG_TIME';

describe('mis-punch limit', () => {
  it('counts both types against one shared limit (user example: 2 wrong time + 1 missing punch = 3 of 3)', () => {
    const u = usageOf([
      { correctionType: WT, status: 'approved' },
      { correctionType: WT, status: 'pending_hr' },
      { correctionType: MP, status: 'pending_manager' },
    ], LIMIT);
    expect(u).toMatchObject({ approved: 1, pending: 2, used: 3, left: 0 });
  });

  it('gives a rejected or withdrawn slot back unless the policy counts rejections', () => {
    const rows = [{ correctionType: MP, status: 'rejected' }, { correctionType: MP, status: 'cancelled' }, { correctionType: MP, status: 'approved' }];
    expect(usageOf(rows, LIMIT)).toMatchObject({ used: 1, rejected: 1, left: 2 });
    expect(usageOf(rows, { ...LIMIT, countRejected: true })).toMatchObject({ used: 2, left: 1 });
  });

  it('leaves an unticked type out of the count', () => {
    const rows = [{ correctionType: WT, status: 'approved' }, { correctionType: MP, status: 'approved' }];
    expect(usageOf(rows, { ...LIMIT, countWrongTime: false }).used).toBe(1);
    expect(countsTowardLimit({ correctionType: WT, status: 'approved' }, { ...LIMIT, countWrongTime: false })).toBe(false);
  });

  it('counts old untyped requests while either type counts', () => {
    expect(usageOf([{ correctionType: null, status: 'approved' }], LIMIT).used).toBe(1);
    expect(usageOf([{ correctionType: null, status: 'approved' }], { ...LIMIT, countMissingPunch: false, countWrongTime: false }).used).toBe(0);
  });

  it('goes negative when over the limit', () => {
    const rows = Array.from({ length: 4 }, () => ({ correctionType: MP, status: 'approved' }));
    expect(usageOf(rows, LIMIT).left).toBe(-1);
  });

  it('suggests wrong time only when both punches are there', () => {
    expect(suggestedCorrectionType({ inTime: 'x', outTime: 'y' })).toBe(WT);
    expect(suggestedCorrectionType({ inTime: 'x', outTime: null })).toBe(MP);
    expect(suggestedCorrectionType(null)).toBe(MP);
  });
});

describe('open missing-punch deduction', () => {
  it('keeps the old rule by default: each open MP day = 1 day', () => {
    expect(mispunchDeduction(3, 0, LEGACY_DEDUCT_RULE).days).toBe(3);
  });

  it('per day: 3 open MP at 0.5 = 1.5 days', () => {
    expect(mispunchDeduction(3, 0, { ...LEGACY_DEDUCT_RULE, days: 0.5 }).days).toBe(1.5);
  });

  it('group: every 3 MP = 0.5 day; a part group is free', () => {
    const rule = { ...LEGACY_DEDUCT_RULE, mode: 'GROUP' as const, days: 0.5, groupSize: 3 };
    expect(mispunchDeduction(3, 0, rule).days).toBe(0.5);
    expect(mispunchDeduction(5, 0, rule).days).toBe(0.5);
    expect(mispunchDeduction(6, 0, rule).days).toBe(1);
    expect(mispunchDeduction(2, 0, rule).days).toBe(0);
  });

  it('free days come off before the rule', () => {
    expect(mispunchDeduction(3, 0, { ...LEGACY_DEDUCT_RULE, days: 0.5, freeDays: 1 })).toMatchObject({ free: 1, counted: 2, days: 1 });
    expect(mispunchDeduction(1, 0, { ...LEGACY_DEDUCT_RULE, freeDays: 2 }).days).toBe(0);
  });

  it('an MP on a week-off / holiday stays paid only when the policy says so', () => {
    expect(mispunchDeduction(2, 1, LEGACY_DEDUCT_RULE).days).toBe(2);
    expect(mispunchDeduction(2, 1, { ...LEGACY_DEDUCT_RULE, offDayPaid: true })).toMatchObject({ paidOffDays: 1, days: 1 });
  });

  it('0 days deducts nothing', () => {
    expect(mispunchDeduction(4, 0, { ...LEGACY_DEDUCT_RULE, days: 0 }).days).toBe(0);
    expect(describeDeductRule({ ...LEGACY_DEDUCT_RULE, days: 0 })).toMatch(/No salary deduction/);
  });

  it('describes the rule in one line', () => {
    expect(describeDeductRule({ ...LEGACY_DEDUCT_RULE, mode: 'GROUP', days: 0.5, groupSize: 3 })).toBe('Every 3 open missing punches = 0.5 day deducted');
    expect(describeDeductRule({ ...LEGACY_DEDUCT_RULE, days: 0.5, freeDays: 1 })).toBe('Each open missing punch = 0.5 day deducted (first 1 free)');
  });
});
