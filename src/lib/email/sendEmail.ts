/**
 * Outgoing transactional email (password reset, visitor passes, etc.) — a
 * dedicated, minimal sender, separate from the in-app notification/delivery
 * pipeline (src/lib/platform/notification), which is built for
 * audience-resolved, audit-logged feed items (announcements, approvals).
 * Point-to-point mail like a gate badge doesn't belong in that system.
 *
 * Provider is resolved by mailTransport.ts: MS365 XOAUTH2 when MS365_* envs
 * are set, classic SMTP when SMTP_HOST is set. Neither → logs to the console.
 */

import type { Transporter } from 'nodemailer';
import { getMailTransport, mailFrom } from './mailTransport';

export interface SendEmailInput {
  to: string;
  cc?: string;
  bcc?: string;
  /** Where replies go, when the sending mailbox does not read them. */
  replyTo?: string;
  subject: string;
  text: string;
  html?: string;
  attachments?: { filename: string; content: Buffer; contentType?: string; cid?: string }[];
  /** Body carries a secret (reset link, credentials) — never log it. */
  sensitive?: boolean;
}

export async function sendEmail(input: SendEmailInput): Promise<{ ok: true } | { ok: false; error: string }> {
  let transporter: Transporter | null = null;
  try {
    transporter = await getMailTransport();
  } catch (err) {
    console.error('[email] transport init failed:', err);
    return { ok: false, error: err instanceof Error ? err.message : 'Transport init failed' };
  }

  if (!transporter) {
    // No mail provider configured for this deployment. Security audit
    // 2026-11-07 (M10): the body (reset links, passwords) is printed only in
    // development and never for sensitive mail; production logs a one-liner.
    if (process.env.NODE_ENV !== 'production' && !input.sensitive) {
      console.log(`[email] → ${input.to} | ${input.subject}\n${input.text}`);
    } else {
      console.warn(`[email] not sent — no mail provider configured (to: ${input.to}, subject: ${input.subject})`);
    }
    return { ok: true };
  }

  try {
    await transporter.sendMail({
      from: await mailFrom(),
      to: input.to,
      ...(input.cc ? { cc: input.cc } : {}),
      ...(input.bcc ? { bcc: input.bcc } : {}),
      ...(input.replyTo ? { replyTo: input.replyTo } : {}),
      subject: input.subject,
      text: input.text,
      html: input.html,
      attachments: input.attachments,
    });
    return { ok: true };
  } catch (err) {
    console.error('[email] send failed:', err);
    return { ok: false, error: err instanceof Error ? err.message : 'Unknown error' };
  }
}
