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
