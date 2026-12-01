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
 * body: { latitude, longitude } plus { photo } (face) OR { fingerprint:
 * { challenge, signature, deviceId } } (mobile app, see
 * src/lib/fingerprintEnrollment.ts). No location, or neither a camera
 * capture nor a valid fingerprint, means no punch (src/lib/punchProof.ts).
 */
import { NextRequest, NextResponse, after } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma, ensureDbConnected } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { resolveOwnEmployeeId } from '@/lib/reportingManager';
import { SOURCE_LABEL, fromIstWallClock, isHrmsPunchEnabledForCompany, istWallClock, loadEffectiveIn, utcMidnight, checkPunchGeofence } from '@/lib/attendancePunch';
import { reconcileAttendanceDay } from '@/lib/attendanceMerge';
import { checkStoredPunchPhoto } from '@/lib/faceMatch';
import { FINGERPRINT_CHECK, validatePunchInput, verifyPunchProof, type PunchBody } from '@/lib/punchProof';
import { refreshSummaryForDate, resolveEmployeeShiftConfig } from '@/lib/biometricConversion';
import { findOpenDay } from '@/lib/lateCheckout';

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

  const body = (await request.json().catch(() => null)) as PunchBody | null;
  if (!body) return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });

  const validationError = validatePunchInput(body);
  if (validationError) return NextResponse.json({ error: validationError }, { status: 400 });

  const { latitude, longitude } = body as { latitude: number; longitude: number };

  // Employees with assigned attendance sites may punch only from within one of them.
  const outsideSite = await checkPunchGeofence(employeeId, latitude, longitude);
  if (outsideSite) return NextResponse.json({ error: outsideSite }, { status: 403 });
  // Date and time are the Indian wall clock, like every other attendance source (see istWallClock).
  const now = new Date();
  const wall = istWallClock(now);
  const today = utcMidnight(wall);

  // An earlier day is still open (checked in, never checked out): it must be closed first, so its
  // check-out and today's check-in stay two separate punches (src/lib/lateCheckout.ts).
  // Once today has a check-in (device or app) there is nothing to hold back: the checks below answer.
  const open = await findOpenDay(employeeId, today);
  if (open && !open.todayIn) {
    const day = open.date.toISOString().slice(0, 10);
    return NextResponse.json(
      { error: `You didn't check out on ${day}. Check out for that day first, then punch in.`, openDayDate: day },
      { status: 409 }
    );
  }

  // Already checked in on the biometric device or the app: that check-in stands. Punch out from here when leaving.
  const already = await loadEffectiveIn(employeeId, today);
  if (already && already.source !== 'hrms') {
    const at = already.inTime.toISOString().slice(11, 16);
    return NextResponse.json(
      {
        error: `You are already checked in at ${at} (${SOURCE_LABEL[already.source] ?? already.source}). Use Punch Out when you leave.`,
        inTime: fromIstWallClock(already.inTime),
        outTime: null,
      },
      { status: 409 }
    );
  }

  // Only the account holder may punch: face or fingerprint is checked here, before anything is saved.
  const proof = await verifyPunchProof(employeeId, body);
  if (!proof.ok) return NextResponse.json({ error: proof.error }, { status: proof.status });

  // Atomic: the (employeeId, date, source) unique constraint is the lock —
  // a plain create() either wins outright or fails with P2002, so two
  // concurrent punch-ins (double-tap, retried request, two tabs) can never
  // both "win" the way a separate find-then-upsert could.
  try {
    await prisma.attendanceSourceDay.create({
      data: {
        employeeId,
        date: today,
        source: 'hrms',
        inTime: wall,
        inLatitude: latitude,
        inLongitude: longitude,
        inPhoto: proof.photo,
        ...(proof.via === 'fingerprint' ? { inPhotoCheck: FINGERPRINT_CHECK } : {}),
        lastSeenAt: now,
      },
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      const existing = await prisma.attendanceSourceDay.findUnique({
        where: { employeeId_date_source: { employeeId, date: today, source: 'hrms' } },
        select: { inTime: true, outTime: true },
      });
      const message = existing?.outTime
        ? "You've already completed today's HRMS attendance punch."
        : 'Already punched in today. Punch out first.';
      return NextResponse.json(
        { error: message, inTime: existing?.inTime ? fromIstWallClock(existing.inTime) : null, outTime: existing?.outTime ? fromIstWallClock(existing.outTime) : null },
        { status: 409 }
      );
    }
    throw err;
  }

  const shiftConfig = await resolveEmployeeShiftConfig(employeeId);
  await reconcileAttendanceDay(prisma, employeeId, today, {
    companyId: scope.companyId,
    userId,
    shiftConfig,
  });
  await refreshSummaryForDate(employeeId, today);

  // Record the check result on the day (and learn from a strong match) after the
  // response is sent; HR sees it on Daily Attendance.
  if (proof.via === 'face') after(() => checkStoredPunchPhoto(employeeId, today, 'in').catch(() => {}));

  return NextResponse.json({ data: { inTime: now, verifiedBy: proof.via } }, { status: 201 });
}
