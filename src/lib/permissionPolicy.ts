/**
 * The company's monthly permission (short-leave) allowance.
 *
 * The pool is set per company and spent in whatever splits the employee
 * chooses — 30 minutes one day, an hour the next — so four different call
 * sites need the same number: the ESS balance, the approval check that sets
 * exceedsAllowance, and the payroll pass that converts the excess to LOP.
 * Each previously carried its own `?? 2`, which meant a company with no row
 * could in principle have been told one figure on screen and paid against
 * another, and changing the default meant finding every literal.
 */

import { prisma } from './prisma';
import { effectivePermissionHours } from './permissionUsage';

/** Used only when a company has no PermissionPolicy row of its own. */
export const DEFAULT_FREE_HOURS_PER_MONTH = 2;

export async function getFreeHoursPerMonth(companyId: number): Promise<number> {
  const policy = await prisma.permissionPolicy.findUnique({
    where: { companyId },
    select: { freeHoursPerMonth: true },
  });
  return policy ? Number(policy.freeHoursPerMonth) : DEFAULT_FREE_HOURS_PER_MONTH;
}

/** Same value for a path that starts from an employee rather than a company. */
export async function getFreeHoursPerMonthForEmployee(employeeId: number): Promise<number> {
  const employee = await prisma.employee.findUnique({
    where: { id: employeeId },
    select: { companyId: true },
  });
  return employee ? getFreeHoursPerMonth(employee.companyId) : DEFAULT_FREE_HOURS_PER_MONTH;
}

/** Statuses whose hours already count against the month's allowance. */
export const PERMISSION_CLAIMED_STATUSES = ['pending_manager', 'pending_hr', 'approved'] as const;

export interface PermissionHeadroom {
  freeHoursPerMonth: number;
  usedHours: number;
  remainingHours: number;
}

/**
 * What is left of the employee's monthly allowance in the month of `date`.
 * Anything not yet rejected counts (a pending request has already claimed its
 * hours); a settled approved request counts only what was used. `excludeId`
 * leaves one request out — the one being edited at approval.
 */
export async function getPermissionHeadroom(employeeId: number, date: Date, excludeId?: number): Promise<PermissionHeadroom> {
  const monthStart = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
  const monthEnd = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1));
  const [freeHoursPerMonth, claimed] = await Promise.all([
    getFreeHoursPerMonthForEmployee(employeeId),
    prisma.permissionRequest.findMany({
      where: {
        employeeId,
        date: { gte: monthStart, lt: monthEnd },
        status: { in: [...PERMISSION_CLAIMED_STATUSES] },
        ...(excludeId != null ? { id: { not: excludeId } } : {}),
      },
      select: { hours: true, usedHours: true },
    }),
  ]);
  const used = claimed.reduce((sum, r) => sum + effectivePermissionHours(r), 0);
  return {
    freeHoursPerMonth,
    usedHours: Math.round(used * 100) / 100,
    remainingHours: Math.round(Math.max(0, freeHoursPerMonth - used) * 100) / 100,
  };
}

/** The refusal shown when a request would take the month past the allowance. */
export function overAllowanceMessage(h: PermissionHeadroom, requestedHours: number, date: Date): string {
  return h.remainingHours === 0
    ? `Monthly permission allowance of ${h.freeHoursPerMonth} h is already used up for ${date.toISOString().slice(0, 7)} — this request cannot be applied.`
    : `Only ${h.remainingHours} h of the ${h.freeHoursPerMonth} h monthly permission allowance is left — this request of ${requestedHours} h cannot be applied.`;
}

/**
 * Employee Master > Job Profile > "Permission Request Allowed". Off (the
 * default) means the employee cannot raise permission requests from ESS at
 * all; HR flips it on per employee. Read from the current job record.
 */
export async function isPermissionRequestAllowed(employeeId: number): Promise<boolean> {
  const current = await prisma.jobInfo.findFirst({
    where: { employeeId, effectiveTo: null },
    orderBy: { effectiveFrom: 'desc' },
    select: { permissionRequestAllowed: true },
  });
  return current?.permissionRequestAllowed ?? false;
}
