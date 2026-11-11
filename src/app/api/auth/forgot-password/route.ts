/**
 * POST /api/auth/forgot-password
 *   Body: { email: string }
 *
 *   Always responds the same way regardless of whether the email matches an
 *   account — a different response would let someone probe which emails are
 *   registered (user enumeration). If it does match an active, non-deleted
 *   user, a single-use reset link is emailed via src/lib/email/sendEmail.
 *
 *   Security audit 2026-11-07:
 *   - M1: the link is built ONLY from APP_BASE_URL / NEXTAUTH_URL, never from
 *     the request's Host header, so an attacker cannot make the real email
 *     point at their own site. In production with neither set, no email is
 *     sent (and the server logs why).
 *   - M2: at most 3 reset emails per address per hour, 20 requests per IP per
 *     15 minutes; the email is sent in the background so response time does
 *     not reveal whether the address exists.
 */

import { NextRequest, NextResponse } from 'next/server';
import { randomBytes, createHash } from 'node:crypto';
import { prisma } from '@/lib/prisma';
import { sendEmail } from '@/lib/email/sendEmail';
import { renderSystemMail } from '@/lib/email/mail-template';
import { clientIp, hit } from '@/lib/rateLimit';
import { appBaseUrl } from '@/lib/appBaseUrl';

const TOKEN_TTL_MS = 60 * 60 * 1000; // 1 hour

const GENERIC_RESPONSE = { message: 'If that email has an account, a password reset link has been sent.' };

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const email = typeof body?.email === 'string' ? body.email.trim() : '';

  if (!email) {
    return NextResponse.json({ error: 'Email is required' }, { status: 400 });
  }

  const ipHit = hit(`forgot-ip:${clientIp(request)}`, 20, 15 * 60 * 1000);
  if (!ipHit.allowed) {
    return NextResponse.json({ error: 'Too many requests. Try again later.' }, { status: 429, headers: { 'Retry-After': String(ipHit.retryAfterSeconds) } });
  }
  // Per-address cap: over it, answer exactly as usual but send nothing.
  const addressHit = hit(`forgot-email:${email.toLowerCase()}`, 3, 60 * 60 * 1000);

  const baseUrl = appBaseUrl();
  if (!baseUrl) {
    console.error('[forgot-password] APP_BASE_URL / NEXTAUTH_URL is not set — refusing to build a reset link from the request Host header.');
    return NextResponse.json(GENERIC_RESPONSE);
  }

  if (addressHit.allowed) {
    void issueResetLink(email, baseUrl).catch((err) => console.error('[forgot-password] could not send reset email', err));
  }
  return NextResponse.json(GENERIC_RESPONSE);
}

async function issueResetLink(email: string, baseUrl: string) {
  const user = await prisma.user.findFirst({
    where: { email, isActive: true, deletedAt: null },
    select: { id: true, email: true, companyId: true },
  });
  if (!user) return;

  const rawToken = randomBytes(32).toString('hex');
  const tokenHash = createHash('sha256').update(rawToken).digest('hex');

  await prisma.passwordResetToken.create({
    data: {
      userId: user.id,
      tokenHash,
      expiresAt: new Date(Date.now() + TOKEN_TTL_MS),
    },
  });

  const resetLink = `${baseUrl}/reset-password?token=${rawToken}`;

  // The user's own company wording and branding (Masters → Mail Templates).
  // This mail can't be switched off — users would be locked out.
  const mail = await renderSystemMail(user.companyId, 'AUTH_PASSWORD_RESET', { UserEmail: user.email }, {
    button: { label: 'Reset your password', url: resetLink },
  });
  if (!mail) return;
  await sendEmail({
    to: user.email,
    subject: mail.subject,
    text: mail.text,
    html: mail.html,
    attachments: mail.attachments,
    ...(mail.replyTo ? { replyTo: mail.replyTo } : {}),
    sensitive: true,
  });
}
