/**
 * PUT /api/workforce/attendance/daily/[id]
 *
 * Correct an existing attendance row. Unlike the initial POST (upsert),
 * corrections here require a non-empty `remarks` — this is the audit trail
 * for "why did present-days change after the fact", not a silent overwrite.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { checkMonthNotFrozen } from '@/lib/attendanceFreeze';
import { dailyAttendanceSchema } from '@/lib/validations/workforce';

import { upsertDailyAttendanceWithHistory } from '@/lib/attendanceHistory';
import { refreshMonthlySummary, resolveEmployeeShiftConfig, resolveDailyShiftWithOverride } from '@/lib/biometricConversion';
import { computeAttendanceMetrics } from '@/lib/attendanceCalc';
import { workedDayFlags } from '@/lib/weeklyOff';

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const permErr = await checkSpecificPermission(request, 'workforce.attendance.edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { id } = await params;
  const attendanceId = parseInt(id);

  const existing = await prisma.dailyAttendance.findFirst({
    where: { id: attendanceId, employee: { companyId: scope.companyId, deletedAt: null } },
  });
  if (!existing) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  const freezeErr = await checkMonthNotFrozen(existing.employeeId, existing.date);
  if (freezeErr) return freezeErr;

  const body = await request.json().catch(() => null);
  if (!body?.remarks || typeof body.remarks !== 'string' || !body.remarks.trim()) {
    return NextResponse.json({ error: 'remarks is required when correcting attendance' }, { status: 400 });
  }

  const parsed = dailyAttendanceSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Validation failed', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const userId = Number(request.headers.get('x-user-id'));

  // Auto-calculate late/early/OT/working from in/out times + shift master,
  // same as POST. If in/out are provided and a shift is assigned (either in
  // the payload or already on the row), recompute the derived metrics so the
  // stored values stay consistent with the shift's start/end/grace.
  let shiftMasterId = parsed.data.shiftMasterId ?? existing.shiftMasterId ?? null;
  // True while the row's minute metrics are hand-keyed — stays true across
  // saves that don't touch the inputs; a recompute clears it.
  let metricsManual = !!parsed.data.manualMetrics;
  let computed = {
    workingMinutes: parsed.data.workingMinutes ?? 0,
    lateMinutes: parsed.data.lateMinutes ?? 0,
    earlyOutMinutes: parsed.data.earlyOutMinutes ?? 0,
    otMinutesCalculated: parsed.data.otMinutesCalculated ?? 0,
  };

  if (parsed.data.inTime && parsed.data.outTime) {
    // No shift on the row or in the payload — resolve the employee's roster
    // shift for this date (day override > rotation slot > JobInfo fixed
    // shift), the same precedence biometric sync uses, so a manually keyed
    // or corrected row still gets late/early/OT/LOM.
    if (!shiftMasterId) {
      const config = await resolveEmployeeShiftConfig(existing.employeeId);
      shiftMasterId = (await resolveDailyShiftWithOverride(existing.employeeId, existing.date, config)).shiftMasterId;
    }
    // Recompute only when the inputs the metrics derive from changed —
    // identical in/out + shift with different minutes is a deliberate
    // earlier manual correction, and an unrelated re-save (remarks,
    // status) must not clobber it. A manualMetrics flag means HR typed
    // the minute fields now — authoritative either way.
    const inputsChanged =
      shiftMasterId !== existing.shiftMasterId ||
      existing.inTime?.getTime() !== parsed.data.inTime?.getTime() ||
      existing.outTime?.getTime() !== parsed.data.outTime?.getTime();
    metricsManual = !!parsed.data.manualMetrics || (!inputsChanged && existing.metricsManual);
    if (!parsed.data.manualMetrics && inputsChanged) {
      if (shiftMasterId) {
        const sm = await prisma.shiftMaster.findUnique({
          where: { id: shiftMasterId },
          select: { startTime: true, endTime: true, graceMinutes: true },
        });
        if (sm) {
          computed = computeAttendanceMetrics(parsed.data.inTime, parsed.data.outTime, sm);
        }
      } else {
        // No shift anywhere — late/early/OT have no reference, but working
        // minutes (out - in, overnight-aware) still compute.
        const inD = new Date(parsed.data.inTime);
        const outD = new Date(parsed.data.outTime);
        let mins = outD.getUTCHours() * 60 + outD.getUTCMinutes() - (inD.getUTCHours() * 60 + inD.getUTCMinutes());
        if (outD.toISOString().slice(0, 10) !== inD.toISOString().slice(0, 10) || mins < 0) mins += 24 * 60;
        computed.workingMinutes = Math.max(0, mins);
      }
    }
  }

  await upsertDailyAttendanceWithHistory(
    prisma,
    existing.employeeId,
    existing.date,
    {
      shiftMasterId,
      status: parsed.data.status,
      inTime: parsed.data.inTime,
      outTime: parsed.data.outTime,
      workingMinutes: computed.workingMinutes,
      lateMinutes: computed.lateMinutes,
      earlyOutMinutes: computed.earlyOutMinutes,
      otMinutesCalculated: computed.otMinutesCalculated,
      // Same weekly-off / holiday detection as biometric import (see POST).
      ...(await workedDayFlags(scope.companyId, existing.employeeId, existing.date, parsed.data)),
      // Absent keeps the existing override; a sent value replaces it —
      // including null, which clears the override and hands the day's
      // excused minutes back to the approved-request sum.
      permissionOverrideMinutes:
        parsed.data.permissionOverrideMinutes !== undefined
          ? parsed.data.permissionOverrideMinutes
          : existing.permissionOverrideMinutes,
      metricsManual,
      remarks: parsed.data.remarks,
      source: 'manual',
    },
    { userId, changedBySource: 'manual' }
  );

  await refreshMonthlySummary(
    existing.employeeId,
    existing.date.getUTCFullYear(),
    existing.date.getUTCMonth() + 1
  );

  const record = await prisma.dailyAttendance.findUnique({ where: { id: attendanceId } });
  return NextResponse.json(record);
}
