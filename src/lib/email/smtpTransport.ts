/**
 * Outbound-mail transport for the platform notification engine. Registered at
 * boot (instrumentation.ts) only when a mail provider is configured — MS365
 * XOAUTH2 or classic SMTP, resolved by mailTransport.ts. Without one the
 * engine keeps its ConsoleTransport default and just logs deliveries.
 */

import type { NotificationTransport, TransportResult, DeliveryRow } from '@/lib/platform/notification/transport';
import { getMailTransport, mailFrom } from './mailTransport';

export const smtpTransport: NotificationTransport = {
  async send(d: DeliveryRow): Promise<TransportResult> {
    const to = d.recipientAddress;
    if (!to) return { ok: false, permanent: true, code: 'NO_ADDRESS', text: 'No recipient address' };
    try {
      const transporter = await getMailTransport();
      if (!transporter) {
        return { ok: false, permanent: true, code: 'NO_PROVIDER', text: 'No mail provider configured' };
      }
      const info = await transporter.sendMail({
        from: mailFrom(),
        to,
        subject: d.renderedSubject ?? d.eventCode,
        text: d.renderedBody ?? '',
      });
      return { ok: true, gatewayMessageId: String(info.messageId ?? '') };
    } catch (err) {
      // Connection/auth failures are retryable; a hard rejection isn't.
      return { ok: false, permanent: false, code: 'SMTP_ERROR', text: err instanceof Error ? err.message : 'SMTP send failed' };
    }
  },
};
