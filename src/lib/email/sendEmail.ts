/**
 * Outgoing transactional email (password reset, etc.) — a dedicated,
 * minimal sender, separate from the in-app notification/delivery pipeline
 * (src/lib/platform/notification), which is built for audience-resolved,
 * audit-logged feed items (announcements, approvals). A password-reset
 * email is point-to-point and security-sensitive, not a feed item, so it
 * doesn't belong in that system.
 *
 * No SMTP_HOST set → logs the email to the console instead of sending it,
 * same "no provider configured" fallback the notification transport uses.
 * Set SMTP_HOST/PORT/USER/PASSWORD/FROM in .env and it starts sending for
 * real with no code changes.
 */

import nodemailer, { type Transporter } from 'nodemailer';

export interface SendEmailInput {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

let cachedTransporter: Transporter | null | undefined;

function getTransporter(): Transporter | null {
  if (cachedTransporter !== undefined) return cachedTransporter;

  const host = process.env.SMTP_HOST;
  if (!host) {
    cachedTransporter = null;
    return cachedTransporter;
  }

  cachedTransporter = nodemailer.createTransport({
    host,
    port: Number(process.env.SMTP_PORT ?? 587),
    secure: process.env.SMTP_SECURE === 'true',
    auth: process.env.SMTP_USER
      ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD }
      : undefined,
  });
  return cachedTransporter;
}

export async function sendEmail(input: SendEmailInput): Promise<{ ok: true } | { ok: false; error: string }> {
  const transporter = getTransporter();

  if (!transporter) {
    // Dev-safe fallback — no SMTP configured for this deployment yet.
    console.log(`[email] → ${input.to} | ${input.subject}\n${input.text}`);
    return { ok: true };
  }

  try {
    await transporter.sendMail({
      from: process.env.SMTP_FROM || process.env.SMTP_USER,
      to: input.to,
      subject: input.subject,
      text: input.text,
      html: input.html,
    });
    return { ok: true };
  } catch (err) {
    console.error('[email] send failed:', err);
    return { ok: false, error: err instanceof Error ? err.message : 'Unknown error' };
  }
}
