/**
 * Security alert emails (security audit 2026-11-07, monitoring).
 *
 * Sent to SECURITY_ALERT_EMAIL (comma-separated) when set; otherwise only
 * written to the server log. Never includes a password or token.
 *  - an account is locked after repeated wrong passwords;
 *  - a superadmin signs in (rare, and the most powerful account).
 */

import { sendEmail } from './email/sendEmail';

function recipients(): string[] {
  return (process.env.SECURITY_ALERT_EMAIL ?? '').split(',').map((s) => s.trim()).filter(Boolean);
}

export async function securityAlert(subject: string, lines: string[]): Promise<void> {
  const body = [...lines, '', `Server: ${process.env.APP_BASE_URL || process.env.NEXTAUTH_URL || 'unknown'}`, `Time (UTC): ${new Date().toISOString()}`].join('\n');
  console.warn(`[security-alert] ${subject} — ${lines.join(' | ')}`);
  const to = recipients();
  if (to.length === 0) return;
  try {
    await sendEmail({ to: to.join(','), subject: `[Suki HRMS security] ${subject}`, text: body, sensitive: true });
  } catch (err) {
    console.error('[security-alert] could not send alert email', err);
  }
}
