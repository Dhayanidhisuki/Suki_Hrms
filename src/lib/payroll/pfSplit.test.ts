import { describe, expect, it } from 'vitest';
import { EPS_WAGE_CEILING, pfSplit } from './pfSplit';

// Suki's PF2026: 12% / 12% / EPS 8.33%, PF wage ceiling ₹25,000 (applied by the caller).
const RATE = { employeeContributionRate: 12, employerContributionRate: 12, pensionContributionRate: 8.33 };

describe('pfSplit — EPS on at most ₹15,000', () => {
  it.each([
    // PF wage, employee, EPS, employer EPF
    [10000, 1200, 833, 367],
    [15000, 1800, 1250, 550],
    [20000, 2400, 1250, 1150],
    [25000, 3000, 1250, 1750],
  ])('PF wage %i → employee %i, EPS %i, EPF %i', (wage, ee, eps, epf) => {
    const s = pfSplit(wage, RATE);
    expect(s).toEqual({ pfEmployee: ee, epsEmployer: eps, pfEmployer: epf });
    // The employer's total is still 12% of the whole PF wage.
    expect(s.epsEmployer + s.pfEmployer).toBe(Math.round(wage * 0.12));
  });

  it('November E021: earned Basic 15,950 → EPS 1,250, EPF 664 (was 1,329 / 585)', () => {
    expect(pfSplit(15950, RATE)).toEqual({ pfEmployee: 1914, epsEmployer: 1250, pfEmployer: 664 });
  });

  it('LOP-reduced wage below the ceiling is unchanged from before (Balasaravanan 4,500)', () => {
    expect(pfSplit(4500, RATE)).toEqual({ pfEmployee: 540, epsEmployer: 375, pfEmployer: 165 });
  });

  it('blank pension rate means 8.33%; zero wage gives zeros', () => {
    expect(pfSplit(25000, { ...RATE, pensionContributionRate: null }).epsEmployer).toBe(1250);
    expect(pfSplit(0, RATE)).toEqual({ pfEmployee: 0, epsEmployer: 0, pfEmployer: 0 });
  });

  it('EPS never exceeds the employer share', () => {
    const s = pfSplit(25000, { ...RATE, employerContributionRate: 3 });
    expect(s.epsEmployer).toBe(750);
    expect(s.pfEmployer).toBe(0);
  });

  it('the EPS ceiling is the statutory ₹15,000', () => {
    expect(EPS_WAGE_CEILING).toBe(15000);
  });
});
