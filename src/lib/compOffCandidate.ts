/**
 * Comp-off candidates — weekly-off / holiday work by an employee who is NOT
 * overtime-eligible.
 *
 * Overtime and comp-off are mutually exclusive per employee
 * (JobInfo.overtimeAllowed): eligible employees are paid overtime, everyone
 * else is compensated with a day off. But comp-off is only ever credited when
 * HR settles an OT-approval record as COMP_OFF, and the attendance calculation
 * never accrues overtime for an ineligible employee — so those employees had
 * no record to settle and could never earn comp-off.
 *
 * A day that qualifies here is queued for the same OT approval (manager, then
 * HR) with 0 overtime minutes. HR can only settle it as comp-off; nothing is
 * paid. Qualifying uses Masters > Comp-Off Policy: minimum hours worked and
 * which day types count. Approval is always required (policy.requiresApproval
 * and autoCreditOnApproval are not applied here).
 *
 * Approved permission on the day counts toward the minimum hours (2026-11-30,
 * Suki): worked time + applied permission hours. The permission is still
 * deducted from the monthly allowance as usual.
 */

import type { Prisma, PrismaClient } from '@prisma/client';

type Db = PrismaClient | Prisma.TransactionClient;

/** Same defaults as the Comp-Off Policy master when a company has no row yet. */
export const DEFAULT_MIN_QUALIFYING_HOURS = 4;
export const DEFAULT_QUALIFYING_DAY_TYPES = 'WEEKLY_OFF,HOLIDAY';

export interface CompOffPolicyLite {
  isActive: boolean;
  minQualifyingHours: number;
  qualifyingDayTypes: string;
}

export interface DayFacts {
  status: string;
  workingMinutes: number;
  isWeeklyOffWorked: boolean;
  isHolidayWorked: boolean;
  /** Approved permission minutes on the day — added to workingMinutes for the minimum-hours check. */
  permissionMinutes?: number;
}

/** The pure rule: does this worked day earn a comp-off under the policy? */
export function qualifiesForCompOff(policy: CompOffPolicyLite | null, day: DayFacts): boolean {
  if (policy && !policy.isActive) return false;
  if (day.status === 'Absent' || day.status === 'MissingPunch') return false;
  const types = (policy?.qualifyingDayTypes ?? DEFAULT_QUALIFYING_DAY_TYPES)
    .split(',')
    .map((t) => t.trim().toUpperCase())
    .filter(Boolean);
  const dayCounts = (types.includes('WEEKLY_OFF') && day.isWeeklyOffWorked) || (types.includes('HOLIDAY') && day.isHolidayWorked);
  if (!dayCounts) return false;
  const minHours = policy?.minQualifyingHours ?? DEFAULT_MIN_QUALIFYING_HOURS;
  return day.workingMinutes + (day.permissionMinutes ?? 0) >= minHours * 60;
}

/** Approved permission on one day, in minutes (applied hours, not the used part). */
export async function approvedPermissionMinutes(db: Db, employeeId: number, date: Date): Promise<number> {
  const rows = await db.permissionRequest.findMany({ where: { employeeId, date, status: 'approved' }, select: { hours: true } });
  return Math.round(rows.reduce((sum, r) => sum + Number(r.hours), 0) * 60);
}

/**
 * Whether the day is a comp-off candidate for this employee, and whether the
 * employee is OT-eligible at all (eligible employees are never candidates).
 * With `date`, approved permission that day counts toward the minimum hours.
 */
export async function compOffCandidateFor(db: Db, employeeId: number, day: DayFacts, date?: Date): Promise<{ otEligible: boolean; candidate: boolean }> {
  const job = await db.jobInfo.findFirst({ where: { employeeId, effectiveTo: null }, select: { overtimeAllowed: true } });
  if (job?.overtimeAllowed) return { otEligible: true, candidate: false };
  const employee = await db.employee.findUnique({ where: { id: employeeId }, select: { companyId: true } });
  if (!employee) return { otEligible: false, candidate: false };
  const policy = await db.compOffPolicy.findUnique({
    where: { companyId: employee.companyId },
    select: { isActive: true, minQualifyingHours: true, qualifyingDayTypes: true },
  });
  const permissionMinutes = date && day.permissionMinutes === undefined ? await approvedPermissionMinutes(db, employeeId, date) : day.permissionMinutes;
  return { otEligible: false, candidate: qualifiesForCompOff(policy, { ...day, permissionMinutes }) };
}
