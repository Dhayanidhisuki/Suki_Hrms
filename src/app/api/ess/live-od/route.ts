/**
 * Live On-Duty for the logged-in employee (src/lib/liveOnDuty.ts).
 *
 * GET  /api/ess/live-od
 *      — today's check-in, the OD that is on now (if any) and today's live ODs.
 *        Also closes the employee's live ODs left open on earlier days
 *        ('day_end': the day ended at OD out) and re-derives those days.
 * POST /api/ess/live-od  { action: 'start', siteId | null, location?, purpose, latitude?, longitude? }
 *      — starts OD now. Needs today's check-in and no OD already on. The
 *        request goes to the On-Duty approval flow; approvers are told.
 * POST /api/ess/live-od  { action: 'end', latitude?, longitude? }
 *      — ends the OD that is on now (OD in = now).
 */
import { NextRequest, NextResponse, after } from 'next/server';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { resolveOwnEmployeeId } from '@/lib/reportingManager';
import { chainStart } from '@/lib/approvalChainEngine';
import { flowOnHoldResponse } from '@/lib/approvalFlowAccess';
import { checkRangeNotFrozen } from '@/lib/attendanceFreeze';
import { istWallClock, isHrmsPunchEnabledForCompany, loadEffectiveIn, utcMidnight } from '@/lib/attendancePunch';
import { FINGERPRINT_CHECK, validatePunchInput, verifyPunchProof, type PunchBody, type PunchProof } from '@/lib/punchProof';
import { checkStoredPunchPhoto } from '@/lib/faceMatch';
import { findOpenDay } from '@/lib/lateCheckout';
import { resolveEmployeeShiftConfig } from '@/lib/biometricConversion';
import { reconcileAttendanceDay } from '@/lib/attendanceMerge';
import { refreshSummaryForDate } from '@/lib/biometricConversion';
import { LIVE_OD, notifyLiveOd } from '@/lib/liveOnDuty';
import { geoLabel, judgeLiveOdPoint, startNeedsLocation } from '@/lib/liveOdGeo';
import { getOnDutyPolicy } from '@/lib/onDutyPolicy';

const OD_SELECT = {
  id: true, fromDate: true, odOutAt: true, odInAt: true, odEndedBy: true, status: true,
  location: true, purpose: true, siteId: true,
  site: { select: { id: true, code: true, name: true, radiusMeters: true } },
} as const;

const startSchema = z.object({
  action: z.literal('start'),
  siteId: z.number().int().positive().nullable(),
  location: z.string().trim().max(200).optional().nullable(),
  purpose: z.string().trim().min(1, 'Enter the purpose').max(500),
  latitude: z.number().min(-90).max(90).optional().nullable(),
  longitude: z.number().min(-180).max(180).optional().nullable(),
  accuracy: z.number().min(0).max(100000).optional().nullable(),
  // Only when Start OD stands in for the check-in (policy.startCountsAsCheckIn): the same proof a web punch-in needs.
  photo: z.string().optional().nullable(),
  fingerprint: z.unknown().optional(),
});
const endSchema = z.object({
  action: z.literal('end'),
  latitude: z.number().min(-90).max(90).optional().nullable(),
  longitude: z.number().min(-180).max(180).optional().nullable(),
  accuracy: z.number().min(0).max(100000).optional().nullable(),
});

async function reDeriveDay(employeeId: number, date: Date, companyId: number, userId: number | null) {
  await reconcileAttendanceDay(prisma, employeeId, date, { companyId, userId });
  await refreshSummaryForDate(employeeId, date);
}

/** Live ODs of earlier days that were never ended: the day ended at OD out. */
async function closeStaleOpenOds(employeeId: number, today: Date, companyId: number) {
  const stale = await prisma.onDutyRequest.findMany({
    where: { employeeId, durationType: LIVE_OD, odOutAt: { not: null }, odInAt: null, fromDate: { lt: today } },
    select: { id: true, fromDate: true },
  });
  for (const od of stale) {
    await prisma.onDutyRequest.updateMany({ where: { id: od.id, odInAt: null }, data: { odEndedBy: 'day_end' } });
    await reDeriveDay(employeeId, od.fromDate, companyId, null).catch((e) => console.error('[live-od] day_end reconcile', e));
  }
}

export async function GET(request: NextRequest) {
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const employeeId = await resolveOwnEmployeeId(userId);
  if (!employeeId) return NextResponse.json({ error: 'This login has no linked employee record' }, { status: 403 });

  const today = utcMidnight(istWallClock());
  await closeStaleOpenOds(employeeId, today, scope.companyId);

  const [checkedIn, todays] = await Promise.all([
    loadEffectiveIn(employeeId, today),
    prisma.onDutyRequest.findMany({
      where: { employeeId, durationType: LIVE_OD, fromDate: today },
      select: OD_SELECT,
      orderBy: { odOutAt: 'asc' },
    }),
  ]);
  const open = todays.find((o) => o.odInAt == null && o.odEndedBy == null) ?? null;
  const policy = await getOnDutyPolicy(scope.companyId);
  const startChecksIn = !checkedIn && policy.startCountsAsCheckIn && (await isHrmsPunchEnabledForCompany(scope.companyId));
  return NextResponse.json({
    data: {
      checkedInAt: checkedIn?.inTime ?? null,
      checkedInSource: checkedIn?.source ?? null,
      startChecksIn,
      locationRequired: startNeedsLocation(policy),
      open,
      today: todays,
    },
  });
}

