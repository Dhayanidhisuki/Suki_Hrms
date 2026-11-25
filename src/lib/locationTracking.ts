/**
 * Workforce › Field Tracking.
 *
 * Location is recorded only when ALL of these hold:
 *   - the employee has tracking switched on (Employee.locationTrackingEnabled,
 *     set by a user holding workforce.tracking.manage);
 *   - the employee has agreed (Employee.locationConsentAt) — required notice
 *     and consent for personal data (India DPDP Act);
 *   - the employee is on duty: punched in today and not yet punched out.
 * The browser sends a position every few minutes while HRMS is open
 * (src/components/tracking/LocationTracker.tsx). A web page cannot track a
 * locked phone or a closed browser; gaps show on the map as gaps.
 *
 * Day 360 (dayRoute) turns a day's positions into the route, km travelled,
 * stops, and puts the punches, site visits and petrol claim next to them.
 */

import { prisma } from './prisma';
import { distanceMeters } from './haversine';
import { nameStops } from './stopNames';
import { fromIstWallClock, istWallClock, loadEffectiveIn, loadEffectiveOut, utcMidnight } from './attendancePunch';
import { empId } from '@/lib/employeeId';

export const PING_INTERVAL_SECONDS = 5 * 60;
/** Positions less accurate than this are kept on the map but not used for distance. */
const MAX_ACCURACY_M = 150;
/** Movements shorter than this are GPS jitter, not travel. */
const MIN_STEP_M = 30;
/** A jump implying more than this speed is a bad fix and is ignored for distance. */
const MAX_SPEED_KMH = 150;
/** Staying within this radius for at least STOP_MIN_MINUTES counts as a stop. */
const STOP_RADIUS_M = 150;
const STOP_MIN_MINUTES = 10;

/** Today's date as the IST calendar date (UTC midnight), matching attendance rows. */
export function todayIst(): Date {
  return utcMidnight(istWallClock());
}

/** UTC instants bounding an IST calendar day. */
export function istDayBounds(date: Date): { from: Date; to: Date } {
  const from = new Date(date.getTime() - 330 * 60_000);
  return { from, to: new Date(from.getTime() + 24 * 3600_000) };
}

export async function isOnDuty(employeeId: number, date = todayIst()): Promise<boolean> {
  const [inP, outP] = await Promise.all([loadEffectiveIn(employeeId, date), loadEffectiveOut(employeeId, date)]);
  if (!inP) return false;
  return !outP || outP.outTime.getTime() < inP.inTime.getTime();
}

export async function trackingState(employeeId: number) {
  const emp = await prisma.employee.findUnique({
    where: { id: employeeId },
    select: { locationTrackingEnabled: true, locationConsentAt: true },
  });
  const enabled = !!emp?.locationTrackingEnabled;
  const consented = !!emp?.locationConsentAt;
  const onDuty = enabled && consented ? await isOnDuty(employeeId) : false;
  return { enabled, consented, consentAt: emp?.locationConsentAt ?? null, onDuty, intervalSeconds: PING_INTERVAL_SECONDS };
}

export interface RoutePoint { lat: number; lon: number; at: string; accuracyM: number | null }
export interface Stop { lat: number; lon: number; from: string; to: string; minutes: number }

/** Distance travelled over a sequence of positions, with jitter and bad fixes filtered out. */
export function travelledMeters(points: { lat: number; lon: number; at: Date; accuracyM: number | null }[]): number {
  let total = 0;
  let anchor: (typeof points)[number] | null = null;
  for (const p of points) {
    if (p.accuracyM !== null && p.accuracyM > MAX_ACCURACY_M) continue;
    if (!anchor) { anchor = p; continue; }
    const d = distanceMeters(anchor.lat, anchor.lon, p.lat, p.lon);
    if (d < MIN_STEP_M) continue;
    const hours = Math.max((p.at.getTime() - anchor.at.getTime()) / 3600_000, 1 / 3600);
    if (d / 1000 / hours > MAX_SPEED_KMH) continue;
    total += d;
    anchor = p;
  }
  return total;
}

