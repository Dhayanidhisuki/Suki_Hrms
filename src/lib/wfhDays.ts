/**
 * Which employee-days are covered by an approved Work From Home request.
 *
 * Approving WFH writes the day as 'Present' (WFH is not one of the
 * client-confirmed attendance statuses), so attendance screens cannot tell a
 * WFH day from an office day on their own. The daily and monthly attendance
 * APIs use this to add a read-only `wfh` flag per day; nothing is written,
 * and payroll keeps reading the day as Present.
 */

import { prisma } from '@/lib/prisma';

export type WfhDaySet = Set<string>;

const key = (employeeId: number, iso: string) => `${employeeId}|${iso}`;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * One query for every approved WFH request of these employees that overlaps
 * [from, to). Returns the covered "employeeId|YYYY-MM-DD" days inside the
 * window. An empty `employeeIds` returns an empty set (never "everyone").
 */
export async function getApprovedWfhDays(employeeIds: number[], from: Date, to: Date): Promise<WfhDaySet> {
  const days: WfhDaySet = new Set();
  if (employeeIds.length === 0) return days;

  const rows = await prisma.wfhRequest.findMany({
    where: {
      status: 'approved',
      employeeId: { in: employeeIds },
      fromDate: { lt: to },
      toDate: { gte: from },
    },
    select: { employeeId: true, fromDate: true, toDate: true },
  });

  for (const r of rows) {
    const start = Math.max(r.fromDate.getTime(), from.getTime());
    const end = Math.min(r.toDate.getTime(), to.getTime() - DAY_MS);
    for (let t = start; t <= end; t += DAY_MS) days.add(key(r.employeeId, new Date(t).toISOString().slice(0, 10)));
  }
  return days;
}

export function isWfhDay(days: WfhDaySet, employeeId: number, date: Date | string): boolean {
  const iso = typeof date === 'string' ? date.slice(0, 10) : date.toISOString().slice(0, 10);
  return days.has(key(employeeId, iso));
}
