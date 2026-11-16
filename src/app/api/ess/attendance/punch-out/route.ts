/**
 * POST /api/ess/attendance/punch-out
 *
 * Counterpart to POST /api/ess/attendance/punch-in — see that route's
 * header comment for the shared design (gating, validation, merge).
 *
 * body: { latitude, longitude } plus { photo } (face) OR { fingerprint:
 * { challenge, signature, deviceId } } (mobile app) — src/lib/punchProof.ts.
 */
import { NextRequest, NextResponse, after } from 'next/server';
import { prisma, ensureDbConnected } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { resolveOwnEmployeeId } from '@/lib/reportingManager';
import { Prisma } from '@prisma/client';
import { isHrmsPunchEnabledForCompany, istWallClock, loadEffectiveIn, utcMidnight, checkPunchGeofence } from '@/lib/attendancePunch';
import { reconcileAttendanceDay } from '@/lib/attendanceMerge';
import { checkStoredPunchPhoto } from '@/lib/faceMatch';
import { FINGERPRINT_CHECK, validatePunchInput, verifyPunchProof, type PunchBody } from '@/lib/punchProof';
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

  // Only the account holder may punch: face or fingerprint is checked here, before anything is saved.
  const proof = await verifyPunchProof(employeeId, body);
  if (!proof.ok) return NextResponse.json({ error: proof.error }, { status: proof.status });

  // First in, last out: the day keeps the earliest check-in and the latest check-out. Every punch-out
  // therefore replaces this source's previous out time (the merge also compares it with the biometric and
  // app outs). A single conditional updateMany keeps two simultaneous punches from interleaving.
  // A fingerprint punch-out has no photo: clear an earlier punch-out's photo result so it isn't shown for this one.
  const outData = {
    outTime: wall, outLatitude: latitude, outLongitude: longitude, outPhoto: proof.photo, lastSeenAt: now,
    ...(proof.via === 'fingerprint' ? { outPhotoCheck: FINGERPRINT_CHECK, outPhotoScore: null, outPhotoMatch: null } : {}),
  };
  const updated = await prisma.attendanceSourceDay.updateMany({
    where: { employeeId, date: today, source: 'hrms' },
    data: outData,
  });

  if (updated.count === 0) {
    // No web row yet: fine if they checked in on the biometric device or the app (or the day already
    // has a check-in) — the web row then carries only the out time. Otherwise there is nothing to punch out of.
    const checkedIn = await loadEffectiveIn(employeeId, today);
    if (!checkedIn) {
      return NextResponse.json({ error: 'Punch in first.', inTime: null, outTime: null }, { status: 400 });
    }
    try {
      await prisma.attendanceSourceDay.create({
        data: { employeeId, date: today, source: 'hrms', ...outData },
      });
    } catch (err) {
      if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')) throw err;
      // A simultaneous punch-out created the row first; this one is the later out.
      await prisma.attendanceSourceDay.updateMany({ where: { employeeId, date: today, source: 'hrms' }, data: outData });
    }
  }

  const shiftConfig = await resolveEmployeeShiftConfig(employeeId);
  await reconcileAttendanceDay(prisma, employeeId, today, {
    companyId: scope.companyId,
    userId,
    shiftConfig,
  });
  await refreshMonthlySummary(employeeId, today.getUTCFullYear(), today.getUTCMonth() + 1);

  // Record the check result on the day (and learn from a strong match) after the response is sent.
  if (proof.via === 'face') after(() => checkStoredPunchPhoto(employeeId, today, 'out').catch(() => {}));

  return NextResponse.json({ data: { outTime: now, verifiedBy: proof.via } }, { status: 200 });
}