/** Places where the employee stayed within STOP_RADIUS_M for STOP_MIN_MINUTES or more. */
export function findStops(points: { lat: number; lon: number; at: Date }[]): Stop[] {
  const stops: Stop[] = [];
  let i = 0;
  while (i < points.length) {
    let j = i;
    while (j + 1 < points.length && distanceMeters(points[i]!.lat, points[i]!.lon, points[j + 1]!.lat, points[j + 1]!.lon) <= STOP_RADIUS_M) j++;
    const minutes = (points[j]!.at.getTime() - points[i]!.at.getTime()) / 60_000;
    if (j > i && minutes >= STOP_MIN_MINUTES) {
      const slice = points.slice(i, j + 1);
      stops.push({
        lat: slice.reduce((s, p) => s + p.lat, 0) / slice.length,
        lon: slice.reduce((s, p) => s + p.lon, 0) / slice.length,
        from: points[i]!.at.toISOString(),
        to: points[j]!.at.toISOString(),
        minutes: Math.round(minutes),
      });
      i = j + 1;
    } else {
      i++;
    }
  }
  return stops;
}

/** Everything the Day 360 view shows for one employee and one IST date. */
export async function dayRoute(companyId: number, employeeId: number, date: Date) {
  const { from, to } = istDayBounds(date);
  const [employee, pings, sources, visits, petrol, sites] = await Promise.all([
    prisma.employee.findFirst({
      where: { id: employeeId, companyId },
      select: {
        id: true, employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true, profilePhotoPath: true, locationTrackingEnabled: true, locationConsentAt: true,
        jobInfos: { where: { effectiveTo: null }, take: 1, select: { department: { select: { name: true } }, designation: { select: { name: true } } } },
      },
    }),
    prisma.locationPing.findMany({
      where: { companyId, employeeId, recordedAt: { gte: from, lt: to } },
      orderBy: { recordedAt: 'asc' },
      select: { latitude: true, longitude: true, recordedAt: true, accuracyM: true, source: true },
    }),
    prisma.attendanceSourceDay.findMany({
      where: { employeeId, date },
      select: { source: true, inTime: true, outTime: true, inLatitude: true, inLongitude: true, outLatitude: true, outLongitude: true, inPhotoCheck: true, inPhotoScore: true, outPhotoCheck: true, outPhotoScore: true },
    }),
    prisma.siteVisitLog.findMany({
      where: { employeeId, companyId, checkInTime: { gte: from, lt: to } },
      orderBy: { checkInTime: 'asc' },
      select: { id: true, purpose: true, outcome: true, status: true, checkInTime: true, checkOutTime: true, checkInLat: true, checkInLon: true, checkOutLat: true, checkOutLon: true, site: { select: { name: true } } },
    }),
    prisma.petrolAllowanceEntry.findMany({
      where: { employeeId, travelDate: date },
      select: { km: true, status: true, vehicleType: true, eligibleAmount: true },
    }),
    // Masters › Sites with a location — used to name the stops.
    prisma.site.findMany({
      where: { companyId, isActive: true, deletedAt: null, latitude: { not: null }, longitude: { not: null } },
      select: { name: true, latitude: true, longitude: true, radiusMeters: true },
    }),
  ]);
  if (!employee) return null;

  const route: RoutePoint[] = pings.map((p) => ({ lat: p.latitude, lon: p.longitude, at: p.recordedAt.toISOString(), accuracyM: p.accuracyM }));
  const pts = pings.map((p) => ({ lat: p.latitude, lon: p.longitude, at: p.recordedAt, accuracyM: p.accuracyM }));

  // Punch points: the web punch carries a location; biometric/app punches only a time.
  const hrms = sources.find((s) => s.source === 'hrms');
  const inTimes = sources.filter((s) => s.inTime).map((s) => ({ t: s.inTime!, source: s.source }));
  const outTimes = sources.filter((s) => s.outTime).map((s) => ({ t: s.outTime!, source: s.source }));
  const firstIn = inTimes.sort((a, b) => a.t.getTime() - b.t.getTime())[0] ?? null;
  const lastOut = outTimes.sort((a, b) => b.t.getTime() - a.t.getTime())[0] ?? null;
  const punchIn = firstIn ? {
    at: fromIstWallClock(firstIn.t).toISOString(), source: firstIn.source,
    lat: firstIn.source === 'hrms' ? hrms?.inLatitude ?? null : null, lon: firstIn.source === 'hrms' ? hrms?.inLongitude ?? null : null,
    photoCheck: firstIn.source === 'hrms' ? hrms?.inPhotoCheck ?? null : null, photoScore: firstIn.source === 'hrms' ? hrms?.inPhotoScore ?? null : null,
  } : null;
  const punchOut = lastOut ? {
    at: fromIstWallClock(lastOut.t).toISOString(), source: lastOut.source,
    lat: lastOut.source === 'hrms' ? hrms?.outLatitude ?? null : null, lon: lastOut.source === 'hrms' ? hrms?.outLongitude ?? null : null,
    photoCheck: lastOut.source === 'hrms' ? hrms?.outPhotoCheck ?? null : null, photoScore: lastOut.source === 'hrms' ? hrms?.outPhotoScore ?? null : null,
  } : null;

  // Distance includes the legs from the punch-in point and to the punch-out point when known.
  const withPunches = [
    ...(punchIn?.lat != null && punchIn.lon != null ? [{ lat: punchIn.lat, lon: punchIn.lon, at: new Date(punchIn.at), accuracyM: null }] : []),
    ...pts,
    ...(punchOut?.lat != null && punchOut.lon != null ? [{ lat: punchOut.lat, lon: punchOut.lon, at: new Date(punchOut.at), accuracyM: null }] : []),
  ];
  const km = Math.round(travelledMeters(withPunches) / 10) / 100;
  const dutyMinutes = punchIn && punchOut ? Math.max(0, Math.round((new Date(punchOut.at).getTime() - new Date(punchIn.at).getTime()) / 60_000)) : null;

  // Gaps: no position for more than three intervals while on duty (phone locked, browser closed, no signal).
  const gaps: { from: string; to: string; minutes: number }[] = [];
  for (let k = 1; k < pts.length; k++) {
    const minutes = (pts[k]!.at.getTime() - pts[k - 1]!.at.getTime()) / 60_000;
    if (minutes > (PING_INTERVAL_SECONDS / 60) * 3) gaps.push({ from: pts[k - 1]!.at.toISOString(), to: pts[k]!.at.toISOString(), minutes: Math.round(minutes) });
  }

  const claimedKm = petrol.reduce((s, e) => s + Number(e.km), 0);
  const job = employee.jobInfos[0];
  const siteVisits = visits.map((v) => ({
    id: v.id, site: v.site.name, purpose: v.purpose, outcome: v.outcome, status: v.status,
    checkIn: v.checkInTime.toISOString(), checkOut: v.checkOutTime?.toISOString() ?? null,
    lat: Number(v.checkInLat), lon: Number(v.checkInLon),
  }));
  // Stops named from site visits and Masters › Sites; the rest get an area name later (page → /tracking/place).
  const stops = nameStops(
    findStops(pts),
    sites.map((s) => ({ name: s.name, lat: Number(s.latitude), lon: Number(s.longitude), radiusM: s.radiusMeters })),
    siteVisits,
  );
  return {
    employee: {
      id: employee.id, code: empId(employee), name: `${employee.firstName} ${employee.lastName ?? ''}`.trim(),
      department: job?.department?.name ?? null, designation: job?.designation?.name ?? null, photo: employee.profilePhotoPath,
      trackingEnabled: employee.locationTrackingEnabled, consentAt: employee.locationConsentAt?.toISOString() ?? null,
    },
    date: date.toISOString().slice(0, 10),
    punchIn, punchOut, dutyMinutes,
    route, km, stops, gaps,
    siteVisits,
    petrol: petrol.length ? {
      claimedKm: Math.round(claimedKm * 100) / 100,
      status: petrol.map((e) => e.status).join(', '),
      vehicle: petrol[0]?.vehicleType ?? null,
      amount: petrol.reduce((s, e) => s + Number(e.eligibleAmount), 0),
      differenceKm: Math.round((claimedKm - km) * 100) / 100,
    } : null,
  };
}