export async function POST(request: NextRequest) {
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const employeeId = await resolveOwnEmployeeId(userId);
  if (!employeeId) return NextResponse.json({ error: 'This login has no linked employee record' }, { status: 403 });

  const body = await request.json().catch(() => null);
  const wall = istWallClock();
  const today = utcMidnight(wall);

  const openNow = await prisma.onDutyRequest.findFirst({
    where: { employeeId, durationType: LIVE_OD, fromDate: today, odOutAt: { not: null }, odInAt: null, odEndedBy: null },
    select: { id: true, site: { select: { name: true, latitude: true, longitude: true, radiusMeters: true } } },
  });

  if (body?.action === 'end') {
    const parsed = endSchema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
    if (!openNow) return NextResponse.json({ error: 'You are not on OD right now.' }, { status: 409 });
    // End OD is never refused for its location (the employee must always be able to come off OD);
    // the verdict is recorded for the approvers.
    const endPolicy = await getOnDutyPolicy(scope.companyId);
    const endHasGps = parsed.data.latitude != null && parsed.data.longitude != null;
    const endPoint = endHasGps ? { latitude: parsed.data.latitude!, longitude: parsed.data.longitude!, accuracy: parsed.data.accuracy ?? null } : null;
    const endGeo = endPolicy.geoMode === 'OFF' ? null : judgeLiveOdPoint({ site: openNow.site, point: endPoint, toleranceM: endPolicy.toleranceM, maxAccuracyM: endPolicy.maxAccuracyM });
    const res = await prisma.onDutyRequest.updateMany({
      where: { id: openNow.id, odInAt: null },
      data: {
        odInAt: wall, odEndedBy: 'employee',
        endLatitude: parsed.data.latitude ?? null, endLongitude: parsed.data.longitude ?? null,
        endAccuracyM: parsed.data.accuracy ?? null,
        endGeo: endGeo?.verdict ?? null, endDistanceM: endGeo?.distanceM ?? null,
      },
    });
    if (res.count === 0) return NextResponse.json({ error: 'This OD has already ended. Refresh the page.' }, { status: 409 });
    await reDeriveDay(employeeId, today, scope.companyId, userId);
    void notifyLiveOd(openNow.id, 'ended');
    const data = await prisma.onDutyRequest.findUnique({ where: { id: openNow.id }, select: OD_SELECT });
    return NextResponse.json({ data, geo: endGeo ? { ...endGeo, label: geoLabel(endGeo.verdict, endGeo.distanceM, openNow.site?.name) } : null });
  }

  // ── start ──
  const flowHold = await flowOnHoldResponse(scope.companyId, 'ON_DUTY');
  if (flowHold) return flowHold;
  const parsed = startSchema.safeParse(body);
  if (!parsed.success) {
    const msg = parsed.error.issues[0]?.message ?? 'Validation failed';
    return NextResponse.json({ error: msg, details: parsed.error.flatten() }, { status: 400 });
  }
  if (openNow) return NextResponse.json({ error: 'You are already on OD. End it before starting another.' }, { status: 409 });

  const checkedIn = await loadEffectiveIn(employeeId, today);
  const startPolicy = await getOnDutyPolicy(scope.companyId);
  // No check-in yet: Start OD can stand in for it when the company allows (field staff who go straight to a customer).
  const asCheckIn = !checkedIn && startPolicy.startCountsAsCheckIn && (await isHrmsPunchEnabledForCompany(scope.companyId));
  if (!checkedIn && !asCheckIn) return NextResponse.json({ error: 'Check in first, then start OD.' }, { status: 400 });

  const freezeErr = await checkRangeNotFrozen(employeeId, today, today);
  if (freezeErr) return freezeErr;

  const companyId = (await prisma.employee.findUnique({ where: { id: employeeId }, select: { companyId: true } }))?.companyId ?? scope.companyId;
  let siteId: number | null = null;
  let site: { id: number; name: string; latitude: unknown; longitude: unknown; radiusMeters: number | null } | null = null;
  let location = parsed.data.location?.trim() || '';
  if (parsed.data.siteId != null) {
    const found = await prisma.site.findFirst({
      where: { id: parsed.data.siteId, companyId, isActive: true, deletedAt: null },
      select: { id: true, name: true, latitude: true, longitude: true, radiusMeters: true },
    });
    if (!found) return NextResponse.json({ error: 'Site not found' }, { status: 400 });
    site = found;
    siteId = found.id;
    location = found.name;
  }
  if (!location) return NextResponse.json({ error: 'Enter where you are going' }, { status: 400 });

  // Location proof (Masters > Attendance Rules > On-Duty).
  const policy = await getOnDutyPolicy(companyId);
  const gotGps = parsed.data.latitude != null && parsed.data.longitude != null;
  if (startNeedsLocation(policy) && !gotGps) {
    return NextResponse.json({ error: 'Allow location access and try again — Start OD needs your phone location.', code: 'LOCATION_REQUIRED' }, { status: 400 });
  }
  const geo = policy.geoMode === 'OFF'
    ? null
    : judgeLiveOdPoint({
        site,
        point: gotGps ? { latitude: parsed.data.latitude!, longitude: parsed.data.longitude!, accuracy: parsed.data.accuracy ?? null } : null,
        toleranceM: policy.toleranceM,
        maxAccuracyM: policy.maxAccuracyM,
      });
  if (policy.geoMode === 'BLOCK' && geo?.verdict === 'outside') {
    return NextResponse.json({
      error: `You are ${geo.distanceM! >= 1000 ? `${(geo.distanceM! / 1000).toFixed(1)} km` : `${geo.distanceM} m`} from ${site?.name} — Start OD is allowed within ${geo.allowedM} m. Pick the right site, or Others.`,
      code: 'OUTSIDE_SITE',
    }, { status: 400 });
  }

  // Start OD as the check-in: the same person-proof (face / fingerprint) and an earlier open day check as a web punch-in.
  let checkInProof: Extract<PunchProof, { ok: true }> | null = null;
  if (asCheckIn) {
    const punchBody: PunchBody = { photo: parsed.data.photo, latitude: parsed.data.latitude, longitude: parsed.data.longitude, fingerprint: parsed.data.fingerprint };
    const proofErr = validatePunchInput(punchBody);
    if (proofErr) return NextResponse.json({ error: `${proofErr} Start OD also checks you in.`, code: 'CHECK_IN_PROOF' }, { status: 400 });
    const openDay = await findOpenDay(employeeId, today);
    if (openDay && !openDay.todayIn) {
      return NextResponse.json({ error: `You didn't check out on ${openDay.date.toISOString().slice(0, 10)}. Check out for that day first.` }, { status: 409 });
    }
    const proof = await verifyPunchProof(employeeId, punchBody);
    if (!proof.ok) return NextResponse.json({ error: proof.error }, { status: proof.status });
    checkInProof = proof;
  }

  const chain = await chainStart(companyId, 'ON_DUTY', employeeId);
  const hasGps = parsed.data.latitude != null && parsed.data.longitude != null;
  const odData = {
    ...(chain ? { status: chain.status, approvalStage: chain.stage } : {}),
    employeeId,
    fromDate: today,
    toDate: today,
    location,
    purpose: parsed.data.purpose,
    durationType: LIVE_OD,
    siteId,
    odOutAt: wall,
    latitude: hasGps ? parsed.data.latitude! : null,
    longitude: hasGps ? parsed.data.longitude! : null,
    locationCapturedAt: hasGps ? new Date() : null,
    startAccuracyM: parsed.data.accuracy ?? null,
    startGeo: geo?.verdict ?? null,
    startDistanceM: geo?.distanceM ?? null,
  };
  let record;
  if (!checkInProof) {
    record = await prisma.onDutyRequest.create({ data: odData, select: OD_SELECT });
  } else {
    // OD and check-in are one step: both saved, or neither.
    try {
      record = await prisma.$transaction(async (tx) => {
        const created = await tx.onDutyRequest.create({ data: odData, select: OD_SELECT });
        await tx.attendanceSourceDay.create({
          data: {
            employeeId, date: today, source: 'hrms', inTime: wall,
            inLatitude: parsed.data.latitude!, inLongitude: parsed.data.longitude!,
            inPhoto: checkInProof!.photo,
            ...(checkInProof!.via === 'fingerprint' ? { inPhotoCheck: FINGERPRINT_CHECK } : {}),
            lastSeenAt: new Date(),
          },
        });
        return created;
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        return NextResponse.json({ error: 'You already have an HRMS punch today. Refresh the page and try again.' }, { status: 409 });
      }
      throw err;
    }
    const shiftConfig = await resolveEmployeeShiftConfig(employeeId);
    await reconcileAttendanceDay(prisma, employeeId, today, { companyId, userId, shiftConfig });
    await refreshSummaryForDate(employeeId, today);
    if (checkInProof.via === 'face') after(() => checkStoredPunchPhoto(employeeId, today, 'in').catch(() => {}));
  }
  void notifyLiveOd(record.id, 'started');
  return NextResponse.json({ data: record, geo: geo ? { ...geo, label: geoLabel(geo.verdict, geo.distanceM, site?.name) } : null }, { status: 201 });
}
