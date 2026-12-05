/**
 * Database side of the absence sandwich (absenceSandwich.ts): which weekly
 * offs / holidays in [from, toExclusive) become LOP because the employee was
 * absent or on LOP on both sides. Used by the monthly summary (pay) and the
 * Monthly Attendance grid (display), so both always agree.
 *
 * Only for a company whose sandwich rule (Masters › Leave Masters › Sandwich)
 * is ALWAYS_LOP — every other company gets an empty result, as before.
 */

import { prisma } from '@/lib/prisma';
import { toSandwichRule } from '@/lib/leave/sandwichRules';
import { buildHolidayLookup, buildWeeklyOffResolver } from '@/lib/weeklyOff';
import { employmentSpan, isEmployedOn, istDay } from '@/lib/employedDays';
import { absenceSandwichDates, slotOf, type SlotDay } from '@/lib/absenceSandwich';

const DAY_MS = 86_400_000;
/** How far past the month to look for the day on each side of an off-day run. */
const LOOK_AROUND_DAYS = 14;

const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Whether the company's sandwich rule also applies to absences. */
export async function absenceSandwichOn(companyId: number): Promise<{ on: boolean; holidaysCount: boolean }> {
  try {
    const rule = toSandwichRule(await prisma.leaveSandwichConfig.findUnique({ where: { companyId } }));
    return { on: rule.mixedTypes === 'ALWAYS_LOP', holidaysCount: rule.holidays === 'LIKE_WEEKLY_OFF' };
  } catch {
    // Table not on this database yet: no sandwich rule at all.
    return { on: false, holidaysCount: false };
  }
}

/**
 * Per employee, the off days (YYYY-MM-DD) in [from, toExclusive) that are LOP
 * under the rule. Employees with none are left out of the map.
 */
export async function loadAbsenceSandwich(
  companyId: number,
  employeeIds: number[],
  from: Date,
  toExclusive: Date,
  now: Date = new Date(),
): Promise<Map<number, Set<string>>> {
  const result = new Map<number, Set<string>>();
  if (employeeIds.length === 0) return result;
  const rule = await absenceSandwichOn(companyId);
  if (!rule.on) return result;

  const wFrom = new Date(from.getTime() - LOOK_AROUND_DAYS * DAY_MS);
  const wTo = new Date(toExclusive.getTime() + LOOK_AROUND_DAYS * DAY_MS);
  const [rows, holidays, weeklyOff, employees] = await Promise.all([
    prisma.dailyAttendance.findMany({
      where: { employeeId: { in: employeeIds }, date: { gte: wFrom, lt: wTo } },
      select: {
        employeeId: true, date: true, status: true, inTime: true, outTime: true,
        workingMinutes: true, source: true, leaveApplicationId: true, leaveDayKind: true,
      },
    }),
    buildHolidayLookup(companyId, wFrom, new Date(wTo.getTime() - 1)),
    buildWeeklyOffResolver(companyId, employeeIds),
    prisma.employee.findMany({
      where: { id: { in: employeeIds } },
      select: {
        id: true,
        jobInfos: { where: { effectiveTo: null }, take: 1, select: { joinDate: true } },
        exitInterview: { select: { exitDate: true } },
      },
    }),
  ]);

  const today = istDay(now);
  const dates: string[] = [];
  for (let t = wFrom.getTime(); t < wTo.getTime(); t += DAY_MS) dates.push(iso(new Date(t)));
  const first = iso(from);
  const lastExcl = iso(toExclusive);

  const rowsByEmp = new Map<number, typeof rows>();
  for (const r of rows) {
    const list = rowsByEmp.get(r.employeeId) ?? [];
    list.push(r);
    rowsByEmp.set(r.employeeId, list);
  }

  for (const e of employees) {
    const own = rowsByEmp.get(e.id) ?? [];
    const byDay = new Map(own.map((r) => [iso(r.date), r]));
    const span = employmentSpan({ joinDate: e.jobInfos[0]?.joinDate, exitDate: e.exitInterview?.exitDate }, own);
    const days: SlotDay[] = dates.map((d) => {
      const holiday = holidays.has(d);
      return {
        date: d,
        holiday,
        slot: slotOf(byDay.get(d), {
          holiday,
          weeklyOff: weeklyOff.isWeeklyOff(e.id, new Date(`${d}T00:00:00.000Z`)),
          past: d < today,
          today: d === today,
          employed: isEmployedOn(d, span),
        }),
      };
    });
    const lop = absenceSandwichDates(days, rule.holidaysCount).filter((d) => d >= first && d < lastExcl);
    if (lop.length) result.set(e.id, new Set(lop));
  }
  return result;
}
