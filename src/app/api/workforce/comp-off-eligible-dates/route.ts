/**
 * GET /api/workforce/comp-off-eligible-dates
 *   — dates the caller worked a weekly-off/holiday with approved OT that
 *   hasn't been settled as comp-off or already claimed via a pending/approved
 *   CompOffRequest. Used to restrict the Comp-Off "date worked" picker to
 *   only dates that are actually eligible, per the same rules enforced by
 *   POST /api/workforce/comp-off-request.
 *   `offDates`: past days the caller was LOP / Absent — the only past days
 *   the "date off" picker offers (src/lib/compOffOffDay.ts).
 *   offBeforeDays / useWithinDays: how far before / after the day worked
 *   the date off may fall (Comp-Off master; null = no limit / expiryMonths).
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { resolveOwnEmployeeId } from '@/lib/reportingManager';
import { getCompanyId } from '@/lib/companyScope';
import { pastUnpaidDays } from '@/lib/compOffOffDay';

export async function GET(request: NextRequest) {
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
  }

  const ownEmployeeId = await resolveOwnEmployeeId(userId);
  if (!ownEmployeeId) {
    return NextResponse.json({ error: 'This login has no linked employee record' }, { status: 403 });
  }

  const scope = getCompanyId(request);
  const policy = 'error' in scope
    ? null
    : await prisma.compOffPolicy.findUnique({ where: { companyId: scope.companyId } });
  // 0 or no policy row = never expires — the "off" date picker has no upper bound.
  const expiryMonths = policy && policy.isActive ? policy.expiryMonths : 0;
  // Date-off window around the day worked (Comp-Off master): up to offBeforeDays
  // before it (null = no limit) and up to useWithinDays after it (null = expiryMonths).
  const offBeforeDays = policy && policy.isActive ? policy.offBeforeDays : null;
  const useWithinDays = policy && policy.isActive ? policy.useWithinDays : null;

  // OT-eligible employees are paid overtime, not Comp-Off — same split
  // enforced when OT is settled (attendance/ot/[id]/approve).
  const jobInfo = await prisma.jobInfo.findFirst({ where: { employeeId: ownEmployeeId, effectiveTo: null }, select: { overtimeAllowed: true } });
  // Past days a comp-off may be taken on: LOP / Absent days of the last year
  // (today and future days are always offered by the calendar).
  const since = new Date();
  since.setUTCFullYear(since.getUTCFullYear() - 1);
  const offDates = await pastUnpaidDays(ownEmployeeId, since.toISOString().slice(0, 10));

  if (jobInfo?.overtimeAllowed) {
    return NextResponse.json({ dates: [], expiryMonths, offBeforeDays, useWithinDays, offDates });
  }

  const [attendanceRows, claimedRows] = await Promise.all([
    prisma.dailyAttendance.findMany({
      where: {
        employeeId: ownEmployeeId,
        OR: [{ isWeeklyOffWorked: true }, { isHolidayWorked: true }],
        otApprovalStatus: 'approved',
        otSettlementType: { not: 'COMP_OFF' },
      },
      select: { date: true },
    }),
    prisma.compOffRequest.findMany({
      where: { employeeId: ownEmployeeId, status: { in: ['pending', 'approved'] } },
      select: { workedDate: true },
    }),
  ]);

  const claimed = new Set(claimedRows.map((r) => r.workedDate.toISOString().slice(0, 10)));

  // Days HR already settled as Comp-Off through OT Approval are credited to the
  // balance on the spot, so they are the days the employee can still SPEND.
  // Without them the "Date Worked" calendar had no selectable day for these
  // employees — Confirm stayed disabled even with a balance. A credited day
  // stops being offered once a Comp-Off leave application (the calendar flow
  // writes "Worked on YYYY-MM-DD" as its reason) is pending or approved for it.
  const [creditedRows, usedApplications] = await Promise.all([
    prisma.dailyAttendance.findMany({
      where: { employeeId: ownEmployeeId, otSettlementType: 'COMP_OFF', otApprovalStatus: 'approved' },
      select: { date: true },
    }),
    prisma.leaveApplication.findMany({
      where: {
        employeeId: ownEmployeeId,
        leaveMaster: { code: 'COMPOFF' },
        status: { notIn: ['rejected', 'cancelled', 'revoked'] },
      },
      select: { reason: true },
    }),
  ]);
  const used = new Set(
    usedApplications.map((a) => a.reason?.match(/^Worked on (\d{4}-\d{2}-\d{2})$/)?.[1]).filter((d): d is string => !!d)
  );

  const dates = [
    ...new Set([
      ...attendanceRows.map((r) => r.date.toISOString().slice(0, 10)).filter((d) => !claimed.has(d)),
      ...creditedRows.map((r) => r.date.toISOString().slice(0, 10)).filter((d) => !claimed.has(d) && !used.has(d)),
    ]),
  ].sort();

  return NextResponse.json({ dates, expiryMonths, offBeforeDays, useWithinDays, offDates });
}
