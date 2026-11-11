/**
 * POST /api/recruitment/communications/:id/resend
 * Sends the same subject and body again (to the same address) and records the
 * result as a new CommunicationLog row marked Manual. Used from the candidate's
 * email log, typically after a Failed send once the mail setup is fixed.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { sendEmail } from '@/lib/email/sendEmail';
import { isMailConfigured } from '@/lib/email/mailTransport';
import { MAIL_NOT_CONFIGURED, brandedEmail } from '@/lib/recruitment/mailer';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const original = await prisma.communicationLog.findUnique({ where: { id: parseInt(id) } });
  if (!original) return NextResponse.json({ error: 'Email record not found' }, { status: 404 });

  let status: 'Sent' | 'Failed' = 'Failed';
  let error: string | null = null;
  if (!(await isMailConfigured())) {
    error = MAIL_NOT_CONFIGURED;
  } else {
    // Re-sent in the candidate's company branding as it is today.
    const candidate = original.candidateId
      ? await prisma.candidate.findUnique({ where: { id: original.candidateId }, select: { companyId: true } })
      : null;
    const finished = await brandedEmail(original.eventType, original.body, candidate?.companyId ?? null);
    const res = await sendEmail({
      to: original.toEmail,
      replyTo: finished.replyTo,
      subject: original.subject,
      text: finished.textWithFooter,
      html: finished.html,
      attachments: finished.inline,
    });
    if (res.ok) status = 'Sent';
    else error = res.error;
  }

  const log = await prisma.communicationLog.create({
    data: {
      candidateId: original.candidateId,
      emailTemplateId: original.emailTemplateId,
      eventType: original.eventType,
      toEmail: original.toEmail,
      subject: original.subject,
      body: original.body,
      status,
      errorMessage: error ? error.slice(0, 500) : null,
      triggeredBy: 'Manual',
      createdById: Number(request.headers.get('x-user-id')) || null,
      sentAt: new Date(),
    },
  });

  // A resend does not carry the original attachment; say so rather than imply it did.
  const note = original.attachmentName ? ` (the attachment "${original.attachmentName}" is not re-sent — use Send on the offer instead)` : '';
  return NextResponse.json(
    { status, error, logId: log.id, note },
    { status: status === 'Failed' ? 502 : 200 },
  );
}
