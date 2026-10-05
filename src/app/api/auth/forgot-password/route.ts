/**
 * POST /api/auth/forgot-password
 *   Body: { email: string }
 *
 *   Always responds the same way regardless of whether the email matches an
 *   account — a different response would let someone probe which emails are
 *   registered (user enumeration). If it does match an active, non-deleted
 *   user, a single-use reset link is emailed via src/lib/email/sendEmail.
 */

import { NextRequest, NextResponse } from 'next/server';
import { randomBytes, createHash } from 'node:crypto';
import { prisma } from '@/lib/prisma';
import { sendEmail } from '@/lib/email/sendEmail';

const TOKEN_TTL_MS = 60 * 60 * 1000; // 1 hour

const GENERIC_RESPONSE = { message: 'If that email has an account, a password reset link has been sent.' };

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const email = typeof body?.email === 'string' ? body.email.trim() : '';

  if (!email) {
    return NextResponse.json({ error: 'Email is required' }, { status: 400 });
  }

  const user = await prisma.user.findFirst({
    where: { email, isActive: true, deletedAt: null },
    select: { id: true, email: true },
  });

  // Same response whether or not a user was found.
  if (!user) {
    return NextResponse.json(GENERIC_RESPONSE);
  }

  const rawToken = randomBytes(32).toString('hex');
  const tokenHash = createHash('sha256').update(rawToken).digest('hex');

  await prisma.passwordResetToken.create({
    data: {
      userId: user.id,
      tokenHash,
      expiresAt: new Date(Date.now() + TOKEN_TTL_MS),
    },
  });

  const baseUrl = process.env.NEXTAUTH_URL || request.nextUrl.origin;
  const resetLink = `${baseUrl}/reset-password?token=${rawToken}`;

  await sendEmail({
    to: user.email,
    subject: 'Reset your Suki HRMS password',
    text: `We received a request to reset your Suki HRMS password.\n\nReset it here (valid for 1 hour): ${resetLink}\n\nIf you didn't request this, you can ignore this email — your password won't change.`,
    html: `<p>We received a request to reset your Suki HRMS password.</p><p><a href="${resetLink}">Reset your password</a> (valid for 1 hour).</p><p>If you didn't request this, you can ignore this email — your password won't change.</p>`,
  });

  return NextResponse.json(GENERIC_RESPONSE);
}
