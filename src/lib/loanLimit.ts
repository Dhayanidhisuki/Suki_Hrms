/**
 * Salary-advance cap. A loan type can set maxPercentOfNetSalary; the most an
 * employee may apply for is that % of their current monthly net salary,
 * further limited by the type's absolute maxAmount when both are set.
 */

import { prisma } from '@/lib/prisma';

interface LimitType {
  maxAmount: unknown;
  maxPercentOfNetSalary: unknown;
}

/** Current monthly net salary (open salary revision), or null when none. */
export async function currentNetSalary(employeeId: number): Promise<number | null> {
  const rev = await prisma.employeeSalaryRevision.findFirst({
    where: { employeeId, effectiveTo: null },
    orderBy: { effectiveFrom: 'desc' },
    select: { netSalary: true },
  });
  return rev?.netSalary != null ? Number(rev.netSalary) : null;
}

/** Max sanctionable amount for this employee, or null when uncapped. */
export function loanCap(type: LimitType, netSalary: number | null): number | null {
  const caps: number[] = [];
  if (type.maxAmount != null) caps.push(Number(type.maxAmount));
  if (type.maxPercentOfNetSalary != null && netSalary != null) {
    caps.push(Math.floor((netSalary * Number(type.maxPercentOfNetSalary)) / 100));
  }
  return caps.length ? Math.min(...caps) : null;
}

/**
 * Error message when `principal` is above this employee's net-salary cap for
 * the loan type, else null. Shared by every route that creates a Loan.
 */
export async function netSalaryCapError(
  type: LimitType,
  employeeId: number,
  principal: number,
): Promise<string | null> {
  if (type.maxPercentOfNetSalary == null) return null;
  const netSalary = await currentNetSalary(employeeId);
  if (netSalary == null) return 'No salary on record for this employee — a salary is needed for this loan type';
  const cap = loanCap(type, netSalary);
  if (cap != null && principal > cap) {
    return `Amount exceeds the limit of ${cap} (${type.maxPercentOfNetSalary}% of monthly net salary) for this loan type`;
  }
  return null;
}

/**
 * A loan type is a salary advance when its master name says so ("Salary
 * Advance", "Advance"). Payroll itemises its deduction as "Salary Advance"
 * on the payslip; every other type deducts under "Loan".
 */
export function isSalaryAdvance(loanType: { name: string }): boolean {
  return /advance/i.test(loanType.name);
}
