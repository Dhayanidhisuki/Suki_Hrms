/**
 * Outbound-mail transport for the platform notification engine. Registered at
 * boot (instrumentation.ts) only when a mail provider is configured — MS365
 * XOAUTH2 or classic SMTP, resolved by mailTransport.ts. Without one the
 * engine keeps its ConsoleTransport default and just logs deliveries.
 */

import { documentsForMail, type FileAttachment } from '@/lib/doc-templates/mail-attachments';
import type { NotificationTransport, TransportResult, DeliveryRow } from '@/lib/platform/notification/transport';
import { getMailTransport, mailFrom } from './mailTransport';
import { prisma } from '@/lib/prisma';
import { brandedMail, type InlineAttachment } from './branding';
import { resolveCopy } from './copy-recipients';

/** Strip markup to readable text (paragraph/line breaks kept). */
function plainText(s: string): string {
  return s
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Is this the first email delivery of its event instance? */
async function firstEmailOfEvent(d: DeliveryRow): Promise<boolean> {
  if (!d.correlationId) return true;
  const first = await prisma.notificationDelivery
    .findFirst({ where: { companyId: d.companyId, correlationId: d.correlationId, channel: 'EMAIL' }, orderBy: { id: 'asc' }, select: { id: true } })
    .catch(() => null);
  return !first || first.id === d.id;
}

/** "LEAVE_APPROVED" → "Leave Approved", the heading in the mail header. */
export function eventHeading(code: string): string {
  return code
    .toLowerCase()
    .split('_')
    .filter(Boolean)
    .map((w) => (w === 'wf' ? 'Workflow' : w === 'fnf' ? 'F&F' : w === 'ot' ? 'OT' : w[0].toUpperCase() + w.slice(1)))
    .join(' ');
}

export const smtpTransport: NotificationTransport = {
  async send(d: DeliveryRow): Promise<TransportResult> {
    const to = d.recipientAddress;
    if (!to) return { ok: false, permanent: true, code: 'NO_ADDRESS', text: 'No recipient address' };
    // Test addresses (example.com, *.test …) can never be delivered — don't hand them to the
    // mail server and retry four times; fail once, clearly.
    if (isReservedAddress(to)) {
      return { ok: false, permanent: true, code: 'RESERVED_DOMAIN', text: `Not sent — ${to.split('@')[1]} is a reserved test domain; give this person a real email address` };
    }
    try {
      const transporter = await getMailTransport();
      if (!transporter) {
        return { ok: false, permanent: true, code: 'NO_PROVIDER', text: 'No mail provider configured' };
      }
      let text = d.renderedBody ?? '';
      let html: string | undefined;
      let attachments: (InlineAttachment | FileAttachment)[] = [];
      let replyTo: string | undefined;
      let subject = d.renderedSubject ?? d.eventCode;
      let cc: string | undefined;
      let bcc: string | undefined;

      // Visitor-pass events get the branded layout, built from the live pass.
      if (d.eventCode.startsWith('VISITOR_PASS_') && d.sourceEntityType === 'VISITOR_PASS' && d.sourceEntityId) {
        const { buildVisitorPassNotificationMail } = await import('./visitorPassNotificationMail');
        const greetingLine = plainText(text).split('\n').find((l) => l.trim().length > 0);
        const mail = await buildVisitorPassNotificationMail({
          companyId: d.companyId,
          eventCode: d.eventCode,
          passId: Number(d.sourceEntityId),
          greetingLine,
        }).catch(() => null);
        if (mail) { html = mail.html; text = mail.text; attachments = mail.attachments; replyTo = mail.replyTo; subject = mail.subject; cc = mail.cc; bcc = mail.bcc; }
      }
      // Every other event: the company's branded layout (logo, colours, footer
      // from Masters → Mail Templates) around the template's body, with the
      // heading and CC / BCC the company set for this event.
      // A body stored with markup goes in as HTML; plain text is laid out.
      if (!html) {
        const hasMarkup = /<\/?(p|br|div|table|ul|ol|li|strong|b|h[1-6])\b/i.test(text);
        const extra = await prisma.mailTemplate
          .findUnique({
            where: { companyId_triggerCode: { companyId: d.companyId, triggerCode: d.eventCode } },
            select: { heading: true, cc: true, bcc: true, ccEmployeeIds: true, bccEmployeeIds: true },
          })
          .catch(() => null);
        const heading = extra?.heading.trim() || eventHeading(d.eventCode);
        const mail = await brandedMail(
          d.companyId,
          hasMarkup ? { heading, html: text, text: plainText(text) } : { heading, body: text },
        );
        html = mail.html;
        text = mail.text;
        attachments = mail.attachments;
        replyTo = mail.replyTo;
        if (extra) {
          cc = await resolveCopy(d.companyId, extra.cc, extra.ccEmployeeIds);
          bcc = await resolveCopy(d.companyId, extra.bcc, extra.bccEmployeeIds);
        }
      }
      // Documents this event attaches (Document Templates → Used in mails). A person's
      // own documents go only to that person: the delivery's recipient must be the
      // employee the event is about (subjectEmployeeId). Older payslip notices,
      // queued before that column existed, are matched by their correlation id
      // "payslip-<runId>-<employeeId>" (payroll/runs/[id]/lock).
      const toSubject = d.recipientType === 'EMPLOYEE' && d.recipientId != null && d.subjectEmployeeId === d.recipientId;
      const payslipOwner =
        d.recipientType === 'EMPLOYEE' && d.recipientId != null && d.sourceEntityType === 'PAYROLL_RUN' &&
        d.correlationId === `payslip-${d.sourceEntityId}-${d.recipientId}`;
      const owner = toSubject || payslipOwner ? d.recipientId : null;
      const docs = owner
        ? await documentsForMail({
            companyId: d.companyId,
            triggerCode: d.eventCode,
            employeeId: owner,
            sourceEntityType: d.sourceEntityType,
            sourceEntityId: d.sourceEntityId,
            already: attachments,
          }).catch(() => null)
        : null;
      if (docs?.failed.length && docs.onFailure === 'BLOCK') {
        return { ok: false, permanent: true, code: 'ATTACHMENT_MISSING', text: `${docs.failed.join(', ')} could not be attached` };
      }
      const personal = docs?.attachments ?? [];
      // One event goes out as one delivery per person; the CC / BCC copy rides
      // on the first of them only, so a CC'd person gets one copy, not one per recipient.
      if ((cc || bcc) && !(await firstEmailOfEvent(d))) {
        cc = undefined;
        bcc = undefined;
      }

      const from = await mailFrom();
      // A person's own document (payslip) goes to them only: the CC / BCC copy is sent
      // separately, without it.
      const splitCopy = personal.length > 0 && Boolean(cc || bcc);
      const info = await transporter.sendMail({
        from,
        to,
        ...(replyTo ? { replyTo } : {}),
        ...(!splitCopy && cc ? { cc } : {}),
        ...(!splitCopy && bcc ? { bcc } : {}),
        subject,
        text,
        ...(html ? { html } : {}),
        ...(attachments.length || personal.length ? { attachments: [...attachments, ...personal] } : {}),
      });
      if (splitCopy) {
        await transporter
          .sendMail({
            from,
            ...(cc ? { to: cc } : { to: bcc }),
            ...(cc && bcc ? { bcc } : {}),
            ...(replyTo ? { replyTo } : {}),
            subject,
            text,
            ...(html ? { html } : {}),
            ...(attachments.length ? { attachments } : {}),
          })
          .catch((e) => console.error('[mail] CC copy failed', d.eventCode, e instanceof Error ? e.message : e));
      }
      return { ok: true, gatewayMessageId: String(info.messageId ?? '') };
    } catch (err) {
      // Connection / sign-in / temporary (4xx) failures are retried; the server refusing the
      // message or recipient (5xx, e.g. "501 5.1.5 recipient address reserved") is final.
      const text = err instanceof Error ? err.message : 'SMTP send failed';
      return { ok: false, permanent: isHardRejection(err), code: 'SMTP_ERROR', text };
    }
  },
};

/** RFC 2606 / 6761 names that no real mailbox lives under. */
const RESERVED_DOMAIN = /(^|\.)(example\.(com|net|org)|example|test|invalid|localhost)$/i;

export function isReservedAddress(address: string): boolean {
  const domain = address.trim().split('@').pop() ?? '';
  return RESERVED_DOMAIN.test(domain.replace(/\.$/, ''));
}

/** A 5xx refusal of the message or a recipient — retrying cannot help. Sign-in (530/534/535) can be temporary. */
export function isHardRejection(err: unknown): boolean {
  const code = Number((err as { responseCode?: unknown } | null)?.responseCode);
  return Number.isFinite(code) && code >= 500 && code < 600 && ![530, 534, 535].includes(code);
}
