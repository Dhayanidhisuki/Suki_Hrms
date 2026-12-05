import { describe, expect, it } from 'vitest';
import { annualBonus, attendanceBonus, type AttendanceBonusLite, type BonusRateLite, type DayMark } from './bonusPreview';

const rate: BonusRateLite = { calculationType: 'BASIC_PROJECTION', ratePercent: 8.33, wageEligibilityCeiling: 21000, calculationWageCeiling: 7000, minWorkingDays: 30 };
const emp = { gross: 18000, basic: 9000, daysWorked: 240, netPayYear: 180000 };

describe('annualBonus', () => {
  it('caps Basic at the calculation ceiling, × 12 × rate, whole rupees', () => {
    const r = annualBonus(rate, emp);
    expect(r).toMatchObject({ eligible: true, countedBasic: 7000, annualWage: 84000, bonus: 6997 });
  });
  it('uses the whole Basic when it is under the ceiling', () => {
    expect(annualBonus(rate, { ...emp, basic: 6000 })).toMatchObject({ countedBasic: 6000, annualWage: 72000, bonus: 5998 });
  });
  it('is not eligible above the wage limit, then for too little service', () => {
    expect(annualBonus(rate, { ...emp, gross: 21001 })).toMatchObject({ eligible: false, notEligible: 'WAGE', bonus: 0 });
    expect(annualBonus(rate, { ...emp, daysWorked: 29 })).toMatchObject({ eligible: false, notEligible: 'SERVICE', bonus: 0 });
  });
  it('works on net pay paid for ACTUAL_NET_PAY', () => {
    expect(annualBonus({ ...rate, calculationType: 'ACTUAL_NET_PAY', ratePercent: 10 }, emp)).toMatchObject({ byNetPay: true, annualWage: 180000, bonus: 18000 });
  });
});

const cfg: AttendanceBonusLite = {
  bonusAmount: 500,
  requiresZeroLop: true,
  requiresZeroLate: true,
  requiresZeroEarlyOut: false,
  requiresZeroCl: false,
  prorateByPayableDays: false,
  minPayableDaysPercent: 100,
  isActive: true,
};
const month = (marks: Record<number, DayMark> = {}): DayMark[] => Array.from({ length: 30 }, (_, i) => marks[i] ?? 'P');

describe('attendanceBonus', () => {
  it('pays the full amount for a clean month', () => {
    expect(attendanceBonus(cfg, month())).toMatchObject({ paid: true, amount: 500, payableDays: 30 });
  });
  it('fails a ticked rule', () => {
    const r = attendanceBonus(cfg, month({ 3: 'LATE' }));
    expect(r).toMatchObject({ paid: false, amount: 0, why: 'needs: never late' });
  });
  it('ignores rules that are not ticked; casual leave stays payable', () => {
    expect(attendanceBonus(cfg, month({ 3: 'EARLY', 9: 'CL' }))).toMatchObject({ paid: true, amount: 500, payableDays: 30 });
  });
  it('checks the minimum payable days and pro-rates', () => {
    const loose = { ...cfg, requiresZeroLop: false, minPayableDaysPercent: 90, prorateByPayableDays: true };
    expect(attendanceBonus(loose, month({ 1: 'LOP', 2: 'LOP', 3: 'LOP' }))).toMatchObject({ paid: true, amount: 450 });
    expect(attendanceBonus(loose, month({ 1: 'LOP', 2: 'LOP', 3: 'LOP', 4: 'LOP' }))).toMatchObject({ paid: false });
  });
  it('pays nothing when switched off', () => {
    expect(attendanceBonus({ ...cfg, isActive: false }, month())).toMatchObject({ paid: false, why: 'the attendance bonus is switched off' });
  });
});
