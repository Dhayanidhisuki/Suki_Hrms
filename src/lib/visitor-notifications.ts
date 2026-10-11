import { prisma } from '@/lib/prisma';
import { createInAppRow } from '@/lib/platform/notification/inapp';
import { resolveOwnEmployeeId } from '@/lib/reportingManager';

export type VisitorNotificationEvent =
  | 'VISITOR_SUBMITTED'
  | 'VISITOR_APPROVED'
  | 'VISITOR_REJECTED'
  | 'VISITOR_CHECKED_IN'
  | 'VISITOR_CHECKED_OUT'
  | 'VISITOR_OVERDUE'
  | 'VISITOR_QR_EXTENSION'
  | 'VISITOR_CHECKOUT_REMINDER'
  | 'GNR_CREATED'
  | 'GNR_AUTHORIZED'
  | 'GNR_INWARD'
  | 'GNR_OUTWARD';

interface NotifyOptions {
  companyId: number;
  event: VisitorNotificationEvent;
  recipients: { channel?: 'IN_APP' | 'EMAIL' | 'SMS' | 'WHATSAPP'; address: string }[];
  subject?: string;
  body?: string;
  visitorGatePassId?: number;
  gnrId?: number;
}

const EVENT_TITLES: Record<VisitorNotificationEvent, string> = {
  VISITOR_SUBMITTED: 'Visitor request submitted for approval',
  VISITOR_APPROVED: 'Visitor request approved',
  VISITOR_REJECTED: 'Visitor request rejected',
  VISITOR_CHECKED_IN: 'Visitor checked in',
  VISITOR_CHECKED_OUT: 'Visitor checked out',
  VISITOR_OVERDUE: 'Visitor overdue',
  VISITOR_QR_EXTENSION: 'QR extension',
  VISITOR_CHECKOUT_REMINDER: 'Visitor checkout reminder',
  GNR_CREATED: 'GNR created',
  GNR_AUTHORIZED: 'GNR authorized',
  GNR_INWARD: 'Material inward recorded',
  GNR_OUTWARD: 'Material outward recorded',
};

// SUBMITTED/APPROVED/REJECTED already deliver through the platform engine
// (notifyVisitorPass → VISITOR_PASS_* events with INAPP+EMAIL channels).
// Writing the bell row for those too would double the notification.
const PLATFORM_COVERED = new Set<VisitorNotificationEvent>([
  'VISITOR_SUBMITTED',
  'VISITOR_APPROVED',
  'VISITOR_REJECTED',
]);

const EVENT_LINK: Partial<Record<VisitorNotificationEvent, string>> = {
  VISITOR_CHECKED_IN: '/visitor/gate-inward',
  VISITOR_CHECKED_OUT: '/visitor/gate-outward',
  VISITOR_OVERDUE: '/reports/visitor/current-inside',
  VISITOR_QR_EXTENSION: '/visitor/pass',
  VISITOR_CHECKOUT_REMINDER: '/visitor/security-desk',
  GNR_CREATED: '/visitor/gnr',
  GNR_AUTHORIZED: '/visitor/gnr',
  GNR_INWARD: '/visitor/material-inward',
  GNR_OUTWARD: '/visitor/material-outward',
};

export function notifyVisitorEvent({ companyId, event, recipients, subject, body, visitorGatePassId, gnrId }: NotifyOptions) {
  const safeBody = body ?? EVENT_TITLES[event];
  const safeSubject = subject ?? EVENT_TITLES[event];

  const logs = recipients.map((r) => ({
    companyId,
    event,
    channel: r.channel ?? 'IN_APP',
    recipient: r.address,
    subject: safeSubject,
    body: safeBody,
    status: 'PENDING' as const,
    visitorGatePassId,
    gnrId,
  }));

  // Fire-and-forget: do not block the main transaction. The log table backs
  // the visitor module's own notifications page; mark IN_APP rows delivered
  // when the bell write below succeeds.
  prisma.visitorNotificationLog
    .createMany({ data: logs })
    .catch(() => {});

  // Real delivery: write the in-app inbox row for every IN_APP recipient that
  // resolves to a company user (addresses here are user emails).
  if (PLATFORM_COVERED.has(event)) return;
  const linkPath = EVENT_LINK[event] ?? null;
  for (const r of recipients) {
    if ((r.channel ?? 'IN_APP') !== 'IN_APP') continue;
    void (async () => {
      const user = await prisma.user.findFirst({
        where: { email: r.address, companyId, deletedAt: null },
        select: { id: true },
      });
      if (!user) return;
      const empId = await resolveOwnEmployeeId(user.id);
      await createInAppRow({
        companyId,
        recipientUserId: user.id,
        recipientEmpId: empId,
        eventCode: event,
        title: safeSubject,
        body: safeBody,
        linkPath,
      });
      // Reflect real delivery on the log rows just written.
      await prisma.visitorNotificationLog.updateMany({
        where: { companyId, event, recipient: r.address, status: 'PENDING' },
        data: { status: 'SENT', sentAt: new Date() },
      });
    })().catch(() => {});
  }
}
