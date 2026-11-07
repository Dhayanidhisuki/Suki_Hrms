/**
 * POST /api/auth/refresh
 *
 * Renews the session token while the user is actually active (security audit
 * 2026-11-07, H1). The browser's SessionGuard calls this only after real
 * keyboard / mouse / touch activity, so background polling never keeps an
 * idle session alive. proxy.ts has already checked the session against the
 * User row before this handler runs; here the token is re-signed with the
 * same claims (same sign-in time `at`, so the 12-hour absolute limit holds)
 * and a fresh 30-minute expiry.
 */

import { NextRequest, NextResponse } from 'next/server';
import { signTokenNode, verifyTokenNode } from '@/lib/jwt';
import { SESSION_COOKIE, sessionCookieOptions } from '@/lib/session';

export async function POST(request: NextRequest) {
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  const payload = token ? verifyTokenNode(token) : null;
  if (!payload || !request.headers.get('x-user-id')) {
    return NextResponse.json({ error: 'Session expired' }, { status: 401, headers: { 'x-session-expired': '1' } });
  }
  const response = NextResponse.json({ ok: true, expiresInSeconds: 30 * 60 });
  response.cookies.set(SESSION_COOKIE, signTokenNode(payload), sessionCookieOptions(request.url));
  return response;
}
