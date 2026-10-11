/**
 * Client-side notification presentation helpers — shared by the topbar bell
 * (NotificationDropdown), the /notifications history page, and anywhere else
 * that renders NotificationInApp rows. Server delivery logic lives in
 * src/lib/platform/notification/; this file is pure and import-free so it is
 * safe in client components.
 */

/** A row from /api/platform/notification/inbox (NotificationInApp). */
export interface InAppNotification {
  id: number;
  eventCode: string;
  title: string;
  body: string | null;
  linkPath: string | null;
  isRead: boolean;
  createdAt: string;
}

// Only the codes whose raw form reads badly. Anything unmapped falls back to
// a title-cased version of the code, so a newly added event still renders
// sensibly without a deploy.
const EVENT_LABELS: Record<string, string> = {
  VISITOR_SUBMITTED: 'Visitor Submitted',
  VISITOR_APPROVED: 'Visitor Approved',
  VISITOR_REJECTED: 'Visitor Rejected',
  VISITOR_CHECKED_IN: 'Checked In',
  VISITOR_CHECKED_OUT: 'Checked Out',
  VISITOR_OVERDUE: 'Visitor Overdue',
  GNR_CREATED: 'GNR Created',
  GNR_AUTHORIZED: 'GNR Authorized',
  GNR_INWARD: 'GNR Inward',
  GNR_OUTWARD: 'GNR Outward',
  ANNOUNCEMENT_PUBLISHED: 'Announcement',
  LEAVE_CONFLICT: 'Punch on leave day',
  LEAVE_CONFLICT_RESOLVED: 'Leave day reviewed',
};

export function eventLabel(code: string): string {
  return EVENT_LABELS[code] ?? code.toLowerCase().split('_').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}

/**
 * Where a notification takes the reader. The event's own linkPath (set by
 * the module that raised it) wins; otherwise the module is inferred from
 * the event code so an older row without a link still lands somewhere
 * useful: a SUBMITTED event goes to the approver's queue, an outcome event
 * to the employee's own page.
 */
const MODULE_ROUTES: Record<string, { queue: string; mine: string }> = {
  LEAVE: { queue: '/approvals/workforce/leave', mine: '/ess/leave' },
  PERMISSION: { queue: '/approvals/workforce/permission', mine: '/ess/permission' },
  MISPUNCH: { queue: '/approvals/workforce/mispunch', mine: '/ess/mis-punch' },
  OT: { queue: '/approvals/workforce/overtime', mine: '/ess/ot-request' },
  COMP_OFF: { queue: '/workforce/comp-off-request', mine: '/ess/comp-off' },
  SHIFT_CHANGE: { queue: '/workforce/shift-change-request', mine: '/ess/shift-change' },
  WFH: { queue: '/approvals/workforce/wfh', mine: '/ess/wfh' },
  ON_DUTY: { queue: '/approvals/workforce/on-duty', mine: '/ess/on-duty' },
  VISITOR_PASS: { queue: '/ess/visitor-approval', mine: '/ess/visitor-request' },
  VISITOR: { queue: '/ess/visitor-approval', mine: '/ess/visitor-request' },
  ANNOUNCEMENT: { queue: '/ess/announcements', mine: '/ess/announcements' },
  PAYSLIP: { queue: '/ess/payslip', mine: '/ess/payslip' },
};

export function routeFor(n: Pick<InAppNotification, 'eventCode' | 'linkPath'>): string | null {
  if (n.linkPath) return n.linkPath;
  const match = Object.keys(MODULE_ROUTES)
    .sort((a, b) => b.length - a.length)
    .find((k) => n.eventCode.startsWith(`${k}_`));
  if (!match) return null;
  const action = n.eventCode.slice(match.length + 1);
  return action === 'SUBMITTED' || action === 'CONFLICT' ? MODULE_ROUTES[match].queue : MODULE_ROUTES[match].mine;
}

/**
 * Which useToast() method every notification pops as — every event code
 * gets a toast now, not just outcome events; only the tone varies:
 *   success — an approval
 *   error   — a rejection
 *   warning — sent back for changes (not a flat rejection)
 *   info    — everything else (submitted, cancelled, reminders, document/
 *             training/visitor/workflow-admin activity, announcements, ...)
 */
export function toastMethodFor(eventCode: string): 'success' | 'error' | 'warning' | 'info' {
  if (eventCode.endsWith('_APPROVED')) return 'success';
  if (eventCode.endsWith('_REJECTED')) return 'error';
  if (eventCode.endsWith('_RETURNED')) return 'warning';
  return 'info';
}

/** "just now" | "5m ago" | "3h ago" | "2d ago" | locale date for older. */
export function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.round(diff / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  if (d < 7) return `${d}d ago`;
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}
