/**
 * GET /api/workforce/my-attendance?year=YYYY&month=1-12
 *   The logged-in employee's own daily attendance for a month, plus the
 *   month's summary totals. Self-service: employeeId is resolved from the
 *   session, never taken from the client.
 */

import { salaryCycle } from '@/lib/salaryCycle';
import { cycleRuleForCompany } from '@/lib/salaryCycleDb';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { loadLateAfterGrace } from '@/lib/lateGrace';
import { computeLomMinutes } from '@/lib/attendanceCalc';
import { excusedMinutesFor, getApprovedPermissionMinutes, permissionWindowsFor } from '@/lib/permissionExcuse';
import { getCompanyId } from '@/lib/companyScope';
import { resolveOwnEmployeeId } from '@/lib/reportingManager';

export async function GET(request: NextRequest) {
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
  }
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const ownEmployeeId = await resolveOwnEmployeeId(userId);
  if (!ownEmployeeId) {
    return NextResponse.json({ error: 'This login has no linked employee record' }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const year = Number(searchParams.get('year'));
  const month = Number(searchParams.get('month'));
  if (!year || !month || month < 1 || month > 12) {
    return NextResponse.json({ error: 'year and month (1-12) are required' }, { status: 400 });
  }

  // The salary month's dates — Masters > Payroll Workflow Config (salaryCycle.ts).
  const cycleRule = scope.companyId ? await cycleRuleForCompany(scope.companyId) : null;
  const cycle = salaryCycle(year, month, cycleRule);
  const monthStart = cycle.start;
  const monthEnd = cycle.endExclusive;

  const [days, summary, overlappingLeaves] = await Promise.all([
    prisma.dailyAttendance.findMany({
      where: { employeeId: ownEmployeeId, date: { gte: monthStart, lt: monthEnd } },
      select: {
        id: true,
        date: true,
        status: true,
        inTime: true,
        outTime: true,
        workingMinutes: true,
        lateMinutes: true,
        earlyOutMinutes: true,
        otMinutesCalculated: true,
        otMinutesApproved: true,
        otApprovalStatus: true,
        lomApprovalStatus: true,
        lomApprovedMinutes: true,
        permissionOverrideMinutes: true,
        shiftMasterId: true,
        shiftMaster: { select: { code: true, name: true, startTime: true, endTime: true, graceMinutes: true } },
      },
      orderBy: { date: 'asc' },
    }),
    prisma.monthlyAttendanceSummary.findUnique({
      where: { employeeId_year_month: { employeeId: ownEmployeeId, year, month } },
    }),
    // A day can be both "Present" (real punch, kept by
    // commitLeaveApproval's skip-if-present guard) AND covered by an
    // approved/pending leave — the UI composes those into a
    // "Present (Leave/Comp-Off Applied)" badge instead of the two facts
    // silently conflicting.
    prisma.leaveApplication.findMany({
      where: {
        employeeId: ownEmployeeId,
        status: { in: ['pending_manager', 'pending_hr', 'approved'] },
        fromDate: { lt: monthEnd },
        toDate: { gte: monthStart },
      },
      select: { fromDate: true, toDate: true, status: true, leaveMaster: { select: { code: true } } },
    }),
  ]);

  const leaveByDate = new Map<string, { status: string; leaveCode: string }>();
  for (const leave of overlappingLeaves) {
    const cursor = new Date(Date.UTC(leave.fromDate.getUTCFullYear(), leave.fromDate.getUTCMonth(), leave.fromDate.getUTCDate()));
    const end = new Date(Date.UTC(leave.toDate.getUTCFullYear(), leave.toDate.getUTCMonth(), leave.toDate.getUTCDate()));
    while (cursor <= end) {
      leaveByDate.set(cursor.toISOString().slice(0, 10), { status: leave.status, leaveCode: leave.leaveMaster.code });
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
  }

  // Late-in is shown after the shift grace and approved permission (same order as LOM).
  const lateShown = await loadLateAfterGrace(scope.companyId, days.map((d) => ({ ...d, employeeId: ownEmployeeId })));

  // The day's LOM as the attendance mail and payroll count it: grace, time
  // stayed after the shift end covering a late arrival, approved permission
  // and the daily cap (computeLomMinutes). HR's decision wins once made.
  const [lomConfig, permissionExcused] = await Promise.all([
    scope.companyId
      ? prisma.lomConfig.findUnique({ where: { companyId: scope.companyId }, select: { graceMinutesExempt: true, dailyLomCap: true } })
      : Promise.resolve(null),
    getApprovedPermissionMinutes([ownEmployeeId], monthStart, monthEnd),
  ]);
  const lomOf = (d: (typeof days)[number]): number => {
    if (d.lomApprovalStatus === 'approved') return d.lomApprovedMinutes ?? 0;
    if (d.lomApprovalStatus === 'rejected' || d.lomApprovalStatus === 'revoked') return 0;
    const excused = d.permissionOverrideMinutes ?? excusedMinutesFor(permissionExcused, ownEmployeeId, d.date);
    return computeLomMinutes(d.lateMinutes, d.earlyOutMinutes, d.shiftMaster, lomConfig, excused, d.workingMinutes, permissionWindowsFor(permissionExcused, ownEmployeeId, d.date));
  };

  const daysWithLeaveFlag = days.map((d) => {
    const applied = leaveByDate.get(d.date.toISOString().slice(0, 10));
    const day = { ...d, lateMinutes: lateShown({ ...d, employeeId: ownEmployeeId }), lomMinutes: lomOf(d) };
    return d.status === 'Present' && applied
      ? { ...day, appliedLeave: applied }
      : { ...day, appliedLeave: null };
  });

  // The stored monthly total adds up raw late minutes; show the after-grace total instead, matching the days above.
  const shownSummary = summary
    ? { ...summary, lateMinutesTotal: daysWithLeaveFlag.reduce((a, d) => a + (d.lateMinutes || 0), 0) }
    : summary;
  return NextResponse.json({ cycleRule, data: daysWithLeaveFlag, summary: shownSummary });
}
