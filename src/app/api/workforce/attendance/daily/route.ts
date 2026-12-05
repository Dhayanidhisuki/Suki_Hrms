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

import { dailyAttendanceSchema } from '@/lib/validations/workforce';
import { computeLomMinutes, computeOtPayableMinutes, parseShiftTime, earlyInCreditMinutes } from '@/lib/attendanceCalc';
import { loadLateAfterGrace } from '@/lib/lateGrace';
import { getApprovedPermissionMinutes, excusedMinutesFor, permissionWindowsFor } from '@/lib/permissionExcuse';
import { getApprovedWfhDays, isWfhDay } from '@/lib/wfhDays';
import { buildWeeklyOffResolver, buildHolidayLookup } from '@/lib/weeklyOff';
import { istWallClock, utcMidnight } from '@/lib/attendancePunch';
import { sourceResolver, sourceTags } from '@/lib/attendanceSourceGroups';
import { saveAttendanceDay } from '@/lib/attendanceSaveDay';
import { loadLeaveBalances } from '@/lib/leave/balanceSummary';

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

  // Speed (2026-12-05): everything below that only needs the employee list is
  // read in ONE parallel round instead of ~10 lookups one after another; the
  // current JobInfo is read once (shift resolution + OT eligibility).
  const empIds = employees.map((e) => e.id);
  const nextDay = new Date(date.getTime() + 24 * 60 * 60 * 1000);
  const [existing, jobInfoRows, dayOverrides, otPlan, lomConfig, permissionExcused, wfhDays, photoChecks, sources, leaveErr, holidayLookup] = await Promise.all([
    prisma.dailyAttendance.findMany({
      where: { date, employeeId: { in: empIds } },
      include: {
        shiftMaster: { select: { id: true, code: true, name: true, startTime: true, endTime: true, graceMinutes: true } },
      },
    }),
    prisma.jobInfo.findMany({
      where: { employeeId: { in: empIds }, effectiveTo: null },
      select: { employeeId: true, shiftAssignmentType: true, shiftMasterId: true, shiftRotationPlanId: true, overtimeAllowed: true },
    }),
    prisma.shiftAssignmentOverride.findMany({
      where: { employeeId: { in: empIds }, date },
      include: { shiftMaster: true },
    }),
    // OT plan + LOM config so the API can return computed LOM (after shift
    // grace) and OT payable (after threshold) for each row — matching payroll.
    prisma.oTPlan.findFirst({ where: { isActive: true, deletedAt: null } }),
    prisma.lomConfig.findUnique({ where: { companyId: scope.companyId } }),
    // Approved permission on this date excuses that much late/early time.
    getApprovedPermissionMinutes(empIds, date, nextDay),
    // Read-only: which of these employees have an approved WFH request for
    // this date, so the row can show WFH (it stays Present for payroll).
    getApprovedWfhDays(empIds, date, nextDay),
    // Web punch photo vs profile photo (src/lib/faceMatch.ts) — a warning for HR, never a block.
    prisma.attendanceSourceDay.findMany({
      where: { employeeId: { in: empIds }, date, source: 'hrms' },
      select: { employeeId: true, inPhotoCheck: true, inPhotoScore: true, outPhotoCheck: true, outPhotoScore: true },
    }),
    // Sources filter: where each employee is expected to punch (device or
    // App / Web, from their recent attendance) and where today's punch came from.
    sourceResolver(scope.companyId, date),
    // Leave balance column: only for someone who may see leave.
    checkSpecificPermission(request, 'workforce.leave.view'),
    buildHolidayLookup(scope.companyId, date, date),
  ]);
  const byEmployeeId = new Map(existing.map((r) => [r.employeeId, r]));
  const canSeeLeave = !leaveErr;

  // No punch at all on a working day up to today reads as Absent. A weekly off or holiday keeps its own label,
  // and a future date stays "No record". Display only — nothing is written here.
  const missingIds = employees.filter((e) => !byEmployeeId.has(e.id)).map((e) => e.id);
  const holidays = missingIds.length ? holidayLookup : new Set<string>();

  // Rows whose DailyAttendance carries no shiftMasterId would never get
  // late/early/OT/LOM calculated ("some days it doesn't calculate"). Resolve
  // the employee's roster shift for the date — the same precedence the
  // biometric conversion uses (day override > rotation slot > JobInfo fixed
  // shift) — and attach it so the table, the edit modal's live recalc and
  // the LOM grace all see the real shift. Batched, regardless of headcount.
  const noShiftIds = employees.filter((e) => !byEmployeeId.get(e.id)?.shiftMasterId).map((e) => e.id);
  const noShiftSet = new Set(noShiftIds);
  const jobInfos = jobInfoRows.filter((j) => noShiftSet.has(j.employeeId));
  const overrides = dayOverrides.filter((o) => noShiftSet.has(o.employeeId));
  const planIds = [...new Set(jobInfos.filter((j) => j.shiftAssignmentType === 'ROTATIONAL' && j.shiftRotationPlanId).map((j) => j.shiftRotationPlanId!))];
  const generalIds = [...new Set(jobInfos.map((j) => j.shiftMasterId).filter((x): x is number => !!x))];
  // Second parallel round: the weekly-off resolver for the no-punch rows and
  // the roster shifts for rows without a stored shift.
  const [weeklyOff, plans, generalMasters] = await Promise.all([
    missingIds.length ? buildWeeklyOffResolver(scope.companyId, missingIds) : Promise.resolve(null),
    planIds.length
      ? prisma.shiftRotationPlan.findMany({
          where: { id: { in: planIds } },
          include: { slots: { orderBy: { sequenceOrder: 'asc' }, include: { shiftMaster: true } } },
        })
      : Promise.resolve([]),
    generalIds.length ? prisma.shiftMaster.findMany({ where: { id: { in: generalIds } } }) : Promise.resolve([]),
  ]);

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

  if (noShiftIds.length > 0) {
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

  // OT is only calculated for OT-eligible employees (Job Info > Overtime allowed).
  const otEligibleByEmp = new Map(jobInfoRows.map((j) => [j.employeeId, j.overtimeAllowed]));
  const photoCheckByEmp = new Map(photoChecks.map((p) => [p.employeeId, p]));

  // Last round, together: late-in shown on screen (raw late − shift grace −
  // approved permission inside the late window; uses the resolved shift) and
  // the leave balance column.
  const [lateShown, leaveBalances] = await Promise.all([
    loadLateAfterGrace(
      scope.companyId,
      records.map((r) => ({ employeeId: r.employeeId, date: r.date, shiftMasterId: r.shiftMaster?.id ?? r.shiftMasterId })),
    ),
    canSeeLeave ? loadLeaveBalances(empIds, date.getUTCFullYear()) : Promise.resolve(new Map<number, never>()),
  ]);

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
    const lomMinutes = computeLomMinutes(r.lateMinutes, r.earlyOutMinutes, shift, lomConfig ? { graceMinutesExempt: lomConfig.graceMinutesExempt, dailyLomCap: lomConfig.dailyLomCap } : null, permissionExcusedMinutes, r.workingMinutes, permissionWindowsFor(permissionExcused, r.employeeId, r.date));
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
      wfh: isWfhDay(wfhDays, r.employeeId, r.date),
      inPhotoCheck: pc?.inPhotoCheck ?? null, inPhotoScore: pc?.inPhotoScore ?? null,
      outPhotoCheck: pc?.outPhotoCheck ?? null, outPhotoScore: pc?.outPhotoScore ?? null,
      leaveBalance: leaveBalances.get(r.employeeId) ?? null,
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
  const { employeeId, date } = parsed.data;
  // The save itself (shift, metrics, worked-off-day flags, history, monthly
  // summary) is shared with the bulk route — src/lib/attendanceSaveDay.ts.
  const { outcome } = await saveAttendanceDay(scope.companyId, userId || null, parsed.data);

  const record = await prisma.dailyAttendance.findUnique({
    where: { employeeId_date: { employeeId, date } },
  });

  return NextResponse.json({ ...record, outcome }, { status: 201 });
}
