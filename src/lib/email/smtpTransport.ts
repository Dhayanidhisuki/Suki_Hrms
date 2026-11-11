/**
 * Outbound-mail transport for the platform notification engine. Registered at
 * boot (instrumentation.ts) only when a mail provider is configured — MS365
 * XOAUTH2 or classic SMTP, resolved by mailTransport.ts. Without one the
 * engine keeps its ConsoleTransport default and just logs deliveries.
 */

import type { NotificationTransport, TransportResult, DeliveryRow } from '@/lib/platform/notification/transport';
import { getMailTransport, mailFrom } from './mailTransport';
import { brandedMail, type InlineAttachment } from './branding';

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
    try {
      const transporter = await getMailTransport();
      if (!transporter) {
        return { ok: false, permanent: true, code: 'NO_PROVIDER', text: 'No mail provider configured' };
      }
      let text = d.renderedBody ?? '';
      let html: string | undefined;
      let attachments: InlineAttachment[] = [];
      let replyTo: string | undefined;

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
        if (mail) { html = mail.html; text = mail.text; attachments = mail.attachments; replyTo = mail.replyTo; }
      }
      // Every other event: the company's branded layout (logo, colours, footer
      // from Masters → Mail Templates) around the template's body. A body
      // stored with markup goes in as HTML; plain text is laid out.
      if (!html) {
        const hasMarkup = /<\/?(p|br|div|table|ul|ol|li|strong|b|h[1-6])\b/i.test(text);
        const heading = eventHeading(d.eventCode);
        const mail = await brandedMail(
          d.companyId,
          hasMarkup ? { heading, html: text, text: plainText(text) } : { heading, body: text },
        );
        html = mail.html;
        text = mail.text;
        attachments = mail.attachments;
        replyTo = mail.replyTo;
      }

      const info = await transporter.sendMail({
        from: await mailFrom(),
        to,
        ...(replyTo ? { replyTo } : {}),
        subject: d.renderedSubject ?? d.eventCode,
        text,
        ...(html ? { html } : {}),
        ...(attachments.length ? { attachments } : {}),
      });
      return { ok: true, gatewayMessageId: String(info.messageId ?? '') };
    } catch (err) {
      // Connection/auth failures are retryable; a hard rejection isn't.
      return { ok: false, permanent: false, code: 'SMTP_ERROR', text: err instanceof Error ? err.message : 'SMTP send failed' };
    }
  },
};
