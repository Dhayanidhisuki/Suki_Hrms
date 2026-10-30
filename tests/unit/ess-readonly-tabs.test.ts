import { describe, expect, it } from 'vitest';
import { DASH, fmtBool, fmtDate, fmtMoney, fmtPercent, fmtPerson, fmtText, labelFor, splitSalaryComponents } from '@/lib/essReadOnlyTabs';

describe('ESS read-only tab formatters', () => {
  it('formats dates in UTC and dashes empties', () => {
    expect(fmtDate('2026-04-01T00:00:00.000Z')).toBe('1/4/2026');
    expect(fmtDate(null)).toBe(DASH);
    expect(fmtDate('not a date')).toBe(DASH);
  });

  it('formats money and percent', () => {
    expect(fmtMoney(1234567.5)).toBe('12,34,567.5');
    expect(fmtMoney(null)).toBe(DASH);
    expect(fmtMoney('abc')).toBe(DASH);
    expect(fmtPercent(33.333)).toBe('33.33%');
    expect(fmtPercent(undefined)).toBe(DASH);
  });

  it('formats booleans and text', () => {
    expect(fmtBool(true)).toBe('Yes');
    expect(fmtBool(false)).toBe('No');
    expect(fmtText('  ')).toBe(DASH);
    expect(fmtText(null)).toBe(DASH);
    expect(fmtText(6)).toBe('6');
  });

  it('shows a person with the Emp ID, falling back to the Reference ID', () => {
    expect(fmtPerson({ firstName: 'Asha', lastName: 'K', employeeCode: 'EMP001', oldEmployeeCode: 'E12' })).toBe('Asha K (E12)');
    expect(fmtPerson({ firstName: 'Asha', lastName: 'K', employeeCode: 'EMP001', oldEmployeeCode: null })).toBe('Asha K (EMP001)');
    expect(fmtPerson(null)).toBe(DASH);
  });

  it('maps stored enum values to the admin labels', () => {
    expect(labelFor('shiftAssignment', 'ROTATIONAL')).toBe('Rotational Shift (cycles weekly)');
    expect(labelFor('status', 'on-leave')).toBe('On Leave');
    expect(labelFor('wageType', 'weekly')).toBe('weekly');
    expect(labelFor('paymentMode', null)).toBe(DASH);
  });

  it('splits salary components and totals them', () => {
    const r = splitSalaryComponents([
      { name: 'Basic', code: 'BASIC', type: 'earning', amount: 10000.1 },
      { name: 'HRA', code: 'HRA', type: 'earning', amount: 5000.2 },
      { name: 'PF', code: 'PF', type: 'deduction', amount: 1200 },
      { name: 'Memo', code: 'M', type: 'other', amount: 5 },
    ]);
    expect(r.earnings).toHaveLength(2);
    expect(r.deductions).toHaveLength(1);
    expect(r.other).toHaveLength(1);
    expect(r.earningsTotal).toBe(15000.3);
    expect(r.deductionsTotal).toBe(1200);
  });
});
