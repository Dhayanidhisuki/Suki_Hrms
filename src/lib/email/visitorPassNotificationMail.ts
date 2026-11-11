/**
 * Mail for the visitor-pass notification events (submitted, approved,
 * rejected, cancelled) that go to the host / requester / approver.
 *
 * The wording is the company's own from Masters → Mail Templates (catalog
 * triggers VISITOR_PASS_*), and the details table, status chip and button are
 * drawn from the live pass, so the mail always matches the pass (including the
 * gate, which the notification context doesn't carry).
 */

import { prisma } from '@/lib/prisma';
import { renderSystemMail, type RenderedMail } from './mail-template';

type Action = 'SUBMITTED' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
type Tone = 'success' | 'danger' | 'warning' | 'neutral';

const BLOCKS: Record<Action, { status: { text: string; tone: Tone }; button: string }> = {
  SUBMITTED: { status: { text: 'Pending approval', tone: 'warning' }, button: 'Review request' },
  APPROVED: { status: { text: 'Approved', tone: 'success' }, button: 'View my visitors' },
  REJECTED: { status: { text: 'Rejected', tone: 'danger' }, button: 'View my visitors' },
  CANCELLED: { status: { text: 'Cancelled', tone: 'neutral' }, button: 'View my visitors' },
};

const fmtDate = (d: Date) => d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
const fmtTime = (d: Date) => d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });

/** Returns null when the event/pass can't be resolved — the caller falls back to the notification text. */
export async function buildVisitorPassNotificationMail(opts: {
  companyId: number;
  eventCode: string;
  passId: number;
  /** First line of the rendered notification body, e.g. "Dear Roshini," — used as {{Greeting}}. */
  greetingLine?: string;
}): Promise<RenderedMail | null> {
  const action = opts.eventCode.replace('VISITOR_PASS_', '') as Action;
  const block = BLOCKS[action];
  if (!block) return null;

  const pass = await prisma.visitorGatePass.findFirst({
    where: { id: opts.passId, companyId: opts.companyId },
    include: { personToMeet: { select: { firstName: true, lastName: true } } },
  });
  if (!pass) return null;
  const gate = pass.gateId
    ? await prisma.visitorGate.findUnique({ where: { id: pass.gateId }, select: { name: true } })
    : null;

  const host = `${pass.personToMeet.firstName} ${pass.personToMeet.lastName}`.trim();
  const rows = [
    { label: 'Visitor', value: pass.visitorName },
    { label: 'Pass No', value: pass.gatePassNo },
    { label: 'To meet', value: host },
    { label: 'Date', value: fmtDate(pass.visitDate) },
    { label: 'Time', value: `${pass.plannedInTime ?? fmtTime(pass.validFrom)} – ${pass.plannedOutTime ?? fmtTime(pass.validTo)}` },
    { label: 'Gate', value: gate?.name ?? '—' },
    { label: 'Purpose', value: pass.purposeValue ?? '—' },
    ...(action === 'REJECTED' && pass.rejectionReason ? [{ label: 'Reason', value: pass.rejectionReason }] : []),
  ];

  const base = (process.env.APP_BASE_URL ?? '').replace(/\/+$/, '');
  const path = action === 'SUBMITTED' ? '/approvals/visitor/pass' : '/ess/visitor-request';

  return renderSystemMail(opts.companyId, `VISITOR_PASS_${action}`, {
    Greeting: (opts.greetingLine ?? '').trim() || 'Hello,',
    VisitorName: pass.visitorName,
    PassNo: pass.gatePassNo,
    HostName: host,
    VisitDate: fmtDate(pass.visitDate),
    Gate: gate?.name ?? '',
  }, {
    status: block.status,
    details: rows,
    ...(base ? { button: { label: block.button, url: `${base}${path}` } } : {}),
  });
}
