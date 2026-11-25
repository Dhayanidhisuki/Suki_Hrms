/**
 * Corner flags for a list of attendance rows (attendanceDayMarks.ts): one query
 * each for the shifts in play, the company LOM grace and the approved
 * permission requests on those employee-days. Returns a function the route maps
 * its rows through.
 */

import { prisma } from '@/lib/prisma';
import { graceFor } from '@/lib/attendanceCalc';
import { dayMarks, type PermissionWindow } from '@/lib/attendanceDayMarks';

export interface MarkRow {
  employeeId: number;
  date: Date;
  shiftMasterId: number | null;
  lateMinutes: number;
  earlyOutMinutes: number;
  inTime: Date | null;
}

const dayKey = (employeeId: number, date: Date) => `${employeeId}|${date.toISOString().slice(0, 10)}`;
/** Stored wall-clock times read as minutes from midnight (their UTC digits are the local time). */
const minutesOfDay = (d: Date) => d.getUTCHours() * 60 + d.getUTCMinutes();

export async function loadDayMarks(companyId: number, rows: MarkRow[], from: Date, toExclusive: Date) {
  const shiftIds = [...new Set(rows.map((r) => r.shiftMasterId).filter((x): x is number => x != null))];
  const [shifts, lom, permissions] = await Promise.all([
    shiftIds.length
      ? prisma.shiftMaster.findMany({ where: { id: { in: shiftIds } }, select: { id: true, startTime: true, endTime: true, graceMinutes: true } })
      : Promise.resolve([]),
    prisma.lomConfig.findUnique({ where: { companyId }, select: { graceMinutesExempt: true } }),
    prisma.permissionRequest.findMany({
      where: { status: 'approved', employee: { companyId }, date: { gte: from, lt: toExclusive } },
      select: { employeeId: true, date: true, fromTime: true, toTime: true },
    }),
  ]);

  const shiftById = new Map(shifts.map((s) => [s.id, s]));
  const byDay = new Map<string, PermissionWindow[]>();
  for (const p of permissions) {
    const k = dayKey(p.employeeId, p.date);
    byDay.set(k, [...(byDay.get(k) ?? []), { from: minutesOfDay(p.fromTime), to: minutesOfDay(p.toTime) }]);
  }

  return (r: MarkRow) => {
    const shift = (r.shiftMasterId != null ? shiftById.get(r.shiftMasterId) : undefined) ?? null;
    return dayMarks({
      lateMinutes: r.lateMinutes,
      earlyOutMinutes: r.earlyOutMinutes,
      inTime: r.inTime,
      shift,
      graceMinutes: graceFor(shift, lom),
      permissions: byDay.get(dayKey(r.employeeId, r.date)) ?? [],
    });
  };
}
