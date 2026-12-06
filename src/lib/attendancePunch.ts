/**
 * Shared helpers for the HRMS in-app attendance punch (ESS) — the third
 * attendance capture method alongside app/biometric sync, gated per company
 * by the superadmin (Company.hrmsAttendancePunchEnabled, default false).
 *
 * Every punch must carry a resolved GPS location and a webcam liveness
 * selfie — enforced here, server-side, in addition to the client UI's own
 * checks (src/components/ui/CameraCapture.tsx + navigator.geolocation).
 */

import { prisma } from './prisma';
import { distanceMeters } from './haversine';

/** Midnight UTC for the calendar date `d` falls on — matches AttendanceSourceDay/DailyAttendance's @db.Date columns. */
export function utcMidnight(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

const IST_OFFSET_MS = 330 * 60_000;

/**
 * The Indian wall clock as a Date whose UTC fields read as the IST digits
 * (02:11 IST on 30 Oct → 02:11Z on 30 Oct). Every other attendance source
 * (biometric, app) stores punch times and dates this way; the in-app punch
 * used the raw UTC instant, so between 00:00 and 05:30 IST it landed on the
 * previous day and at any other hour it was 5½ hours early.
 */
export function istWallClock(d: Date = new Date()): Date {
  return new Date(d.getTime() + IST_OFFSET_MS);
}

/** The real instant for a time stored as an IST wall clock (what the ESS page needs for its clock and timer). */
export function fromIstWallClock(stored: Date): Date {
  return new Date(stored.getTime() - IST_OFFSET_MS);
}

export const SOURCE_LABEL: Record<string, string> = { biometric: 'Biometric', app: 'App', hrms: 'Web', daily: 'Attendance record' };

/** The earliest check-in among a day's per-source rows (biometric / app / hrms), and which source it came from. */
export function earliestIn<T extends { source: string; inTime: Date | null }>(rows: T[]): { inTime: Date; source: string } | null {
  let best: { inTime: Date; source: string } | null = null;
  for (const r of rows) {
    if (r.inTime && (!best || r.inTime.getTime() < best.inTime.getTime())) best = { inTime: r.inTime, source: r.source };
  }
  return best;
}

/** The latest check-out among a day's per-source rows (biometric / app / hrms), and which source it came from. */
export function latestOut<T extends { source: string; outTime: Date | null }>(rows: T[]): { outTime: Date; source: string } | null {
  let best: { outTime: Date; source: string } | null = null;
  for (const r of rows) {
    if (r.outTime && (!best || r.outTime.getTime() > best.outTime.getTime())) best = { outTime: r.outTime, source: r.source };
  }
  return best;
}

/**
 * Today's check-out across every capture method — last out wins, so a check-out on the biometric device or the
 * app shows on the web card too. The employee can still punch out again on the web; a later punch becomes the out.
 */
export async function loadEffectiveOut(employeeId: number, date: Date): Promise<{ outTime: Date; source: string } | null> {
  const rows = await prisma.attendanceSourceDay.findMany({
    where: { employeeId, date },
    select: { source: true, outTime: true },
  });
  const fromSources = latestOut(rows);
  if (fromSources) return fromSources;
  const day = await prisma.dailyAttendance.findFirst({ where: { employeeId, date, outTime: { not: null } }, select: { outTime: true } });
  return day?.outTime ? { outTime: day.outTime, source: 'daily' } : null;
}

/**
 * Today's check-in across every capture method. A person who checked in on the
 * biometric device or the app is checked in as far as the web punch is
 * concerned: it shows that time and lets them punch out here.
 */
export async function loadEffectiveIn(employeeId: number, date: Date): Promise<{ inTime: Date; source: string } | null> {
  const rows = await prisma.attendanceSourceDay.findMany({
    where: { employeeId, date },
    select: { source: true, inTime: true },
  });
  const fromSources = earliestIn(rows);
  if (fromSources) return fromSources;
  // No capture row yet, but the day's merged attendance record already has a check-in (e.g. a regularised or
  // imported day): that counts too — if the daily attendance shows an in time, the employee has started work.
  const day = await prisma.dailyAttendance.findFirst({ where: { employeeId, date, inTime: { not: null } }, select: { inTime: true } });
  return day?.inTime ? { inTime: day.inTime, source: 'daily' } : null;
}

const DEFAULT_SITE_RADIUS_M = 200;

type SiteGeo = { name: string; latitude: unknown; longitude: unknown; radiusMeters: number | null };
const SITE_GEO = { name: true, latitude: true, longitude: true, radiusMeters: true } as const;

/**
 * Web punch geofence. An employee with no attendance sites (Employees > Job Profile),
 * or with "punch from anywhere" ticked, may punch from anywhere; with one or more,
 * the punch must be within a site's radiusMeters (default 200 m). Sites without
 * coordinates are skipped.
 *
 * Approved requests covering `day` (the IST punch date) relax that, for
 * geofenced employees only:
 *   - Work From Home: any location.
 *   - On-Duty with no site ("Others"): any location.
 *   - On-Duty with a site: that site is accepted as well as the assigned ones.
 * Pending or rejected requests change nothing, and once the dates pass the
 * normal geofence applies again. A live OD (src/lib/liveOnDuty.ts) applies the
 * same site / Others rule, pending or approved, only while it is still on. Returns the reason when the punch is outside
 * every allowed place, otherwise null.
 */
export async function checkPunchGeofence(
  employeeId: number,
  latitude: number,
  longitude: number,
  day: Date = utcMidnight(istWallClock()),
): Promise<string | null> {
  // "Punch from anywhere" (Job Profile > Web Attendance Location): no location check.
  const employee = await prisma.employee.findUnique({ where: { id: employeeId }, select: { webPunchAnywhere: true } });
  if (employee?.webPunchAnywhere) return null;
  const links = await prisma.employeeAttendanceSite.findMany({
    where: { employeeId, site: { isActive: true, deletedAt: null } },
    select: { site: { select: SITE_GEO } },
  });
  const withCoords = (s: SiteGeo) => s.latitude != null && s.longitude != null;
  const assigned = links.map((l) => l.site).filter(withCoords);
  // No geofence of their own: unchanged, any location (OD days still show as OD).
  if (assigned.length === 0) return null;

  const covering = { employeeId, status: 'approved', fromDate: { lte: day }, toDate: { gte: day } };
  const odSite = { siteId: true, site: { select: { ...SITE_GEO, isActive: true, deletedAt: true } } } as const;
  const [wfh, dayOnDuty, liveOnDuty] = await Promise.all([
    prisma.wfhRequest.findFirst({ where: covering, select: { id: true } }),
    // Date-range OD: whole approved days. A live OD (below) counts only while it is on.
    prisma.onDutyRequest.findMany({
      where: { ...covering, OR: [{ durationType: null }, { durationType: { not: 'live' } }] },
      select: odSite,
    }),
    // Live OD still on today (src/lib/liveOnDuty.ts): pending counts too — the employee is out on it now.
    prisma.onDutyRequest.findMany({
      where: {
        employeeId, durationType: 'live', fromDate: day, odOutAt: { not: null }, odInAt: null,
        status: { in: ['pending_manager', 'pending_hr', 'approved'] },
      },
      select: odSite,
    }),
  ]);
  const onDuty = [...dayOnDuty, ...liveOnDuty];
  if (wfh) return null;
  if (onDuty.some((o) => o.siteId == null)) return null;
  const odSites = onDuty
    .map((o) => o.site)
    .filter((s): s is NonNullable<typeof s> => !!s && s.isActive && s.deletedAt == null)
    .filter(withCoords);

  const sites = [...assigned, ...odSites].map((s) => {
    const radius = s.radiusMeters ?? DEFAULT_SITE_RADIUS_M;
    return { name: s.name, radius, distance: distanceMeters(latitude, longitude, Number(s.latitude), Number(s.longitude)) };
  });
  if (sites.some((s) => s.distance <= s.radius)) return null;
  const nearest = sites.reduce((a, b) => (b.distance - b.radius < a.distance - a.radius ? b : a));
  const away = nearest.distance >= 1000 ? `${(nearest.distance / 1000).toFixed(1)} km` : `${Math.round(nearest.distance)} m`;
  const where = odSites.length
    ? `your assigned site${assigned.length > 1 ? 's' : ''} or today's On-Duty site`
    : `your assigned site${assigned.length > 1 ? 's' : ''}`;
  return `You are ${away} from ${nearest.name}. Web punch is allowed only within ${nearest.radius} m of ${where}.`;
}

/** Whether this company has opted in to the in-app punch feature. */
export async function isHrmsPunchEnabledForCompany(companyId: number): Promise<boolean> {
  const company = await prisma.company.findUnique({
    where: { id: companyId },
    select: { hrmsAttendancePunchEnabled: true },
  });
  return company?.hrmsAttendancePunchEnabled ?? false;
}

/** Validates the shared punch-in/punch-out request body. Returns an error message, or null when valid. */
export function validatePunchBody(body: {
  photo?: unknown;
  latitude?: unknown;
  longitude?: unknown;
}): string | null {
  if (typeof body.latitude !== 'number' || typeof body.longitude !== 'number') {
    return 'Location is required to punch in/out.';
  }
  if (typeof body.photo !== 'string' || !body.photo.startsWith('data:image/')) {
    return 'A camera liveness capture is required to punch in/out.';
  }
  return null;
}
