/**
 * POST /api/auth/reset-password
 *   Body: { token: string, password: string }
 *
 *   Looks the token up by its hash (the raw token is never stored), checks
 *   it's unused and unexpired, sets the new password, and marks the token
 *   used so it can't be replayed. Same minimum-length rule as the logged-in
 *   self-service change-password route.
 */

import { NextRequest, NextResponse } from 'next/server';
import { createHash } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/prisma';
import { passwordPolicyError } from '@/lib/passwordPolicy';
import { revokeAllSessions } from '@/lib/session';
import { clientIp, hit } from '@/lib/rateLimit';
import { auditAuth } from '@/lib/audit/authAudit';

/**
 * GET /api/auth/reset-password?token=...
 *   Read-only check so the page can show "this link is invalid/expired"
 *   before the user fills in a new password, rather than only on submit.
 */
export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get('token') ?? '';
  if (!token) {
    return NextResponse.json({ valid: false });
  }
  const tokenHash = createHash('sha256').update(token).digest('hex');
  const resetToken = await prisma.passwordResetToken.findUnique({
    where: { tokenHash },
    select: { expiresAt: true, usedAt: true },
  });
  const valid = !!resetToken && !resetToken.usedAt && resetToken.expiresAt > new Date();
  return NextResponse.json({ valid });
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const token = typeof body?.token === 'string' ? body.token : '';
  const password = typeof body?.password === 'string' ? body.password : '';

  if (!token || !password) {
    return NextResponse.json({ error: 'Token and password are required' }, { status: 400 });
  }
  const limited = hit(`reset-ip:${clientIp(request)}`, 20, 15 * 60 * 1000);
  if (!limited.allowed) {
    return NextResponse.json({ error: 'Too many attempts. Try again later.' }, { status: 429 });
  }
  const policyError = passwordPolicyError(password);
  if (policyError) {
    return NextResponse.json({ error: policyError }, { status: 400 });
  }

  const tokenHash = createHash('sha256').update(token).digest('hex');
  const resetToken = await prisma.passwordResetToken.findUnique({
    where: { tokenHash },
    select: { id: true, userId: true, expiresAt: true, usedAt: true },
  });

  if (!resetToken || resetToken.usedAt || resetToken.expiresAt < new Date()) {
    return NextResponse.json({ error: 'This reset link is invalid or has expired. Request a new one.' }, { status: 400 });
  }

  const passwordHash = await bcrypt.hash(password, 12);

  await prisma.$transaction([
    prisma.user.update({ where: { id: resetToken.userId }, data: { passwordHash } }),
    prisma.passwordResetToken.update({ where: { id: resetToken.id }, data: { usedAt: new Date() } }),
  ]);
  // A reset ends every existing session of this user (security audit H1), and
  // any other reset links still outstanding for them stop working.
  await prisma.passwordResetToken.updateMany({ where: { userId: resetToken.userId, usedAt: null }, data: { usedAt: new Date() } });
  await revokeAllSessions(resetToken.userId);
  const owner = await prisma.user.findUnique({ where: { id: resetToken.userId }, select: { email: true, companyId: true } });
  await auditAuth(request, { action: 'PASSWORD_RESET', userId: resetToken.userId, companyId: owner?.companyId ?? null, ref: owner?.email ?? null, remark: 'Password reset by e-mailed link' });

  return NextResponse.json({ reset: true });
}
