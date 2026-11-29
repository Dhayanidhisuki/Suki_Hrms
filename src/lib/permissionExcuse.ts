/**
 * Approved permission (short leave) excuses the late-coming / early-going it
 * was granted for.
 *
 * Without this, permission was invisible to the attendance calculation: an
 * employee with an approved hour of morning permission still recorded 60
 * late minutes and was charged LOM for them, and the same held for an
 * approved early departure. Approval changed nothing on the day, which is
 * the opposite of what granting permission means.
 *
 * Only `approved` requests excuse anything. A request still awaiting a
 * decision leaves the LOM standing — it drops to zero the moment it is
 * approved, and a rejected request means the LOM was correct all along.
 *
 * The excuse is capped at the hours actually granted, not the whole day:
 * 1 h of permission against a 2 h late arrival excuses 60 minutes and
 * leaves the other 60 chargeable. Anything else would let a 15-minute
 * request wipe out a three-hour absence.
 */

import { prisma } from './prisma';

/** Map key — one employee, one date. */
function key(employeeId: number, iso: string): string {
  return `${employeeId}|${iso}`;
}

export type PermissionExcuseMap = Map<string, number>;

export type PermissionWindow = { from: number; to: number };

/**
 * The approved requests' times behind a map from getApprovedPermissionMinutes,
 * kept beside it so existing callers of excusedMinutesFor are unchanged. LOM
 * needs them for the no-grace-on-a-permission-day rule (2026-11-29).
 */
const windowsOf = new WeakMap<PermissionExcuseMap, Map<string, PermissionWindow[]>>();

/** Approved permission times (minutes from midnight) for this employee on this date; [] when none. */
export function permissionWindowsFor(map: PermissionExcuseMap, employeeId: number, date: Date | string): PermissionWindow[] {
  const iso = typeof date === 'string' ? date.slice(0, 10) : date.toISOString().slice(0, 10);
  return windowsOf.get(map)?.get(key(employeeId, iso)) ?? [];
}

/** Stored wall-clock times read as minutes from midnight (their UTC digits are the local time). */
const minutesOfDay = (d: Date) => d.getUTCHours() * 60 + d.getUTCMinutes();

/** Minutes excused for this employee on this date; 0 when there are none. */
export function excusedMinutesFor(
  map: PermissionExcuseMap,
  employeeId: number,
  date: Date | string
): number {
  const iso = typeof date === 'string' ? date.slice(0, 10) : date.toISOString().slice(0, 10);
  return map.get(key(employeeId, iso)) ?? 0;
}

/**
 * Approved permission minutes per employee per date across a window. A day's
 * permission typed by HR (DailyAttendance.permissionOverrideMinutes: the daily
 * editor or the bulk upload) replaces the request total for that day, so what
 * HR enters is what payroll, the LOM approval and the payslip take.
 * `employeeIds` empty means "every employee" — used by the screens
 * that list a whole company for a day or a month.
 */
export async function getApprovedPermissionMinutes(
  employeeIds: number[],
  from: Date,
  to: Date // exclusive
): Promise<PermissionExcuseMap> {
  const rows = await prisma.permissionRequest.findMany({
    where: {
      status: 'approved',
      date: { gte: from, lt: to },
      ...(employeeIds.length ? { employeeId: { in: employeeIds } } : {}),
    },
    select: { employeeId: true, date: true, hours: true, fromTime: true, toTime: true },
  });

  const map: PermissionExcuseMap = new Map();
  const windows = new Map<string, PermissionWindow[]>();
  for (const r of rows) {
    // More than one approved request can land on the same day (an hour in
    // the morning, half an hour in the evening) — they add up.
    const k = key(r.employeeId, r.date.toISOString().slice(0, 10));
    map.set(k, (map.get(k) ?? 0) + Math.round(Number(r.hours) * 60));
    if (r.fromTime && r.toTime) windows.set(k, [...(windows.get(k) ?? []), { from: minutesOfDay(r.fromTime), to: minutesOfDay(r.toTime) }]);
  }
  windowsOf.set(map, windows);
  const typed = await prisma.dailyAttendance.findMany({
    where: {
      permissionOverrideMinutes: { not: null },
      date: { gte: from, lt: to },
      ...(employeeIds.length ? { employeeId: { in: employeeIds } } : {}),
    },
    select: { employeeId: true, date: true, permissionOverrideMinutes: true },
  });
  for (const d of typed) map.set(key(d.employeeId, d.date.toISOString().slice(0, 10)), d.permissionOverrideMinutes ?? 0);
  return map;
}
