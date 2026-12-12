import { describe, expect, it } from 'vitest';
import { salaryRowKey } from '@/lib/letters/employee-letter-sources';
import { salaryRowsFrom } from '@/lib/doc-templates/templates';

describe('salaryRowKey', () => {
  it('reads the code as well as the name', () => {
    expect(salaryRowKey('BASIC', 'Basic Salary')).toBe('basic');
    expect(salaryRowKey('HRA', 'HRA')).toBe('hra');
    expect(salaryRowKey('CONVEYANCE', 'Conv.Allow')).toBe('conveyance');
    expect(salaryRowKey('SPL_ALLOW', 'Spl.Allowance')).toBe('special');
    expect(salaryRowKey('SA', 'Special Allowance')).toBe('special');
    expect(salaryRowKey('OA', 'Other Allowance')).toBe('other');
  });
  it('puts each component in one row only, and none when nothing fits', () => {
    expect(salaryRowKey('X1', 'Other Special Allowance')).toBe('special');
    expect(salaryRowKey('DA', 'Dearness Allowance')).toBeNull();
    expect(salaryRowKey('SPLIT', 'Washing Allowance')).toBeNull();
  });
});

describe('salaryRowsFrom', () => {
  it('adds rows for components no named row fits, before the total', () => {
    const rows = salaryRowsFrom({
      'salary.basicMonthly': '9,600', 'salary.basicYearly': '1,15,200',
      'salary.otherMonthly': '-', 'salary.otherYearly': '-',
      'salary.extraEarningRows': JSON.stringify([['Dearness Allowance', '2,000', '24,000']]),
      'salary.employerPfMonthly': '1,152', 'salary.employerPfYearly': '13,824',
      'salary.termInsuranceMonthly': '-',
      'salary.extraCostRows': JSON.stringify([['Bonus', '-', '9,216']]),
      'salary.monthlyCtc': '12,752', 'salary.annualCtc': '1,62,240',
    });
    expect(rows.map((r) => r[0])).toEqual(['Basic', 'Dearness Allowance', 'PF (employer contribution)', 'Bonus', 'Total CTC']);
  });
});
