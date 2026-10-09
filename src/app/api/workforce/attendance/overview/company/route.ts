/**
 * GET /api/workforce/attendance/overview/company?year=&month=
 *
 * Company-wide attendance for the trailing 12 months ending at year/month
 * (inclusive) — backs Attendance Overview's landing dashboard, shown before
 * an employee is picked. One table scan over DailyAttendance for the whole
 * window, reduced in JS per month using the same dayStatus() classification
 * Monthly Attendance uses, so this endpoint's counts can never drift from
 * that page's — see src/lib/attendanceDayStatus.ts for why that matters
 * (a second hand-written copy of this precedence already drifted once,
 * elsewhere in the app).
 *
 * Deliberately selects only the scalar fields dayStatus() needs rather than
 * each employee's full day-grid (what /api/workforce/attendance/monthly
 * returns) — this is an aggregate-counts endpoint, not a per-employee
 * detail one, so the payload stays small regardless of headcount or the
 * 12-month window.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { dayStatus, type DayStatusBucket } from '@/lib/attendanceDayStatus';

const BUCKETS: DayStatusBucket[] = [
  'none', 'present', 'absent', 'lop', 'leave', 'overtime',
  'early-out', 'weekly-off', 'holiday', 'permission', 'half-day', 'missing-punch',
];

function emptyCounts(): Record<DayStatusBucket, number> {
  return Object.fromEntries(BUCKETS.map((b) => [b, 0])) as Record<DayStatusBucket, number>;
}

/** The 12 months ending at year/month (inclusive), oldest first — server-side twin of overview/page.tsx's trailingMonths(), kept in UTC since this only ever reads back year/month, never day/time. */
function trailingMonths(year: number, month: number, count: number): { year: number; month: number }[] {
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(Date.UTC(year, month - 1 - (count - 1 - i), 1));
    return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1 };
  });
}

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'workforce.attendance.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { searchParams } = new URL(request.url);
  const year = Number(searchParams.get('year'));
  const month = Number(searchParams.get('month'));
  if (!year || !month || month < 1 || month > 12) {
    return NextResponse.json({ error: 'year and month (1-12) are required' }, { status: 400 });
  }

  const months = trailingMonths(year, month, 12);
  const windowStart = new Date(Date.UTC(months[0].year, months[0].month - 1, 1));
  const windowEnd = new Date(Date.UTC(year, month, 1)); // exclusive, end of the selected month

  const [rows, totalActiveEmployees] = await Promise.all([
    prisma.dailyAttendance.findMany({
      where: {
        date: { gte: windowStart, lt: windowEnd },
        employee: { companyId: scope.companyId, deletedAt: null, isActive: true },
      },
      select: {
        date: true,
        status: true,
        workingMinutes: true,
        otMinutesCalculated: true,
        otMinutesApproved: true,
        earlyOutMinutes: true,
      },
    }),
    prisma.employee.count({ where: { companyId: scope.companyId, deletedAt: null, isActive: true } }),
  ]);

  const byMonthKey = new Map<string, Record<DayStatusBucket, number>>();
  // dayStatus() puts each day in exactly one bucket, so a present day that
  // also had OT lands only in 'overtime' and one with an early exit only in
  // 'early-out'. `worked` re-adds those: presentDays = every worked day
  // (present + overtime + early-out buckets), and otDays / earlyOutDays are
  // overlapping sub-counts of it (a day can be in both).
  type Worked = { presentDays: number; otDays: number; earlyOutDays: number };
  const workedByMonthKey = new Map<string, Worked>();
  for (const { year: y, month: m } of months) {
    byMonthKey.set(`${y}-${m}`, emptyCounts());
    workedByMonthKey.set(`${y}-${m}`, { presentDays: 0, otDays: 0, earlyOutDays: 0 });
  }
  for (const row of rows) {
    const key = `${row.date.getUTCFullYear()}-${row.date.getUTCMonth() + 1}`;
    const counts = byMonthKey.get(key);
    // Rows fall outside the requested window only if `date` storage ever
    // carries a non-UTC-midnight time; guard rather than assume.
    if (!counts) continue;
    const bucket = dayStatus(row);
    counts[bucket]++;
    if (bucket === 'present' || bucket === 'overtime' || bucket === 'early-out') {
      const w = workedByMonthKey.get(key)!;
      w.presentDays++;
      if ((row.otMinutesApproved ?? row.otMinutesCalculated) > 0) w.otDays++;
      if (row.earlyOutMinutes > 0) w.earlyOutDays++;
    }
  }

  const trend = months.map(({ year: y, month: m }) => ({
    year: y,
    month: m,
    label: new Date(Date.UTC(y, m - 1, 1)).toLocaleString('en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' }),
    counts: byMonthKey.get(`${y}-${m}`)!,
    worked: workedByMonthKey.get(`${y}-${m}`)!,
  }));

  return NextResponse.json({
    year,
    month,
    totalActiveEmployees,
    selectedMonth: trend[trend.length - 1],
    trend,
  });
}
