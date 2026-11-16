/**
 * POST /api/auth/logout
 * Clears the "hrms-token" cookie AND revokes the session server-side
 * (security audit 2026-11-07, H1): User.sessionVersion is bumped, so this
 * token — and every other session of the same user, on any device — stops
 * working immediately, even if someone copied it.
 *   ?scope=device  — the Sign Out button (2026-11-16): this browser only. A
 *                    login shared by several HR staff was signing all of them
 *                    out mid-work whenever one pressed Sign Out. The token
 *                    still dies at its 30-minute expiry; changing / resetting
 *                    the password still ends every session.
 *   ?scope=browser — idle timeout or a reopened tab (see below).
 */

import { NextRequest, NextResponse } from 'next/server';
import { verifyTokenNode } from '@/lib/jwt';
import { SESSION_COOKIE, revokeAllSessions, sessionCookieOptions } from '@/lib/session';
import { auditAuth } from '@/lib/audit/authAudit';
import { LOCATION_PASS_COOKIE, locationPassCookieOptions } from '@/lib/locationPass';

export async function POST(request: NextRequest) {
  // ?scope=browser — idle timeout or a reopened tab: clear this browser's
  // cookie only, so the user's session on their phone etc. is not ended too.
  // The token itself dies at its 30-minute expiry.
  const scope = request.nextUrl.searchParams.get('scope');
  const browserOnly = scope === 'browser';
  const thisDevice = scope === 'device';
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  const payload = token ? verifyTokenNode(token) : null;
  if (payload?.userId && !browserOnly && !thisDevice) await revokeAllSessions(Number(payload.userId));
  if (payload?.userId) {
    await auditAuth(request, {
      action: 'LOGOUT', userId: Number(payload.userId), companyId: payload.companyId != null ? Number(payload.companyId) : null,
      remark: browserOnly ? 'Signed out in this browser (idle timeout or closed tab)' : thisDevice ? 'Signed out in this browser' : 'Signed out everywhere',
    });
  }

  const response = NextResponse.json({ message: 'Logged out' });
  response.cookies.set(SESSION_COOKIE, '', { ...sessionCookieOptions(request.url), maxAge: 0 });
  // The Sign Out button also ends on-duty location sharing from this browser. An idle
  // sign-out (scope=browser) keeps the location pass: it can only add location points.
  if (!browserOnly) {
    response.cookies.set(LOCATION_PASS_COOKIE, '', { ...locationPassCookieOptions(sessionCookieOptions(request.url).secure), maxAge: 0 });
  }
  return response;
}
