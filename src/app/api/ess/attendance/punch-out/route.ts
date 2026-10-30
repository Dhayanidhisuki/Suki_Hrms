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
import { Prisma } from '@prisma/client';
import { fromIstWallClock, isHrmsPunchEnabledForCompany, istWallClock, loadEffectiveIn, utcMidnight, validatePunchBody } from '@/lib/attendancePunch';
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
  // Date and time are the Indian wall clock, like every other attendance source (see istWallClock).
  const now = new Date();
  const wall = istWallClock(now);
  const today = utcMidnight(wall);

  // Atomic: a single conditional updateMany (outTime: null in the WHERE)
  // either claims the row or touches zero rows — two concurrent punch-outs
  // can never both "win" and silently overwrite each other's photo/GPS the
  // way a separate find-then-update could.
  const result = await prisma.attendanceSourceDay.updateMany({
    where: { employeeId, date: today, source: 'hrms', inTime: { not: null }, outTime: null },
    data: {
      outTime: wall,
      outLatitude: latitude,
      outLongitude: longitude,
      outPhoto: photo,
      lastSeenAt: now,
    },
  });

  if (result.count === 0) {
    const existing = await prisma.attendanceSourceDay.findUnique({
      where: { employeeId_date_source: { employeeId, date: today, source: 'hrms' } },
      select: { inTime: true, outTime: true },
    });
    // Checked in on the biometric device or the app and leaving through the web: the web row
    // carries only the out time; the merge pairs it with the earliest check-in of the day.
    const checkedInElsewhere = existing ? null : await loadEffectiveIn(employeeId, today);
    if (checkedInElsewhere) {
      try {
        await prisma.attendanceSourceDay.create({
          data: { employeeId, date: today, source: 'hrms', outTime: wall, outLatitude: latitude, outLongitude: longitude, outPhoto: photo, lastSeenAt: now },
        });
      } catch (err) {
        if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')) throw err;
        // A concurrent punch-out created the row first.
        return NextResponse.json(
          { error: 'Already punched out today.', inTime: fromIstWallClock(checkedInElsewhere.inTime), outTime: null },
          { status: 409 }
        );
      }
    } else if (!existing) {
      return NextResponse.json(
        { error: 'Punch in first.', inTime: null, outTime: null },
        { status: 400 }
      );
    } else {
      // A row exists: either already punched out, or a web row with an out time recorded after a device check-in.
      const effectiveIn = existing.inTime ? { inTime: existing.inTime } : await loadEffectiveIn(employeeId, today);
      return NextResponse.json(
        {
          error: 'Already punched out today.',
          inTime: effectiveIn ? fromIstWallClock(effectiveIn.inTime) : null,
          outTime: existing.outTime ? fromIstWallClock(existing.outTime) : null,
        },
        { status: 409 }
      );
    }
  }

  const shiftConfig = await resolveEmployeeShiftConfig(employeeId);
  await reconcileAttendanceDay(prisma, employeeId, today, {
    companyId: scope.companyId,
    userId,
    shiftConfig,
  });
  await refreshMonthlySummary(employeeId, today.getUTCFullYear(), today.getUTCMonth() + 1);

  return NextResponse.json({ data: { outTime: now } }, { status: 200 });
}
