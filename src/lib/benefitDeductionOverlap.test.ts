import { describe, expect, it } from 'vitest';
import { findBenefitDeductionOverlaps, keyWords, type OverlapBenefit, type OverlapRate } from './benefitDeductionOverlap';

const today = new Date('2026-11-26T00:00:00Z');

const benefit = (over: Partial<OverlapBenefit> = {}): OverlapBenefit => ({
  id: 1,
  name: 'Canteen Token',
  isActive: true,
  salaryComponentCode: 'CANTEEN_DED',
  deductsFromPay: true,
  ...over,
});

const rate = (over: Partial<OverlapRate> = {}): OverlapRate => ({
  id: 10,
  code: 'CANTEEN_DEDUCTION',
  name: 'Canteen Deduction',
  isActive: true,
  isLop: false,
  effectiveTo: null,
  ...over,
});

describe('keyWords', () => {
  it('keeps what a charge is for, drops how it is charged', () => {
    expect([...keyWords('Canteen Deduction')]).toEqual(['canteen']);
    expect([...keyWords('Canteen Token')]).toEqual(['canteen']);
    expect([...keyWords('Uniform Recovery Charges')]).toEqual(['uniform']);
  });
});

describe('findBenefitDeductionOverlaps', () => {
  it('flags canteen set up as both a benefit and a deduction rate', () => {
    const found = findBenefitDeductionOverlaps([benefit()], [rate()], today);
    expect(found).toHaveLength(1);
    expect(found[0].reason).toBe('similar-name');
  });

  it('flags a rate on the very same payslip line, whatever the names', () => {
    const found = findBenefitDeductionOverlaps([benefit({ name: 'Mess' })], [rate({ code: 'CANTEEN_DED', name: 'Food' })], today);
    expect(found.map((f) => f.reason)).toEqual(['same-component']);
  });

  it('ignores unrelated charges', () => {
    expect(findBenefitDeductionOverlaps([benefit()], [rate({ code: 'UNIFORM', name: 'Uniform Deduction' })], today)).toEqual([]);
  });

  it('ignores an earning benefit (Petrol is paid, not deducted)', () => {
    expect(findBenefitDeductionOverlaps([benefit({ deductsFromPay: false })], [rate()], today)).toEqual([]);
  });

  it('ignores inactive benefits, and rates payroll no longer deducts', () => {
    expect(findBenefitDeductionOverlaps([benefit({ isActive: false })], [rate()], today)).toEqual([]);
    expect(findBenefitDeductionOverlaps([benefit()], [rate({ isActive: false })], today)).toEqual([]);
    expect(findBenefitDeductionOverlaps([benefit()], [rate({ isLop: true })], today)).toEqual([]);
    expect(findBenefitDeductionOverlaps([benefit()], [rate({ effectiveTo: '2026-10-31' })], today)).toEqual([]);
  });

  it('still flags a rate that ends later or ends today', () => {
    expect(findBenefitDeductionOverlaps([benefit()], [rate({ effectiveTo: '2026-12-31' })], today)).toHaveLength(1);
    expect(findBenefitDeductionOverlaps([benefit()], [rate({ effectiveTo: '2026-11-26' })], today)).toHaveLength(1);
  });
});
