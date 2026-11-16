/**
 * Who is punching: face OR fingerprint (ESS punch-in / punch-out).
 *
 * body: { latitude, longitude } always, plus
 *   photo        — selfie data URL, compared with the employee's face photos, or
 *   fingerprint  — { challenge, signature, deviceId } from the mobile app
 *                  (src/lib/fingerprintEnrollment.ts).
 * A valid fingerprint is enough. If it fails and a photo was sent too, the
 * photo is checked instead; with no photo, the fingerprint's error is returned.
 */

import { validatePunchBody } from './attendancePunch';
import { punchPhotoRejection } from './faceMatch';
import { verifyFingerprintPunch } from './fingerprintEnrollment';

/** inPhotoCheck / outPhotoCheck value recorded for a fingerprint punch. */
export const FINGERPRINT_CHECK = 'fingerprint';

export type PunchBody = { photo?: unknown; latitude?: unknown; longitude?: unknown; fingerprint?: unknown };

export type PunchProof =
  | { ok: true; latitude: number; longitude: number; via: 'face'; photo: string }
  | { ok: true; latitude: number; longitude: number; via: 'fingerprint'; photo: null }
  | { ok: false; status: number; error: string };

/** Shape checks only (cheap, before any database work). */
export function validatePunchInput(body: PunchBody): string | null {
  if (typeof body.latitude !== 'number' || typeof body.longitude !== 'number') return 'Location is required to punch in/out.';
  if (body.fingerprint != null) return null;
  return validatePunchBody(body);
}

/**
 * Verify the fingerprint or the face. Call after the cheap checks (geofence,
 * already punched) and before anything is saved, like the face check was.
 */
export async function verifyPunchProof(employeeId: number, body: PunchBody): Promise<PunchProof> {
  const latitude = body.latitude as number;
  const longitude = body.longitude as number;
  const hasPhoto = typeof body.photo === 'string' && body.photo.startsWith('data:image/');

  if (body.fingerprint != null) {
    const fp = await verifyFingerprintPunch(employeeId, body.fingerprint);
    if (fp.ok) return { ok: true, latitude, longitude, via: 'fingerprint', photo: null };
    if (!hasPhoto) return { ok: false, status: 403, error: fp.error };
  }
  if (!hasPhoto) return { ok: false, status: 400, error: 'A camera liveness capture is required to punch in/out.' };

  // Only the account holder may punch: a different person, no face, several faces or a photo of a
  // photo is refused before anything is saved (FACE_PUNCH_ENFORCE=off makes it warn-only).
  const refused = await punchPhotoRejection(employeeId, body.photo as string);
  if (refused) return { ok: false, status: 403, error: refused };
  return { ok: true, latitude, longitude, via: 'face', photo: body.photo as string };
}
