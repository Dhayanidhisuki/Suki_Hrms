/**
 * Late-in to show, for API routes that list attendance rows: stored (raw)
 * late − the shift grace − approved permission inside the late window.
 * One query for the shifts in play, one for the company's LOM config, one for
 * the approved permission requests on those employee-days; returns a function
 * the route maps its rows through.
 *
 * Grace follows LOM (attendanceCalc.graceFor): the row's shift grace, else the
 * company's "grace minutes exempt", else 0. Permission counts only where its
 * time window overlaps shift start → punch-in (lateShownMinutes), so evening
 * permission for an early exit never hides morning lateness. A row with no
 * shift on record uses the company grace and no permission offset.
 *
 * Display only — DailyAttendance.lateMinutes stays raw for LOM and payroll.
 */

import { prisma } from '@/lib/prisma';
import { graceFor, lateShownMinutes, parseShiftTime } from '@/lib/attendanceCalc';

export interface LateRow {
  employeeId: number;
  date: Date;
  shiftMasterId: number | null | undefined;
}

const dayKey = (employeeId: number, date: Date) => `${employeeId}|${date.toISOString().slice(0, 10)}`;
/** Stored wall-clock times read as minutes from midnight (their UTC digits are the local time). */
const minutesOfDay = (d: Date) => d.getUTCHours() * 60 + d.getUTCMinutes();

export async function loadLateAfterGrace(companyId: number | null, rows: LateRow[]) {
  const shiftIds = [...new Set(rows.map((r) => r.shiftMasterId).filter((x): x is number => typeof x === 'number'))];
  const employeeIds = [...new Set(rows.map((r) => r.employeeId))];
  const times = rows.map((r) => r.date.getTime());
  const from = times.length ? new Date(Math.min(...times)) : null;
  const to = times.length ? new Date(Math.max(...times)) : null;

  const [shifts, lom, permissions] = await Promise.all([
    shiftIds.length
      ? prisma.shiftMaster.findMany({ where: { id: { in: shiftIds } }, select: { id: true, graceMinutes: true, startTime: true } })
      : Promise.resolve([]),
    companyId ? prisma.lomConfig.findUnique({ where: { companyId }, select: { graceMinutesExempt: true } }) : Promise.resolve(null),
    employeeIds.length && from && to
      ? prisma.permissionRequest.findMany({
          where: { status: 'approved', employeeId: { in: employeeIds }, date: { gte: from, lte: to } },
          select: { employeeId: true, date: true, fromTime: true, toTime: true },
        })
      : Promise.resolve([]),
  ]);

  const shiftById = new Map(shifts.map((s) => [s.id, s]));
  const windowsByDay = new Map<string, Array<{ from: number; to: number }>>();
  for (const p of permissions) {
    const k = dayKey(p.employeeId, p.date);
    windowsByDay.set(k, [...(windowsByDay.get(k) ?? []), { from: minutesOfDay(p.fromTime), to: minutesOfDay(p.toTime) }]);
  }

  /** Late-in to show for a row. */
  return (r: LateRow & { lateMinutes: number | null | undefined }) => {
    const shift = r.shiftMasterId != null ? shiftById.get(r.shiftMasterId) : undefined;
    return lateShownMinutes(
      r.lateMinutes,
      graceFor(shift ?? null, lom),
      shift ? parseShiftTime(shift.startTime) : null,
      windowsByDay.get(dayKey(r.employeeId, r.date)) ?? [],
    );
  };
}
