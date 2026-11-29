/**
 * Field tracking — the signed-in employee's own side.
 *
 * GET  /api/ess/location  → { enabled, consented, onDuty, intervalSeconds }
 *      Whether this browser should be sending positions right now. While
 *      it should, the reply also sets the location pass cookie
 *      (src/lib/locationPass.ts) so positions keep flowing from the sign-in
 *      page after the idle sign-out; otherwise it clears that cookie.
 * POST /api/ess/location  { agree: boolean }
 *      Record (or withdraw) the employee's consent to on-duty location
 *      sharing. Without consent nothing is recorded.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { resolveOwnEmployeeId } from '@/lib/reportingManager';
import { PING_INTERVAL_SECONDS, trackingState } from '@/lib/locationTracking';
import { verifyTokenNode } from '@/lib/jwt';
import { SESSION_COOKIE, sessionCookieOptions } from '@/lib/session';
import { LOCATION_PASS_COOKIE, locationPassCookieOptions, signLocationPass } from '@/lib/locationPass';

async function ownEmployee(request: NextRequest) {
  const userId = Number(request.headers.get('x-user-id'));
  const scope = getCompanyId(request);
  if ('error' in scope) return { error: scope.error, noEmployee: false };
  const employeeId = userId ? await resolveOwnEmployeeId(userId) : null;
  // `noEmployee`: a signed-in login that is not an employee (an admin-only account).
  if (!employeeId) return { error: NextResponse.json({ error: 'No linked employee record' }, { status: 403 }), noEmployee: !!userId };
  return { employeeId, companyId: scope.companyId };
}

export async function GET(request: NextRequest) {
  const own = await ownEmployee(request);
  const cookie = locationPassCookieOptions(sessionCookieOptions(request.url).secure);
  if ('error' in own) {
    if (!own.noEmployee) return own.error;
    // The app shell asks this for every login, every minute. A login with no
    // employee record has nothing to track: say "off" instead of 403, so the
    // browser console and the server log stay clean. Any pass cookie is withdrawn.
    const off = NextResponse.json({ enabled: false, consented: false, consentAt: null, onDuty: false, intervalSeconds: PING_INTERVAL_SECONDS });
    off.cookies.set(LOCATION_PASS_COOKIE, '', { ...cookie, maxAge: 0 });
    return off;
  }
  const state = await trackingState(own.employeeId);
  const res = NextResponse.json(state);

  const session = verifyTokenNode(request.cookies.get(SESSION_COOKIE)?.value ?? '');
  const pass = state.enabled && state.consented && state.onDuty && session && Number(session.userId) === Number(request.headers.get('x-user-id'))
    ? signLocationPass(session, own.employeeId, own.companyId)
    : null;
  if (pass) res.cookies.set(LOCATION_PASS_COOKIE, pass.token, { ...cookie, maxAge: pass.maxAge });
  // The pass cookie is path-scoped, so it is not visible here: always withdraw it when none is due
  // (also covers another user signing in on the same browser).
  else res.cookies.set(LOCATION_PASS_COOKIE, '', { ...cookie, maxAge: 0 });
  return res;
}

export async function POST(request: NextRequest) {
  const own = await ownEmployee(request);
  if ('error' in own) return own.error;
  const body = await request.json().catch(() => null);
  if (typeof body?.agree !== 'boolean') return NextResponse.json({ error: 'agree (true/false) is required' }, { status: 400 });
  await prisma.employee.update({
    where: { id: own.employeeId },
    data: { locationConsentAt: body.agree ? new Date() : null },
  });
  return NextResponse.json(await trackingState(own.employeeId));
}
