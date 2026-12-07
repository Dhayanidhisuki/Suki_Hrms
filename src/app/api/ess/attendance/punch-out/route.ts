/**
 * POST /api/ess/attendance/punch-out
 *
 * Counterpart to POST /api/ess/attendance/punch-in — see that route's
 * header comment for the shared design (gating, validation, merge).
 *
 * body: { latitude, longitude } plus { photo } (face) OR { fingerprint:
 * { challenge, signature, deviceId } } (mobile app) — src/lib/punchProof.ts.
 *
 * Check Out for an open day (src/lib/lateCheckout.ts): body also carries
 * { openDayDate: 'YYYY-MM-DD', lateReason?: 'worked' | 'forgot' }. The out is
 * then written to that earlier day, never to today.
 */
import { NextRequest, NextResponse, after } from 'next/server';
import { prisma, ensureDbConnected } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { resolveOwnEmployeeId } from '@/lib/reportingManager';
import { Prisma } from '@prisma/client';
import { isHrmsPunchEnabledForCompany, istWallClock, loadEffectiveIn, utcMidnight, checkPunchGeofence, checkLiveOdPunchOut, LIVE_OD_ON_CODE } from '@/lib/attendancePunch';
import { reconcileAttendanceDay } from '@/lib/attendanceMerge';
import { checkStoredPunchPhoto } from '@/lib/faceMatch';
import { FINGERPRINT_CHECK, validatePunchInput, verifyPunchProof, type PunchBody } from '@/lib/punchProof';
import { refreshSummaryForDate, resolveEmployeeShiftConfig } from '@/lib/biometricConversion';
import { findOpenDay, resolveCheckoutOut } from '@/lib/lateCheckout';

type CheckoutBody = PunchBody & { openDayDate?: unknown; lateReason?: unknown };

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

  const body = (await request.json().catch(() => null)) as CheckoutBody | null;
  if (!body) return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });

  const validationError = validatePunchInput(body);
  if (validationError) return NextResponse.json({ error: validationError }, { status: 400 });

  const { latitude, longitude } = body as { latitude: number; longitude: number };

  // A live On-Duty still on today: punch out at the OD site (that ends it), or end the OD first.
  // "Others" may punch out anywhere. A Check Out for an earlier open day is not today's OD.
  const liveOd = body.openDayDate === undefined
    ? await checkLiveOdPunchOut(employeeId, latitude, longitude)
    : { kind: 'none' as const };
  if (liveOd.kind === 'blocked') {
    return NextResponse.json(
      { error: liveOd.error, code: LIVE_OD_ON_CODE, liveOd: { id: liveOd.odId, siteName: liveOd.siteName } },
      { status: 403 },
    );
  }
  // Otherwise employees with assigned attendance sites may punch only from within one of them.
  const outsideSite = liveOd.kind === 'allowed' ? null : await checkPunchGeofence(employeeId, latitude, longitude);
  if (outsideSite) return NextResponse.json({ error: outsideSite }, { status: 403 });
  // Date and time are the Indian wall clock, like every other attendance source (see istWallClock).
  const now = new Date();
  const wall = istWallClock(now);
  const today = utcMidnight(wall);

  // Check Out for an earlier open day: the day is re-derived here, never taken from the client.
  let targetDate = today;
  let outWall = wall;
  let outRef: string | null = null;
  if (body.openDayDate !== undefined) {
    const open = await findOpenDay(employeeId, today);
    if (!open || open.date.toISOString().slice(0, 10) !== body.openDayDate) {
      return NextResponse.json({ error: 'That day is no longer open for check-out. Refresh the page.' }, { status: 409 });
    }
    const reason = body.lateReason === 'worked' || body.lateReason === 'forgot' ? body.lateReason : null;
    const resolved = resolveCheckoutOut(open, wall, reason);
    if ('error' in resolved) return NextResponse.json({ error: resolved.error }, { status: 400 });
    targetDate = open.date;
    outWall = resolved.outTime;
    outRef = resolved.ref;
  }

  // Only the account holder may punch: face or fingerprint is checked here, before anything is saved.
  const proof = await verifyPunchProof(employeeId, body);
  if (!proof.ok) return NextResponse.json({ error: proof.error }, { status: proof.status });

  // First in, last out: the day keeps the earliest check-in and the latest check-out. Every punch-out
  // therefore replaces this source's previous out time (the merge also compares it with the biometric and
  // app outs). A single conditional updateMany keeps two simultaneous punches from interleaving.
  // A fingerprint punch-out has no photo: clear an earlier punch-out's photo result so it isn't shown for this one.
  // lastSeenAt = the real click time, kept even when a late check-out records shift end as the out.
  const outData = {
    outTime: outWall, outLatitude: latitude, outLongitude: longitude, outPhoto: proof.photo, lastSeenAt: now,
    ...(proof.via === 'fingerprint' ? { outPhotoCheck: FINGERPRINT_CHECK, outPhotoScore: null, outPhotoMatch: null } : {}),
    ...(outRef ? { sourceRowId: outRef } : {}),
  };
  const updated = await prisma.attendanceSourceDay.updateMany({
    where: { employeeId, date: targetDate, source: 'hrms' },
    data: outData,
  });

  if (updated.count === 0) {
    // No web row yet: fine if they checked in on the biometric device or the app (or the day already
    // has a check-in) — the web row then carries only the out time. Otherwise there is nothing to punch out of.
    const checkedIn = await loadEffectiveIn(employeeId, targetDate);
    if (!checkedIn) {
      return NextResponse.json({ error: 'Punch in first.', inTime: null, outTime: null }, { status: 400 });
    }
    try {
      await prisma.attendanceSourceDay.create({
        data: { employeeId, date: targetDate, source: 'hrms', ...outData },
      });
    } catch (err) {
      if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')) throw err;
      // A simultaneous punch-out created the row first; this one is the later out.
      await prisma.attendanceSourceDay.updateMany({ where: { employeeId, date: targetDate, source: 'hrms' }, data: outData });
    }
  }

  const shiftConfig = await resolveEmployeeShiftConfig(employeeId);
  await reconcileAttendanceDay(prisma, employeeId, targetDate, {
    companyId: scope.companyId,
    userId,
    shiftConfig,
  });
  await refreshSummaryForDate(employeeId, targetDate);

  // Record the check result on the day (and learn from a strong match) after the response is sent.
  if (proof.via === 'face') after(() => checkStoredPunchPhoto(employeeId, targetDate, 'out').catch(() => {}));

  return NextResponse.json(
    { data: { outTime: now, verifiedBy: proof.via, closedDate: targetDate.toISOString().slice(0, 10), lateCheckout: outRef } },
    { status: 200 }
  );
}
