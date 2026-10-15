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
