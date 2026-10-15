/**
 * POST /api/ess/attendance/punch-in
 *
 * In-app (HRMS) attendance punch in — a third capture method alongside the
 * app/biometric sync feeds (see src/lib/attendanceMerge.ts), gated per
 * company by Company.hrmsAttendancePunchEnabled (superadmin toggle, default
 * off). Writes this employee's own AttendanceSourceDay('hrms') row for
 * today, then reconciles it into the merged DailyAttendance row the same
 * way an app/biometric sync does.
 *
 * body: { photo, latitude, longitude } — all three required; no location
 * or no camera-liveness capture means no punch (enforced in
 * validatePunchBody, not just by the ESS page's own camera/GPS flow).
 */
import { NextRequest, NextResponse } from 'next/server';
import { prisma, ensureDbConnected } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { resolveOwnEmployeeId } from '@/lib/reportingManager';
import { isHrmsPunchEnabledForCompany, utcMidnight, validatePunchBody } from '@/lib/attendancePunch';
import { reconcileAttendanceDay } from '@/lib/attendanceMerge';
import { refreshMonthlySummary, resolveEmployeeShiftConfig } from '@/lib/biometricConversion';

export async function POST(request: NextRequest) {
  await ensureDbConnected();
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const employeeId = await resolveOwnEmployeeId(userId);
  if (!employeeId) {
    return NextResponse.json({ error: 'No linked employee record' }, { status: 403 });
  }

  if (!(await isHrmsPunchEnabledForCompany(scope.companyId))) {
    return NextResponse.json(
      { error: 'HRMS attendance punch is not enabled for your company' },
      { status: 403 }
    );
  }

  const body = (await request.json().catch(() => null)) as
    | { photo?: unknown; latitude?: unknown; longitude?: unknown }
    | null;
  if (!body) return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });

  const validationError = validatePunchBody(body);
  if (validationError) return NextResponse.json({ error: validationError }, { status: 400 });

  const { photo, latitude, longitude } = body as { photo: string; latitude: number; longitude: number };
  const today = utcMidnight(new Date());
  const now = new Date();

  const existing = await prisma.attendanceSourceDay.findUnique({
    where: { employeeId_date_source: { employeeId, date: today, source: 'hrms' } },
  });
  if (existing?.outTime) {
    return NextResponse.json({ error: "You've already completed today's HRMS attendance punch." }, { status: 409 });
  }
  if (existing?.inTime) {
    return NextResponse.json({ error: 'Already punched in today. Punch out first.' }, { status: 409 });
  }

  await prisma.attendanceSourceDay.upsert({
    where: { employeeId_date_source: { employeeId, date: today, source: 'hrms' } },
    create: {
      employeeId,
      date: today,
      source: 'hrms',
      inTime: now,
      inLatitude: latitude,
      inLongitude: longitude,
      inPhoto: photo,
      lastSeenAt: now,
    },
    update: {
      inTime: now,
      inLatitude: latitude,
      inLongitude: longitude,
      inPhoto: photo,
      lastSeenAt: now,
    },
  });

  const shiftConfig = await resolveEmployeeShiftConfig(employeeId);
  await reconcileAttendanceDay(prisma, employeeId, today, {
    companyId: scope.companyId,
    userId,
    shiftConfig,
  });
  await refreshMonthlySummary(employeeId, today.getUTCFullYear(), today.getUTCMonth() + 1);

  return NextResponse.json({ data: { inTime: now } }, { status: 201 });
}
