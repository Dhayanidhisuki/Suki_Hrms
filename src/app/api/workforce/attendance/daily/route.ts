/**
 * GET  /api/workforce/attendance/daily?date=YYYY-MM-DD[&employeeId=]
 *      — one date's attendance across employees, or one employee's attendance
 *        on that date. Company-scoped.
 * POST /api/workforce/attendance/daily
 *      — mark/correct one employee's attendance for one date (upsert on the
 *        unique [employeeId, date] pair — re-marking the same day corrects it
 *        rather than erroring).
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId, findEmployeeInCompany } from '@/lib/companyScope';
import { checkMonthNotFrozen } from '@/lib/attendanceFreeze';
import { findLinkedLeaveDates, linkedLeaveMessage } from '@/lib/leave/leaveDays';

import { upsertDailyAttendanceWithHistory } from '@/lib/attendanceHistory';
import { refreshMonthlySummary, resolveEmployeeShiftConfig, resolveDailyShiftWithOverride } from '@/lib/biometricConversion';
import { dailyAttendanceSchema } from '@/lib/validations/workforce';
import { computeLomMinutes, computeOtPayableMinutes, computeAttendanceMetrics, parseShiftTime, earlyInCreditMinutes } from '@/lib/attendanceCalc';
import { loadLateAfterGrace } from '@/lib/lateGrace';
import { getApprovedPermissionMinutes, excusedMinutesFor } from '@/lib/permissionExcuse';
import { buildWeeklyOffResolver, buildHolidayLookup, workedDayFlags } from '@/lib/weeklyOff';
import { istWallClock, utcMidnight } from '@/lib/attendancePunch';
import { sourceResolver, sourceTags } from '@/lib/attendanceSourceGroups';

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'workforce.attendance.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { searchParams } = new URL(request.url);
  const dateParam = searchParams.get('date');
  const employeeIdParam = searchParams.get('employeeId');

  if (!dateParam) {
    return NextResponse.json({ error: 'date is required (YYYY-MM-DD)' }, { status: 400 });
  }
  const date = new Date(dateParam);
  if (Number.isNaN(date.getTime())) {
    return NextResponse.json({ error: 'Invalid date' }, { status: 400 });
  }

  // Every active employee shows up for the date, not just the ones a sync
  // happened to write a row for — otherwise someone with zero punch data
  // (unmatched device id, no leave applied, feed outage, etc.) silently
  // vanishes from the list instead of reading as "no record".
  const employees = await prisma.employee.findMany({
    where: {
      companyId: scope.companyId,
      deletedAt: null,
      isActive: true,
      ...(employeeIdParam ? { id: Number(employeeIdParam) } : {}),
    },
    select: { id: true, employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true },
    orderBy: { id: 'asc' },
  });

  const existing = await prisma.dailyAttendance.findMany({
    where: { date, employeeId: { in: employees.map((e) => e.id) } },
    include: {
      shiftMaster: { select: { id: true, code: true, name: true, startTime: true, endTime: true, graceMinutes: true } },
    },
  });
  const byEmployeeId = new Map(existing.map((r) => [r.employeeId, r]));

  // No punch at all on a working day up to today reads as Absent. A weekly off or holiday keeps its own label,
  // and a future date stays "No record". Display only — nothing is written here.
  const missingIds = employees.filter((e) => !byEmployeeId.has(e.id)).map((e) => e.id);
  const [weeklyOff, holidays] = missingIds.length
    ? await Promise.all([buildWeeklyOffResolver(scope.companyId, missingIds), buildHolidayLookup(scope.companyId, date, date)])
    : [null, new Set<string>()];
  const isFuture = date.getTime() > utcMidnight(istWallClock()).getTime();
  const noPunchStatus = (employeeId: number) => {
    if (isFuture) return 'NoRecord';
    if (holidays.has(date.toISOString().slice(0, 10))) return 'Holiday';
    if (weeklyOff?.isWeeklyOff(employeeId, date)) return 'WeeklyOff';
    return 'Absent';
  };

  const records = employees.map((emp) => {
    const r = byEmployeeId.get(emp.id);
    if (r) return { ...r, employee: emp };
    // Synthetic placeholder — never written to the DB, just fills the gap so
    // the row renders as "No record" instead of being silently absent from
    // the list. Negative id keeps it distinguishable from (and never
    // colliding with) a real DailyAttendance row for PUT/selection purposes.
    return {
      id: -emp.id,
      employeeId: emp.id,
      date,
      status: noPunchStatus(emp.id),
      inTime: null,
      outTime: null,
      workingMinutes: 0,
      lateMinutes: 0,
      earlyOutMinutes: 0,
      otMinutesCalculated: 0,
      permissionOverrideMinutes: null,
      metricsManual: false,
      remarks: null,
      inSource: null,
      outSource: null,
      shiftMasterId: null,
      inLatitude: null,
      inLongitude: null,
      outLatitude: null,
      outLongitude: null,
      employee: emp,
      shiftMaster: null as { id: number; code: string; name: string; startTime: string; endTime: string; graceMinutes: number } | null,
    };
  });

  // Rows whose DailyAttendance carries no shiftMasterId would never get
  // late/early/OT/LOM calculated ("some days it doesn't calculate"). Resolve
  // the employee's roster shift for the date — the same precedence the
  // biometric conversion uses (day override > rotation slot > JobInfo fixed
  // shift) — and attach it so the table, the edit modal's live recalc and
  // the LOM grace all see the real shift. Batched: three queries total,
  // regardless of headcount.
  const noShiftIds = employees.filter((e) => !byEmployeeId.get(e.id)?.shiftMasterId).map((e) => e.id);
  if (noShiftIds.length > 0) {
    const [jobInfos, overrides] = await Promise.all([
      prisma.jobInfo.findMany({
        where: { employeeId: { in: noShiftIds }, effectiveTo: null },
        select: { employeeId: true, shiftAssignmentType: true, shiftMasterId: true, shiftRotationPlanId: true },
      }),
      prisma.shiftAssignmentOverride.findMany({
        where: { employeeId: { in: noShiftIds }, date },
        include: { shiftMaster: true },
      }),
    ]);
    const planIds = [...new Set(jobInfos.filter((j) => j.shiftAssignmentType === 'ROTATIONAL' && j.shiftRotationPlanId).map((j) => j.shiftRotationPlanId!))];
    const generalIds = [...new Set(jobInfos.map((j) => j.shiftMasterId).filter((x): x is number => !!x))];
    const [plans, generalMasters] = await Promise.all([
      planIds.length
        ? prisma.shiftRotationPlan.findMany({
            where: { id: { in: planIds } },
            include: { slots: { orderBy: { sequenceOrder: 'asc' }, include: { shiftMaster: true } } },
          })
        : Promise.resolve([]),
      generalIds.length ? prisma.shiftMaster.findMany({ where: { id: { in: generalIds } } }) : Promise.resolve([]),
    ]);
    const jobByEmp = new Map(jobInfos.map((j) => [j.employeeId, j]));
    const overrideByEmp = new Map(overrides.map((o) => [o.employeeId, o]));
    const masterById = new Map<number, { id: number; code: string; name: string; startTime: string; endTime: string; graceMinutes: number }>();
    for (const m of generalMasters) masterById.set(m.id, m);
    for (const p of plans) for (const s of p.slots) masterById.set(s.shiftMaster.id, s.shiftMaster);
    for (const o of overrides) masterById.set(o.shiftMaster.id, o.shiftMaster);

    const resolveShiftFor = (employeeId: number) => {
      const o = overrideByEmp.get(employeeId);
      if (o) return o.shiftMaster;
      const j = jobByEmp.get(employeeId);
      if (!j) return null;
      if (j.shiftAssignmentType === 'ROTATIONAL' && j.shiftRotationPlanId) {
        const plan = plans.find((p) => p.id === j.shiftRotationPlanId);
        if (plan && plan.slots.length > 0) {
          // Same weekly-cycle math as resolveDailyShift in biometricConversion.
          const weeks = Math.floor((date.getTime() - plan.anchorDate.getTime()) / (7 * 24 * 60 * 60 * 1000));
          const idx = ((weeks % plan.slots.length) + plan.slots.length) % plan.slots.length;
          return plan.slots[idx].shiftMaster;
        }
      }
      return j.shiftMasterId ? masterById.get(j.shiftMasterId) ?? null : null;
    };

    for (const r of records) {
      if (!r.shiftMaster) r.shiftMaster = resolveShiftFor(r.employeeId);
    }
  }

  // Load OT plan + LOM config so the API can return computed LOM (after shift
  // grace) and OT payable (after threshold) for each row — matching payroll.
  const [otPlan, lomConfig, permissionExcused] = await Promise.all([
    prisma.oTPlan.findFirst({ where: { isActive: true, deletedAt: null } }),
    prisma.lomConfig.findUnique({ where: { companyId: scope.companyId } }),
    // Approved permission on this date excuses that much late/early time.
    getApprovedPermissionMinutes(
      employees.map((e) => e.id),
      date,
      new Date(date.getTime() + 24 * 60 * 60 * 1000)
    ),
  ]);

  // OT is only calculated for OT-eligible employees (Job Info > Overtime allowed).
  const eligibility = await prisma.jobInfo.findMany({
    where: { employeeId: { in: employees.map((e) => e.id) }, effectiveTo: null },
    select: { employeeId: true, overtimeAllowed: true },
  });
  const otEligibleByEmp = new Map(eligibility.map((j) => [j.employeeId, j.overtimeAllowed]));

  // Web punch photo vs profile photo (src/lib/faceMatch.ts) — a warning for HR, never a block.
  const photoChecks = await prisma.attendanceSourceDay.findMany({
    where: { employeeId: { in: employees.map((e) => e.id) }, date, source: 'hrms' },
    select: { employeeId: true, inPhotoCheck: true, inPhotoScore: true, outPhotoCheck: true, outPhotoScore: true },
  });
  const photoCheckByEmp = new Map(photoChecks.map((p) => [p.employeeId, p]));

  // Late-in shown on screen: raw late − shift grace − approved permission inside the late window.
  // Uses the resolved shift (rows without a stored shiftMasterId get the roster shift above).
  const lateShown = await loadLateAfterGrace(
    scope.companyId,
    records.map((r) => ({ employeeId: r.employeeId, date: r.date, shiftMasterId: r.shiftMaster?.id ?? r.shiftMasterId })),
  );

  // Sources filter: where each employee is expected to punch (device or
  // App / Web, from their recent attendance) and where today's punch came from.
  const sources = await sourceResolver(scope.companyId, date);

  const data = records.map((r) => {
    // GPS stays server-side for now — strip it from the response (inSource/
    // outSource do flow through for the per-endpoint source badges).
    const { inLatitude, inLongitude, outLatitude, outLongitude, ...rest } = r;
    void inLatitude; void inLongitude; void outLatitude; void outLongitude;
    const shift = r.shiftMaster
      ? { startTime: r.shiftMaster.startTime, endTime: r.shiftMaster.endTime, graceMinutes: r.shiftMaster.graceMinutes }
      : null;
    // An HR-set override replaces the approved-request sum for the day.
    const permissionExcusedMinutes =
      r.permissionOverrideMinutes ?? excusedMinutesFor(permissionExcused, r.employeeId, r.date);
    const lomMinutes = computeLomMinutes(r.lateMinutes, r.earlyOutMinutes, shift, lomConfig ? { graceMinutesExempt: lomConfig.graceMinutesExempt, dailyLomCap: lomConfig.dailyLomCap } : null, permissionExcusedMinutes, r.workingMinutes);
    const otPayableMinutes = computeOtPayableMinutes(
      r.otMinutesCalculated,
      otPlan ? { applicableAfterMinutes: otPlan.applicableAfterMinutes, maxOtHoursPerDay: otPlan.maxOtHoursPerDay, roundingSlabMinutes: otPlan.roundingSlabMinutes } : null,
      shift ? parseShiftTime(shift.endTime) : undefined
    );
    const otEligible = otEligibleByEmp.get(r.employeeId) ?? false;
    // Came in before the shift start: covers the early-out once the LOM is approved.
    const earlyInCredit = earlyInCreditMinutes(r.inTime, r.earlyOutMinutes, shift);
    const pc = photoCheckByEmp.get(r.employeeId);
    // lateMinutes stays raw for editing; the table shows this one.
    const lateAfterGraceMinutes = lateShown({ employeeId: r.employeeId, date: r.date, shiftMasterId: r.shiftMaster?.id ?? r.shiftMasterId, lateMinutes: r.lateMinutes });
    return {
      ...rest, lomMinutes, earlyInCreditMinutes: earlyInCredit, lateAfterGraceMinutes, otPayableMinutes: otEligible ? otPayableMinutes : 0, otEligible, permissionExcusedMinutes,
      inPhotoCheck: pc?.inPhotoCheck ?? null, inPhotoScore: pc?.inPhotoScore ?? null,
      outPhotoCheck: pc?.outPhotoCheck ?? null, outPhotoScore: pc?.outPhotoScore ?? null,
      sourceGroup: sources.groupOf(r.employeeId),
      sourceTags: r.inTime || r.outTime ? sourceTags('source' in r ? r.source : null) : [],
    };
  });

  return NextResponse.json({
    data,
    otPlan: otPlan ? { applicableAfterMinutes: otPlan.applicableAfterMinutes, maxOtHoursPerDay: otPlan.maxOtHoursPerDay, roundingSlabMinutes: otPlan.roundingSlabMinutes } : null,
    lomConfig: lomConfig ? { graceMinutesExempt: lomConfig.graceMinutesExempt, dailyLomCap: lomConfig.dailyLomCap } : null,
  });
}

export async function POST(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'workforce.attendance.edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const parsed = dailyAttendanceSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Validation failed', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const employee = await findEmployeeInCompany(parsed.data.employeeId, scope.companyId);
  if (!employee) {
    return NextResponse.json({ error: 'Employee not found' }, { status: 404 });
  }

  const freezeErr = await checkMonthNotFrozen(parsed.data.employeeId, parsed.data.date);
  if (freezeErr) return freezeErr;

  // An approved full-day leave is corrected through the leave (cancel or
  // conflict decision), not by overwriting the day here.
  const linked = await findLinkedLeaveDates(parsed.data.employeeId, [parsed.data.date], { allowHalf: true });
  if (linked.length > 0) return NextResponse.json({ error: linkedLeaveMessage(linked) }, { status: 409 });

  const userId = Number(request.headers.get('x-user-id'));
  // manualMetrics is a save-behavior flag, not a column — strip it from the
  // payload before it can land in `dataToSave`.
  const { employeeId, date, manualMetrics, ...rest } = parsed.data;

  // Auto-calculate late/early/OT/working from in/out times + assigned shift
  // master, so manual entry doesn't require HR to compute these by hand.
  // If a shiftMasterId is provided (or one is already assigned to the row),
  // load it and recompute. This keeps the stored values consistent with the
  // shift's start/end/grace — the same source payroll uses.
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
    ...(await workedDayFlags(scope.companyId, employeeId, date, rest)),
  };

  // Snapshots the superseded values into DailyAttendanceHistory when this
  // corrects an existing day, so a correction never loses what was there
  // before (and neither does a later biometric import overwriting this).
  const { outcome } = await upsertDailyAttendanceWithHistory(
    prisma,
    employeeId,
    date,
    dataToSave,
    { userId: userId || null, changedBySource: 'manual' }
  );

  // Keep MonthlyAttendanceSummary in sync with the upserted daily row
  const attDate = new Date(date);
  await refreshMonthlySummary(employeeId, attDate.getUTCFullYear(), attDate.getUTCMonth() + 1);

  const record = await prisma.dailyAttendance.findUnique({
    where: { employeeId_date: { employeeId, date } },
  });

  return NextResponse.json({ ...record, outcome }, { status: 201 });
}
