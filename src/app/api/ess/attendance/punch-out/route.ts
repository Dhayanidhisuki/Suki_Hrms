/**
 * POST /api/ess/attendance/punch-out
 *
 * Counterpart to POST /api/ess/attendance/punch-in — see that route's
 * header comment for the shared design (gating, validation, merge).
 *
 * body: { photo, latitude, longitude } — all three required.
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
  if (!existing?.inTime) {
    return NextResponse.json({ error: 'Punch in first.' }, { status: 400 });
  }
  if (existing.outTime) {
    return NextResponse.json({ error: 'Already punched out today.' }, { status: 409 });
  }

  await prisma.attendanceSourceDay.update({
    where: { employeeId_date_source: { employeeId, date: today, source: 'hrms' } },
    data: {
      outTime: now,
      outLatitude: latitude,
      outLongitude: longitude,
      outPhoto: photo,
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

  return NextResponse.json({ data: { outTime: now } }, { status: 200 });
}
