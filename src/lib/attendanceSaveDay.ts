/**
 * Saves one employee's attendance for one date — the core of
 * POST /api/workforce/attendance/daily, shared with the bulk route
 * (src/app/api/workforce/attendance/bulk/route.ts) since 2026-11-18.
 *
 * Callers do the request-level checks first (permission, employee in the
 * company, month not frozen, no linked full-day leave). This then:
 *   - resolves the shift (payload > existing row > roster: day override >
 *     rotation slot > JobInfo fixed shift) when in and out are both given;
 *   - recomputes working / late / early / OT minutes from in/out + shift,
 *     unless HR keyed the minutes by hand (manualMetrics) or the inputs did
 *     not change since a manual correction;
 *   - flags a day worked on a weekly off / holiday (OT, comp-off);
 *   - upserts the row with history, as source 'manual' — so a later device
 *     or app sync never overwrites it (isProtectedFromDeviceOverwrite);
 *   - refreshes the monthly summary, unless the caller batches that itself.
 */

import { prisma } from '@/lib/prisma';
import { upsertDailyAttendanceWithHistory } from '@/lib/attendanceHistory';
import { refreshSummaryForDate, resolveEmployeeShiftConfig, resolveDailyShiftWithOverride } from '@/lib/biometricConversion';
import { computeAttendanceMetrics } from '@/lib/attendanceCalc';
import { workedDayFlags } from '@/lib/weeklyOff';
import type { dailyAttendanceSchema } from '@/lib/validations/workforce';
import type { z } from 'zod';

export type SaveDayInput = z.infer<typeof dailyAttendanceSchema>;

export async function saveAttendanceDay(
  companyId: number,
  userId: number | null,
  input: SaveDayInput,
  /** manualOtMinutes: OT typed in the bulk upload — the other minutes stay calculated. */
  opts: { refreshSummary?: boolean; manualOtMinutes?: number } = {},
) {
  // manualMetrics is a save-behavior flag, not a column — strip it from the
  // payload before it can land in `dataToSave`.
  const { employeeId, date, manualMetrics, ...rest } = input;

  // Auto-calculate late/early/OT/working from in/out times + assigned shift
  // master, so manual entry doesn't require HR to compute these by hand.
  let shiftMasterId = rest.shiftMasterId ?? null;
  // True while the row's minute metrics are hand-keyed rather than computed.
  // Stays true across saves that don't touch the inputs; a recompute clears it.
  let metricsManual = !!manualMetrics;
  let computed = {
    workingMinutes: rest.workingMinutes ?? 0,
    lateMinutes: rest.lateMinutes ?? 0,
    earlyOutMinutes: rest.earlyOutMinutes ?? 0,
    otMinutesCalculated: rest.otMinutesCalculated ?? 0,
  };

  if (rest.inTime && rest.outTime) {
    const existing = await prisma.dailyAttendance.findUnique({
      where: { employeeId_date: { employeeId, date } },
      select: { shiftMasterId: true, inTime: true, outTime: true, metricsManual: true },
    });
    // If no shiftMasterId in payload, check the existing row
    if (!shiftMasterId) {
      shiftMasterId = existing?.shiftMasterId ?? null;
    }
    // Still none? The day's roster shift (day override > rotation slot >
    // JobInfo fixed shift) is the same one biometric sync stamps — a
    // manually keyed row gets late/early/OT/LOM calculated too.
    if (!shiftMasterId) {
      const config = await resolveEmployeeShiftConfig(employeeId);
      shiftMasterId = (await resolveDailyShiftWithOverride(employeeId, date, config)).shiftMasterId;
    }
    // Recompute only when the inputs the metrics derive from actually
    // changed. Identical in/out + shift with different minutes means a
    // deliberate manual correction from an earlier save — re-saving the row
    // for an unrelated edit (remarks, status) must not clobber it.
    const inputsChanged =
      !existing ||
      shiftMasterId !== existing.shiftMasterId ||
      existing.inTime?.getTime() !== new Date(rest.inTime).getTime() ||
      existing.outTime?.getTime() !== new Date(rest.outTime).getTime();
    metricsManual = !!manualMetrics || (!inputsChanged && (existing?.metricsManual ?? false));
    // Skip the auto-calc entirely when HR flagged the minute fields as
    // manual overrides — the submitted values are authoritative then.
    if (!manualMetrics && inputsChanged) {
      if (shiftMasterId) {
        const sm = await prisma.shiftMaster.findUnique({
          where: { id: shiftMasterId },
          select: { startTime: true, endTime: true, graceMinutes: true },
        });
        if (sm) {
          computed = computeAttendanceMetrics(rest.inTime, rest.outTime, sm);
        }
      } else {
        // No shift anywhere — late/early/OT have no reference, but working
        // minutes (out - in, overnight-aware) still compute.
        const inD = new Date(rest.inTime);
        const outD = new Date(rest.outTime);
        let mins = outD.getUTCHours() * 60 + outD.getUTCMinutes() - (inD.getUTCHours() * 60 + inD.getUTCMinutes());
        if (outD.toISOString().slice(0, 10) !== inD.toISOString().slice(0, 10) || mins < 0) mins += 24 * 60;
        computed.workingMinutes = Math.max(0, mins);
      }
    }
  }

  if (opts.manualOtMinutes !== undefined) {
    computed = { ...computed, otMinutesCalculated: opts.manualOtMinutes };
    metricsManual = true;
  }

  const dataToSave = {
    ...rest,
    shiftMasterId,
    metricsManual,
    workingMinutes: computed.workingMinutes,
    lateMinutes: computed.lateMinutes,
    earlyOutMinutes: computed.earlyOutMinutes,
    otMinutesCalculated: computed.otMinutesCalculated,
    // Same weekly-off / holiday detection as biometric import, so a day worked
    // on an off day reaches OT approval and can be settled as comp-off.
    ...(await workedDayFlags(companyId, employeeId, date, rest)),
  };

  // Snapshots the superseded values into DailyAttendanceHistory when this
  // corrects an existing day, so a correction never loses what was there
  // before (and neither does a later biometric import overwriting this).
  const { outcome } = await upsertDailyAttendanceWithHistory(prisma, employeeId, date, dataToSave, {
    userId,
    changedBySource: 'manual',
  });

  if (opts.refreshSummary !== false) {
    // Keep MonthlyAttendanceSummary in sync with the upserted daily row
    const attDate = new Date(date);
    await refreshSummaryForDate(employeeId, attDate);
  }
  return { outcome };
}
