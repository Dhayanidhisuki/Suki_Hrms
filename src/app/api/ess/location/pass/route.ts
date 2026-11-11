/**
 * On-duty location pass (src/lib/locationPass.ts) — the one route that works
 * WITHOUT a session, authenticated by the pass cookie instead. Used by the
 * sign-in page after the idle sign-out so a tracked employee's route does not
 * break while they are still on duty.
 *
 * GET  /api/ess/location/pass → { active, intervalSeconds }
 *      Should this browser be sending positions? Never says why not.
 * POST /api/ess/location/pass { latitude, longitude, accuracy? }
 *      Add one position for the pass's own employee.
 *
 * Every call re-checks the account (active, password unchanged, not signed
 * out everywhere) and the tracking conditions (switched on, agreed, punched
 * in and not out). A pass that fails any of them is cleared. The pass can do
 * nothing else: no other route accepts it.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma, ensureDbConnected } from '@/lib/prisma';
import { resolveOwnEmployeeId } from '@/lib/reportingManager';
import { PING_INTERVAL_SECONDS, trackingState } from '@/lib/locationTracking';
import { accountState, sessionCookieOptions } from '@/lib/session';
import { LOCATION_PASS_COOKIE, decideLocationPass, locationPassCookieOptions, verifyLocationPass, type LocationPassClaims } from '@/lib/locationPass';
import { clientIp, hit } from '@/lib/rateLimit';

function inactive(request: NextRequest, clear: boolean) {
  const res = NextResponse.json({ active: false, intervalSeconds: PING_INTERVAL_SECONDS });
  if (clear) res.cookies.set(LOCATION_PASS_COOKIE, '', { ...locationPassCookieOptions(sessionCookieOptions(request.url).secure), maxAge: 0 });
  return res;
}

/** The pass's claims when it is still good and its employee should be sending positions now; otherwise null. */
async function activePass(request: NextRequest): Promise<LocationPassClaims | null> {
  const claims = verifyLocationPass(request.cookies.get(LOCATION_PASS_COOKIE)?.value);
  if (!claims) return null;
  await ensureDbConnected();
  if (!decideLocationPass(claims, await accountState(claims.uid)).ok) return null;
  // The user must still be linked to this employee.
  if ((await resolveOwnEmployeeId(claims.uid)) !== claims.eid) return null;
  const state = await trackingState(claims.eid);
  return state.enabled && state.consented && state.onDuty ? claims : null;
}

export async function GET(request: NextRequest) {
  const hasCookie = !!request.cookies.get(LOCATION_PASS_COOKIE);
  if (!hasCookie) return inactive(request, false);
  if (!hit(`location-pass-ip:${clientIp(request)}`, 60, 60_000).allowed) return inactive(request, false);
  const claims = await activePass(request);
  if (!claims) return inactive(request, true);
  return NextResponse.json({ active: true, intervalSeconds: PING_INTERVAL_SECONDS });
}

export async function POST(request: NextRequest) {
  if (!request.cookies.get(LOCATION_PASS_COOKIE)) return inactive(request, false);
  if (!hit(`location-pass-ip:${clientIp(request)}`, 60, 60_000).allowed) {
    return NextResponse.json({ error: 'Too many requests' }, { status: 429 });
  }

  const body = await request.json().catch(() => null);
  const lat = Number(body?.latitude);
  const lon = Number(body?.longitude);
  const acc = body?.accuracy == null ? null : Number(body.accuracy);
  if (body?.latitude == null || body?.longitude == null || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    return NextResponse.json({ error: 'latitude and longitude are required' }, { status: 400 });
  }

  const claims = await activePass(request);
  if (!claims) return inactive(request, true);

  // Same one-a-minute limit (and key) as the signed-in ping route.
  if (!hit(`location-ping:${claims.eid}`, 1, 60_000).allowed) {
    return NextResponse.json({ active: true, recorded: false, reason: 'too soon', intervalSeconds: PING_INTERVAL_SECONDS });
  }
  await prisma.locationPing.create({
    data: {
      companyId: claims.cid,
      employeeId: claims.eid,
      recordedAt: new Date(),
      latitude: lat,
      longitude: lon,
      accuracyM: acc !== null && Number.isFinite(acc) ? Math.round(acc) : null,
    },
  });
  return NextResponse.json({ active: true, recorded: true, intervalSeconds: PING_INTERVAL_SECONDS });
}
