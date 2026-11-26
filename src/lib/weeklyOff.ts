/**
 * Department-wise weekly-off resolution.
 *
 * The admin configures which weekday(s) are off for each department via
 * DepartmentWeeklyOff. Department is a global master, so every lookup here
 * is company-scoped — without companyId, one company's configuration
 * silently applies to every other company's employees.
 *
 * No default (2026-11-26): only the days set for the department are off. A
 * department with nothing set, or an employee with no department, has no
 * weekly off at all — Sunday is a working day unless it is chosen.
 *
 * Callers that iterate employees × days must use buildWeeklyOffResolver —
 * it makes two queries total instead of three per (employee, day).
 */

import { prisma } from './prisma';

export type WeeklyOffResolver = {
  isWeeklyOff(employeeId: number, date: Date): boolean;
};

export async function buildWeeklyOffResolver(companyId: number, employeeIds: number[]): Promise<WeeklyOffResolver> {
  const departmentByEmployee = new Map<number, number | null>();
  const offDaysByDepartment = new Map<number, Set<number>>();

  if (employeeIds.length > 0) {
    const [jobInfos, configs] = await Promise.all([
      prisma.jobInfo.findMany({
        where: { employeeId: { in: employeeIds }, effectiveTo: null },
        select: { employeeId: true, departmentId: true },
      }),
      prisma.departmentWeeklyOff.findMany({
        where: { companyId },
        select: { departmentId: true, weekOffDay: true },
      }),
    ]);
    for (const j of jobInfos) departmentByEmployee.set(j.employeeId, j.departmentId ?? null);
    for (const c of configs) {
      let days = offDaysByDepartment.get(c.departmentId);
      if (!days) offDaysByDepartment.set(c.departmentId, (days = new Set()));
      days.add(c.weekOffDay);
    }
  }

  return {
    isWeeklyOff(employeeId, date) {
      const departmentId = departmentByEmployee.get(employeeId) ?? null;
      const configured = departmentId === null ? undefined : offDaysByDepartment.get(departmentId);
      return !!configured && configured.has(date.getUTCDay());
    },
  };
}

export async function isWeeklyOffForEmployee(companyId: number, employeeId: number, date: Date): Promise<boolean> {
  const resolver = await buildWeeklyOffResolver(companyId, [employeeId]);
  return resolver.isWeeklyOff(employeeId, date);
}

/** Configured weekly-off weekdays (0–6) for a department. Empty = no weekly off. */
export async function getDepartmentWeeklyOffDays(companyId: number, departmentId: number): Promise<number[]> {
  const configs = await prisma.departmentWeeklyOff.findMany({
    where: { companyId, departmentId },
    select: { weekOffDay: true },
  });
  return configs.map((c) => c.weekOffDay);
}

/**
 * Batch form of isHolidayOrYearlyLeave for callers that walk a date range —
 * two queries for the whole range instead of two per day. Keys are
 * "YYYY-MM-DD".
 */
export async function buildHolidayLookup(companyId: number, from: Date, to: Date): Promise<Set<string>> {
  const range = { gte: from, lte: to };
  const [holidays, yearlyLeaves] = await Promise.all([
    prisma.holidayMaster.findMany({ where: { companyId, date: range, isActive: true, deletedAt: null }, select: { date: true } }),
    prisma.yearlyLeaveCalendar.findMany({ where: { companyId, date: range, isActive: true, deletedAt: null }, select: { date: true } }),
  ]);
  const keys = new Set<string>();
  for (const h of holidays) keys.add(h.date.toISOString().slice(0, 10));
  for (const y of yearlyLeaves) keys.add(y.date.toISOString().slice(0, 10));
  return keys;
}

/** True if the date is a declared holiday or a yearly leave calendar entry for the company. */
export async function isHolidayOrYearlyLeave(companyId: number, date: Date): Promise<boolean> {
  const holiday = await prisma.holidayMaster.findFirst({
    where: { companyId, date, isActive: true, deletedAt: null },
    select: { id: true },
  });
  if (holiday) return true;

  const yearlyLeave = await prisma.yearlyLeaveCalendar.findFirst({
    where: { companyId, date, isActive: true, deletedAt: null },
    select: { id: true },
  });
  return yearlyLeave !== null;
}

/**
 * Weekly-off / holiday "worked" flags for a manually keyed or corrected day —
 * the same rule biometric import and mispunch approval use: at least one
 * punch and not Absent. Returned as explicit booleans so a correction (e.g.
 * the day re-marked Absent) also clears a stale flag. Without these flags a
 * hand-entered Sunday never reaches OT approval and can't become comp-off.
 */
export async function workedDayFlags(
  companyId: number,
  employeeId: number,
  date: Date,
  day: { status: string; inTime?: Date | string | null; outTime?: Date | string | null },
): Promise<{ isWeeklyOffWorked: boolean; isHolidayWorked: boolean }> {
  const worked = !!(day.inTime || day.outTime) && day.status !== 'Absent';
  if (!worked) return { isWeeklyOffWorked: false, isHolidayWorked: false };
  const [isWeeklyOffWorked, isHolidayWorked] = await Promise.all([
    isWeeklyOffForEmployee(companyId, employeeId, date),
    isHolidayOrYearlyLeave(companyId, date),
  ]);
  return { isWeeklyOffWorked, isHolidayWorked };
}
