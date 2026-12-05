/**
 * GET /api/workforce/attendance/monthly?year=2026&month=9[&departmentId=][&designationId=][&employeeTypeId=][&unitId=]
 *
 * The Monthly Attendance grid's data source: every active employee in the
 * caller's company (optionally filtered), each with their full month of
 * DailyAttendance rows and, if one exists, the MonthlyAttendanceSummary
 * (which also carries the OPEN/FINALIZED/FROZEN status the UI needs to know
 * whether editing is allowed). Also returns `holidays`: the month's declared
 * holiday dates (Holiday Master + Yearly Leave Calendar) as YYYY-MM-DD, so the
 * grid can show HO for any of them. Each employee also carries `weeklyOffDates`:
 * their weekly-off dates for the month per the department weekly-off setting
 * (none when nothing is set), whether or not a day row exists for them.
 * Each day carries `permissionMinutes` and `lomMinutes` (LOM as payroll will
 * take it), and each employee `leaveBalance` (null without workforce.leave.view).
 * Employees also carry `joinDate` / `exitDate`, and each day `inMark` / `outMark`:
 * the corner flags of a Present day (attendanceDayMarks.ts).
 * `absenceSandwichDates`: weekly offs / holidays that are LOP because the
 * employee was absent or on LOP on both sides (absenceSandwich.ts).
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { loadLateAfterGrace } from '@/lib/lateGrace';
import { loadDayMarks } from '@/lib/attendanceDayMarksDb';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { buildHolidayLookup, buildWeeklyOffResolver } from '@/lib/weeklyOff';
import { cycleDates, salaryCycle } from '@/lib/salaryCycle';
import { cycleRuleForCompany } from '@/lib/salaryCycleDb';
import { getApprovedPermissionMinutes, excusedMinutesFor, permissionWindowsFor } from '@/lib/permissionExcuse';
import { dayLomMinutes } from '@/lib/dayLom';
import { getApprovedWfhDays, isWfhDay } from '@/lib/wfhDays';
import { loadLeaveBalances } from '@/lib/leave/balanceSummary';
import { loadAbsenceSandwich } from '@/lib/absenceSandwichDb';

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'workforce.attendance.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { searchParams } = new URL(request.url);
  const year = Number(searchParams.get('year'));
  const month = Number(searchParams.get('month'));
  const departmentId = searchParams.get('departmentId');
  const designationId = searchParams.get('designationId');
  const employeeTypeId = searchParams.get('employeeTypeId');
  const unitId = searchParams.get('unitId');

  if (!year || !month || month < 1 || month > 12) {
    return NextResponse.json({ error: 'year and month (1-12) are required' }, { status: 400 });
  }

  // cycle=1: the salary month's dates — Masters > Payroll Workflow Config
  // (salaryCycle.ts). Without it the calendar month, for the screens that
  // read this as one.
  // Read together with the leave-view check (it decides the leave balance column).
  const [cycleRule, leaveErr] = await Promise.all([
    searchParams.get('cycle') === '1' ? cycleRuleForCompany(scope.companyId) : Promise.resolve(null),
    checkSpecificPermission(request, 'workforce.leave.view'),
  ]);
  const canSeeLeave = !leaveErr;
  const cycle = salaryCycle(year, month, cycleRule);
  const monthStart = cycle.start;
  const monthEnd = cycle.endExclusive;

  // Build job-info filter; jobInfos with effectiveTo == null are current.
  const jobInfoWhere: Record<string, unknown> = { effectiveTo: null };
  if (departmentId) jobInfoWhere.departmentId = Number(departmentId);
  if (designationId) jobInfoWhere.designationId = Number(designationId);
  if (employeeTypeId) jobInfoWhere.employeeTypeId = Number(employeeTypeId);
  if (unitId) jobInfoWhere.unitId = Number(unitId);
  const hasJobFilter = departmentId || designationId || employeeTypeId || unitId;

  const employees = await prisma.employee.findMany({
    where: {
      companyId: scope.companyId,
      deletedAt: null,
      isActive: true,
      ...(hasJobFilter ? { jobInfos: { some: jobInfoWhere } } : {}),
    },
    select: {
      id: true,
      employeeCode: true,
      oldEmployeeCode: true,
      firstName: true,
      lastName: true,
      dailyAttendances: {
        where: { date: { gte: monthStart, lt: monthEnd } },
        orderBy: { date: 'asc' },
      },
      monthlyAttendance: {
        where: { year, month },
        take: 1,
      },
      exitInterview: { select: { exitDate: true } },
      jobInfos: {
        where: { effectiveTo: null },
        take: 1,
        orderBy: { effectiveFrom: 'desc' },
        select: {
          joinDate: true,
          department: { select: { name: true } },
          designation: { select: { name: true } },
          employeeType: { select: { name: true } },
        },
      },
    },
    orderBy: { employeeCode: 'asc' },
  });

  // Resolve reopenedByUserId/verifiedByUserId -> display names so the UI can
  // show "Reopened by <name>" / "Verified by <name>" without a second
  // round-trip; the summary already carries the raw user ids, just never a
  // human-readable name.
  const reopenerIds = Array.from(
    new Set(employees.map((e) => e.monthlyAttendance[0]?.reopenedByUserId).filter((id): id is number => !!id))
  );
  const verifierIds = Array.from(
    new Set(employees.map((e) => e.monthlyAttendance[0]?.verifiedByUserId).filter((id): id is number => !!id))
  );
  const actorIds = Array.from(new Set([...reopenerIds, ...verifierIds]));
  // Speed (2026-12-05): everything below needs only the employee list, so it
  // is read in ONE parallel round instead of eight steps one after another.
  const ids = employees.map((e) => e.id);
  const allDays = employees.flatMap((e) => e.dailyAttendances);
  const [actors, holidayLookup, weeklyOff, lateShown, leaveBalances, permission, lomConfig, shifts, wfhDays, marksFor, absenceSandwich] = await Promise.all([
    actorIds.length
      ? prisma.user.findMany({
          where: { id: { in: actorIds } },
          select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } },
        })
      : Promise.resolve([]),
    buildHolidayLookup(scope.companyId, monthStart, new Date(monthEnd.getTime() - 1)),
    buildWeeklyOffResolver(scope.companyId, ids),
    // Late-in shown after the shift grace and approved permission (same order as LOM).
    loadLateAfterGrace(scope.companyId, allDays),
    // Leave balance column: only for someone who may see leave.
    canSeeLeave ? loadLeaveBalances(ids, new Date(monthEnd.getTime() - 1).getUTCFullYear()) : Promise.resolve(new Map<number, never>()),
    // LOM and permission per day, as Daily Attendance and payroll count them.
    ids.length ? getApprovedPermissionMinutes(ids, monthStart, monthEnd) : Promise.resolve(new Map<string, number>()),
    prisma.lomConfig.findUnique({ where: { companyId: scope.companyId }, select: { graceMinutesExempt: true, dailyLomCap: true } }),
    prisma.shiftMaster.findMany({ select: { id: true, startTime: true, endTime: true, graceMinutes: true } }),
    // Days covered by an approved WFH request — read-only flag so the grid can
    // show WFH instead of P (the row itself stays Present for payroll).
    getApprovedWfhDays(ids, monthStart, monthEnd),
    // Corner flags of a Present day.
    loadDayMarks(scope.companyId, allDays, monthStart, monthEnd),
    // Weekly offs / holidays that are LOP because of absences on both sides
    // (company rule ALWAYS_LOP) — the same days the monthly summary deducts.
    loadAbsenceSandwich(scope.companyId, ids, monthStart, monthEnd),
  ]);
  const actorNames = new Map(
    actors.map((u) => [u.id, u.employee ? `${u.employee.firstName} ${u.employee.lastName}`.trim() : u.email])
  );
  const holidays = Array.from(holidayLookup).sort();
  const monthDates = cycleDates(cycle);
  const shiftById = new Map(shifts.map((s) => [s.id, s]));

  const data = employees.map((e) => {
    const summary = e.monthlyAttendance[0] ?? null;
    const job = e.jobInfos[0];
    return {
      employeeId: e.id,
      employeeCode: e.employeeCode,
      oldEmployeeCode: e.oldEmployeeCode,
      name: `${e.firstName} ${e.lastName}`.trim(),
      weeklyOffDates: monthDates.filter((iso) => weeklyOff.isWeeklyOff(e.id, new Date(`${iso}T00:00:00.000Z`))),
      absenceSandwichDates: Array.from(absenceSandwich.get(e.id) ?? []).sort(),
      joinDate: job?.joinDate?.toISOString() ?? null,
      exitDate: e.exitInterview?.exitDate?.toISOString() ?? null,
      department: job?.department?.name ?? null,
      designation: job?.designation?.name ?? null,
      employeeType: job?.employeeType?.name ?? null,
      // GPS stays server-side for now — strip it, keep the endpoint
      // source attribution for the grid's source tooltip.
      days: e.dailyAttendances.map(({ inLatitude, inLongitude, outLatitude, outLongitude, ...d }) => {
        void inLatitude; void inLongitude; void outLatitude; void outLongitude;
        const permissionMinutes = excusedMinutesFor(permission, e.id, d.date);
        const marks = marksFor(d);
        return {
          ...d,
          lateMinutes: lateShown(d),
          inMark: marks.in,
          outMark: marks.out,
          permissionMinutes,
          wfh: isWfhDay(wfhDays, e.id, d.date),
          lomMinutes: dayLomMinutes(d, (d.shiftMasterId && shiftById.get(d.shiftMasterId)) || null, lomConfig, permissionMinutes, permissionWindowsFor(permission, e.id, d.date)),
        };
      }),
      leaveBalance: leaveBalances.get(e.id) ?? null,
      summary: summary
        ? {
            ...summary,
            reopenedByName: summary.reopenedByUserId ? actorNames.get(summary.reopenedByUserId) ?? null : null,
            verifiedByName: summary.verifiedByUserId ? actorNames.get(summary.verifiedByUserId) ?? null : null,
          }
        : null,
    };
  });

  return NextResponse.json({ data, year, month, holidays, cycleRule });
}
