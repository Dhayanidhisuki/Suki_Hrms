/**
 * GET /api/workforce/attendance/live-od?from=YYYY-MM-DD&to=YYYY-MM-DD
 *
 * Live On-Duty records (src/lib/liveOnDuty.ts) of the company in a date range
 * (default: today, IST). Read-only; feeds the OD line on Daily Attendance, the
 * OD corner on Monthly Attendance and the Today's OD list.
 * RBAC: workforce.attendance.view, like Daily Attendance.
 */
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { istWallClock, utcMidnight } from '@/lib/attendancePunch';
import { LIVE_OD } from '@/lib/liveOnDuty';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS = 62;

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'workforce.attendance.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const today = utcMidnight(istWallClock());
  const p = request.nextUrl.searchParams;
  const fromRaw = p.get('from');
  const toRaw = p.get('to') ?? fromRaw;
  if ((fromRaw && !DAY.test(fromRaw)) || (toRaw && !DAY.test(toRaw))) {
    return NextResponse.json({ error: 'from / to must be YYYY-MM-DD' }, { status: 400 });
  }
  const from = fromRaw ? new Date(`${fromRaw}T00:00:00.000Z`) : today;
  const to = toRaw ? new Date(`${toRaw}T00:00:00.000Z`) : today;
  if (to < from || (to.getTime() - from.getTime()) / 86_400_000 > MAX_DAYS) {
    return NextResponse.json({ error: `Pick a range of up to ${MAX_DAYS} days` }, { status: 400 });
  }

  const rows = await prisma.onDutyRequest.findMany({
    where: {
      durationType: LIVE_OD,
      fromDate: { gte: from, lte: to },
      odOutAt: { not: null },
      employee: { companyId: scope.companyId, deletedAt: null },
    },
    select: {
      id: true, employeeId: true, fromDate: true, odOutAt: true, odInAt: true, odEndedBy: true,
      status: true, location: true, purpose: true, siteId: true,
      latitude: true, longitude: true, endLatitude: true, endLongitude: true,
      startGeo: true, startDistanceM: true, endGeo: true, endDistanceM: true,
      site: { select: { name: true } },
      employee: { select: { employeeCode: true, firstName: true, lastName: true } },
    },
    orderBy: [{ fromDate: 'asc' }, { odOutAt: 'asc' }],
  });

  const data = rows.map((r) => ({
    id: r.id,
    employeeId: r.employeeId,
    employeeCode: r.employee.employeeCode,
    employeeName: [r.employee.firstName, r.employee.lastName].filter(Boolean).join(' '),
    date: r.fromDate.toISOString().slice(0, 10),
    // IST wall-clock times, like every attendance time ("HH:MM" is the UTC clock of the value).
    odOutAt: r.odOutAt,
    odInAt: r.odInAt,
    endedBy: r.odEndedBy,
    onNow: r.odInAt == null && r.odEndedBy == null,
    status: r.status,
    location: r.location,
    purpose: r.purpose,
    isOthers: r.siteId == null,
    startLat: r.latitude, startLng: r.longitude, endLat: r.endLatitude, endLng: r.endLongitude,
    siteName: r.site?.name ?? null,
    startGeo: r.startGeo, startDistanceM: r.startDistanceM, endGeo: r.endGeo, endDistanceM: r.endDistanceM,
  }));
  return NextResponse.json({ data });
}
