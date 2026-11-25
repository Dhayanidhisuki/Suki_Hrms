/** Days with no attendance record — database side of employedDays.ts. Server only. */

import { prisma } from './prisma';
import { upsertDailyAttendanceWithHistory } from './attendanceHistory';
import { blankDates, employmentSpan, type DayRow, type EmploymentDates } from './employedDays';
import { empId } from './employeeId';
import { cycleDates, type SalaryCycle } from './salaryCycle';
import { buildHolidayLookup, buildWeeklyOffResolver } from './weeklyOff';

export interface BlankDay {
  iso: string;
  status: 'LOP' | 'WeeklyOff' | 'Holiday';
}

export interface EmployeeBlankDays {
  employeeId: number;
  empId: string;
  name: string;
  days: BlankDay[];
  /** How many of `days` are LOP. */
  lop: number;
}

interface LoadedEmployee extends EmploymentDates {
  id: number;
  rows: DayRow[];
}

/** What each blank day becomes: weekly off, holiday, else LOP. */
export async function classifyBlankDays(
  companyId: number,
  cycle: SalaryCycle,
  employees: LoadedEmployee[],
  throughOf: (employeeId: number) => string,
): Promise<Map<number, BlankDay[]>> {
  const dates = cycleDates(cycle);
  const [holidays, weeklyOff] = await Promise.all([
    buildHolidayLookup(companyId, cycle.start, new Date(cycle.endExclusive.getTime() - 1)),
    buildWeeklyOffResolver(companyId, employees.map((e) => e.id)),
  ]);
  return new Map(
    employees.map((e) => [
      e.id,
      blankDates(dates, employmentSpan(e, e.rows), e.rows, throughOf(e.id)).map((iso): BlankDay => ({
        iso,
        status: weeklyOff.isWeeklyOff(e.id, new Date(`${iso}T00:00:00.000Z`)) ? 'WeeklyOff' : holidays.has(iso) ? 'Holiday' : 'LOP',
      })),
    ]),
  );
}

/** Employees with blank days, up to the day `throughOf` gives for each. */
export async function findBlankDays(
  companyId: number,
  cycle: SalaryCycle,
  employeeIds: number[],
  throughOf: (employeeId: number) => string,
): Promise<EmployeeBlankDays[]> {
  if (employeeIds.length === 0) return [];
  const employees = await prisma.employee.findMany({
    // Filtered in code: a long id list would pass SQL Server's parameter limit.
    where: { companyId, deletedAt: null, isActive: true },
    select: {
      id: true,
      employeeCode: true,
      oldEmployeeCode: true,
      firstName: true,
      lastName: true,
      jobInfos: { where: { effectiveTo: null }, take: 1, select: { joinDate: true } },
      exitInterview: { select: { exitDate: true } },
      dailyAttendances: {
        where: { date: { gte: cycle.start, lt: cycle.endExclusive } },
        select: { date: true, status: true, inTime: true, outTime: true },
      },
    },
    orderBy: [{ firstName: 'asc' }],
  });
  const wanted = new Set(employeeIds);
  const list = employees.filter((e) => wanted.has(e.id));
  const byEmp = await classifyBlankDays(
    companyId,
    cycle,
    list.map((e) => ({ id: e.id, joinDate: e.jobInfos[0]?.joinDate, exitDate: e.exitInterview?.exitDate, rows: e.dailyAttendances })),
    throughOf,
  );
  return list
    .map((e) => {
      const days = byEmp.get(e.id) ?? [];
      return {
        employeeId: e.id,
        empId: empId(e),
        name: `${e.firstName} ${e.lastName ?? ''}`.trim(),
        days,
        lop: days.filter((d) => d.status === 'LOP').length,
      };
    })
    .filter((e) => e.days.length > 0);
}

/** Writes the blank days through the history helper, so each insert has its audit trail. */
export async function fillBlankDays(employeeId: number, days: BlankDay[], userId: number | null, changedBySource: string): Promise<void> {
  for (const d of days) {
    await upsertDailyAttendanceWithHistory(
      prisma,
      employeeId,
      new Date(`${d.iso}T00:00:00.000Z`),
      { status: d.status, source: 'SYSTEM_AUTO' },
      { userId, changedBySource },
    );
  }
}
