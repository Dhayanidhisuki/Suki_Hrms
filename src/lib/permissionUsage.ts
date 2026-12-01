/**
 * Permission actually used, worked out from the day's punches. (Until
 * 2026-12-01 the unused part went back to the monthly allowance — option B,
 * agreed 2026-11-12. It no longer does; see effectivePermissionHours below.)
 *
 * An approved request holds its applied hours until the day's punches show
 * what was needed. Then PermissionRequest.usedHours is set:
 *
 *   - MORNING permission (starts at or before shift start + grace): covers
 *     lateness. Used = the late minutes, NO grace (rule 2026-11-29), up to
 *     the applied minutes. 09:30–10:00 on a 09:30 shift (grace 10): in 10:00
 *     → 30 used, 0 back; in 09:50 → 20 used, 10 back; in 09:28 → 0 used,
 *     30 back; in 10:15 → 30 used (LOM 15).
 *   - EVENING permission (runs to the shift end or later): covers an early
 *     exit. Used = the early-out minutes, up to the applied minutes; settled
 *     only once the out-punch exists. 17:30–18:30, out 18:00 → 30 used, 30 back.
 *   - MID-DAY permission (neither): punches can't show it → used in full.
 *
 * Several requests on one day share the lateness / early exit in time order,
 * so the same minutes are never counted twice. No in-punch (absent, or the
 * day hasn't started) → nothing is settled and the applied hours stand.
 * Re-run whenever the day's attendance changes, so a corrected punch
 * re-settles. Pending / rejected requests are never touched.
 *
 * Every allowance total uses effectivePermissionHours().
 *
 * 2026-12-01: the user asked for permission to be deducted IN FULL — "if I
 * apply permission it should deduct full permission, no remaining". So the
 * allowance now always counts the applied hours; usedHours is still settled
 * and stored (it records what the punches showed) but no longer handed back.
 */

import type { Prisma, PrismaClient } from '@prisma/client';
import { graceFor, parseShiftTime } from './attendanceCalc';

type Db = PrismaClient | Prisma.TransactionClient;

/** Hours that count against the monthly allowance: always the full applied hours (nothing given back). */
export function effectivePermissionHours(r: { hours: unknown; usedHours?: unknown | null }): number {
  return Number(r.hours);
}

export interface PermissionWindow {
  id: number;
  from: number; // minutes from midnight
  to: number;
  appliedMinutes: number;
}

/**
 * Used minutes per request for one day — pure, for tests. Returns null for a
 * request that can't be settled yet (evening permission without an out-punch).
 */
export function computePermissionUsage(input: {
  shiftStart: number;
  shiftEnd: number;
  graceMinutes: number;
  hasIn: boolean;
  hasOut: boolean;
  lateMinutes: number;
  earlyOutMinutes: number;
  windows: PermissionWindow[];
}): Map<number, number | null> {
  const out = new Map<number, number | null>();
  if (!input.hasIn) return out; // nothing to judge by yet
  const grace = Math.max(0, input.graceMinutes || 0);
  // No grace on a permission day (2026-11-29): a morning permission covers the
  // lateness from the first minute. Grace only decides what counts as morning.
  let lateLeft = Math.max(0, input.lateMinutes || 0);
  let earlyLeft = Math.max(0, input.earlyOutMinutes || 0);

  // The day's requests share the lateness / early exit in time order.
  for (const w of [...input.windows].sort((a, b) => a.from - b.from)) {
    const to = w.to < w.from ? w.to + 1440 : w.to;
    const morning = w.from <= input.shiftStart + grace;
    const evening = to >= input.shiftEnd;
    let used: number;
    if (morning) {
      used = Math.min(w.appliedMinutes, lateLeft);
      lateLeft -= used;
    } else if (evening) {
      if (!input.hasOut) { out.set(w.id, null); continue; }
      used = Math.min(w.appliedMinutes, earlyLeft);
      earlyLeft -= used;
    } else {
      used = w.appliedMinutes;
    }
    out.set(w.id, used);
  }
  return out;
}

const minutesOfDay = (d: Date) => d.getUTCHours() * 60 + d.getUTCMinutes();
const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Settles the approved permission requests of one employee-day against that
 * day's attendance. Safe to call any time; never throws to the caller's flow
 * (the attendance write must not fail because of this).
 */
export async function settlePermissionUsage(db: Db, employeeId: number, date: Date): Promise<void> {
  try {
    const requests = await db.permissionRequest.findMany({
      where: { employeeId, date, status: 'approved' },
      select: { id: true, fromTime: true, toTime: true, hours: true, usedHours: true },
    });
    if (!requests.length) return;
    const day = await db.dailyAttendance.findUnique({
      where: { employeeId_date: { employeeId, date } },
      select: {
        inTime: true, outTime: true, lateMinutes: true, earlyOutMinutes: true,
        shiftMaster: { select: { startTime: true, endTime: true, graceMinutes: true } },
        employee: { select: { companyId: true } },
      },
    });
    if (!day?.inTime || !day.shiftMaster) return;
    const lom = await db.lomConfig.findUnique({ where: { companyId: day.employee.companyId }, select: { graceMinutesExempt: true } });
    const shiftStart = parseShiftTime(day.shiftMaster.startTime);
    let shiftEnd = parseShiftTime(day.shiftMaster.endTime);
    if (shiftEnd <= shiftStart) shiftEnd += 1440;

    const usage = computePermissionUsage({
      shiftStart,
      shiftEnd,
      graceMinutes: graceFor(day.shiftMaster, lom),
      hasIn: true,
      hasOut: !!day.outTime,
      lateMinutes: day.lateMinutes,
      earlyOutMinutes: day.earlyOutMinutes,
      windows: requests.map((r) => ({
        id: r.id,
        from: minutesOfDay(r.fromTime),
        to: minutesOfDay(r.toTime),
        appliedMinutes: Math.round(Number(r.hours) * 60),
      })),
    });

    for (const r of requests) {
      const minutes = usage.get(r.id);
      if (minutes === undefined || minutes === null) continue;
      const usedHours = round2(minutes / 60);
      if (r.usedHours != null && Number(r.usedHours) === usedHours) continue;
      await db.permissionRequest.update({ where: { id: r.id }, data: { usedHours, usageSettledAt: new Date() } });
    }
  } catch (err) {
    // Missing column on a database without the migration, or anything else: leave the applied hours standing.
    console.error('[permission-usage] settle failed', employeeId, date.toISOString().slice(0, 10), err instanceof Error ? err.message : err);
  }
}
