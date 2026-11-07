/**
 * POST /api/auth/change-password
 *   Self-service password change for ANY logged-in user (admin, HR, ESS) —
 *   the only password path today is an admin resetting someone else's via
 *   PATCH /api/admin/users/[id]. Requires the current password so a stolen
 *   session can't quietly rotate credentials.
 *
 *   Body: { currentPassword: string, newPassword: string }
 *
 *   proxy.ts now covers this route (it used to sit outside the matcher, so
 *   x-user-id came from the client and the feature always 401'd). Changing
 *   the password ends every other session of this user; this browser gets a
 *   fresh token so it stays signed in.
 */

import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/prisma';
import { signTokenNode, verifyTokenNode } from '@/lib/jwt';
import { SESSION_COOKIE, invalidateSessionCache, passwordFingerprint, revokeAllSessions, readSessionVersion, sessionCookieOptions } from '@/lib/session';
import { hit } from '@/lib/rateLimit';
import { passwordPolicyError } from '@/lib/passwordPolicy';

export async function POST(request: NextRequest) {
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
  }

  const limited = hit(`change-pw:${userId}`, 5, 15 * 60 * 1000);
  if (!limited.allowed) {
    return NextResponse.json({ error: 'Too many attempts. Try again later.' }, { status: 429, headers: { 'Retry-After': String(limited.retryAfterSeconds) } });
  }

  const body = await request.json().catch(() => null);
  const currentPassword = typeof body?.currentPassword === 'string' ? body.currentPassword : '';
  const newPassword = typeof body?.newPassword === 'string' ? body.newPassword : '';

  if (!currentPassword || !newPassword) {
    return NextResponse.json({ error: 'currentPassword and newPassword are required' }, { status: 400 });
  }
  const policyError = passwordPolicyError(newPassword);
  if (policyError) {
    return NextResponse.json({ error: policyError }, { status: 400 });
  }

  const user = await prisma.user.findFirst({ where: { id: userId, deletedAt: null }, select: { id: true, passwordHash: true } });
  if (!user) {
    return NextResponse.json({ error: 'User not found' }, { status: 404 });
  }

  const match = await bcrypt.compare(currentPassword, user.passwordHash);
  if (!match) {
    return NextResponse.json({ error: 'Current password is incorrect' }, { status: 400 });
  }

  const passwordHash = await bcrypt.hash(newPassword, 12);
  await prisma.user.update({ where: { id: user.id }, data: { passwordHash } });
  await revokeAllSessions(user.id);
  invalidateSessionCache(user.id);

  // Keep this browser signed in: re-sign its token with the new password
  // fingerprint and session version (same sign-in time, so the 12-hour cap holds).
  const response = NextResponse.json({ changed: true });
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  const payload = token ? verifyTokenNode(token) : null;
  if (payload) {
    response.cookies.set(
      SESSION_COOKIE,
      signTokenNode({ ...payload, pv: passwordFingerprint(passwordHash), sv: await readSessionVersion(user.id) }),
      sessionCookieOptions(request.url)
    );
  }
  return response;
}
