/**
 * Candidate portal links and thin wrappers kept for older call sites
 * (BRD §10.4, §10.6). Sending itself now lives in ./mailer — these delegate to
 * it, so every recruitment email goes through the same template lookup, real
 * mail transport and CommunicationLog entry.
 */

import { prisma } from '@/lib/prisma';
import { randomBytes } from 'crypto';
import { EVT, sendRecruitmentEmail } from './mailer';

export interface SendEmailArgs {
  candidateId: number;
  eventType: string; // e.g. 'Application Received', 'Interview Invitation', 'Rejection'
  toEmail: string;
  subject: string;
  body: string;
  emailTemplateId?: number | null;
}

/** Records an email that was composed elsewhere (manual entry). Marked as sent by hand. */
export async function logCommunication(args: SendEmailArgs): Promise<void> {
  await prisma.communicationLog.create({
    data: {
      candidateId: args.candidateId,
      emailTemplateId: args.emailTemplateId ?? null,
      eventType: args.eventType,
      toEmail: args.toEmail,
      subject: args.subject,
      body: args.body,
      status: 'Sent',
      triggeredBy: 'Manual',
      sentAt: new Date(),
    },
  });
}

/**
 * Ensure a candidate has an active portal link (BRD §10.6).
 * Returns the absolute portal URL. Creates a token if none exists or if the
 * existing one has expired. Origin is required to build the absolute URL.
 */
export async function ensurePortalLink(candidateId: number, origin: string): Promise<string> {
  const existing = await prisma.candidatePortalToken.findFirst({
    where: { candidateId, revokedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: 'desc' },
  });
  if (existing) return `${origin}/portal?t=${existing.token}`;

  const token = randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000); // 30 days
  await prisma.candidatePortalToken.create({
    data: { candidateId, token, expiresAt },
  });
  return `${origin}/portal?t=${token}`;
}

/**
 * Send the template for an event to a candidate. Returns true when a template
 * (the Email Template master, or the built-in default) was found and the email
 * was attempted — the CommunicationLog row says whether it actually went out.
 */
export async function sendTemplatedEmail(
  candidateId: number,
  eventCode: string,
  candidateEmail: string,
  candidateName: string,
  designationName?: string | null,
  companyName?: string | null,
  origin?: string,
): Promise<boolean> {
  const vars: Record<string, string> = { CandidateName: candidateName };
  if (designationName) vars.Designation = designationName;
  if (companyName) vars.CompanyName = companyName;
  if (origin) vars.PortalLink = await ensurePortalLink(candidateId, origin);
  const res = await sendRecruitmentEmail({ candidateId, event: eventCode, to: candidateEmail, vars, triggeredBy: 'Auto' });
  return res.status !== 'Skipped';
}

/** Rejection automation (BRD §10.4) — emails the candidate when they are rejected. */
export async function triggerRejectionEmail(
  candidateId: number,
  candidateEmail: string,
  candidateName: string,
  designationName?: string | null,
  companyName?: string | null,
): Promise<void> {
  await sendTemplatedEmail(candidateId, EVT.INTERVIEW_REJECTED, candidateEmail, candidateName, designationName, companyName);
}
