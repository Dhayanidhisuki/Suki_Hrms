/**
 * PF contributions for one month's PF wage (EPF Act / EPF & EPS schemes).
 *
 *   employee   = employee rate (12%) × PF wage
 *   employer   = employer rate (12%) × PF wage, split into
 *     EPS      = pension rate (8.33%) × min(PF wage, ₹15,000)  → ₹1,250 at most
 *     EPF      = the rest of the employer share
 *
 * The PF wage itself may run above ₹15,000 (a company can take PF on higher
 * wages — Suki uses a ₹25,000 ceiling), but the pension share is always on at
 * most ₹15,000; whatever is above goes to the employer's EPF part.
 * Before 2026-12-05 EPS was taken on the whole PF wage (E026: 2,083 on 25,000).
 */

/** The statutory EPS wage ceiling — fixed by the scheme, not a company setting. */
export const EPS_WAGE_CEILING = 15000;

export interface PfRateLike {
  employeeContributionRate: number | string | { toString(): string };
  employerContributionRate: number | string | { toString(): string };
  pensionContributionRate?: number | string | { toString(): string } | null;
}

export interface PfSplit {
  pfEmployee: number;
  /** The employer's EPF part (total employer share less EPS). */
  pfEmployer: number;
  epsEmployer: number;
}

export function pfSplit(pfWage: number, rate: PfRateLike, round: (n: number) => number = Math.round): PfSplit {
  const wage = Math.max(0, pfWage);
  const pfEmployee = round(wage * (Number(rate.employeeContributionRate) / 100));
  const employerTotal = round(wage * (Number(rate.employerContributionRate) / 100));
  const epsRate = Number(rate.pensionContributionRate ?? 8.33) / 100;
  // Never more than the employer's total share (a rate set below 8.33% stays consistent).
  const epsEmployer = Math.min(employerTotal, round(Math.min(wage, EPS_WAGE_CEILING) * epsRate));
  return { pfEmployee, pfEmployer: employerTotal - epsEmployer, epsEmployer };
}
