/**
 * Branded mail for the visitor-pass notification events (submitted, approved,
 * rejected, cancelled) that go to the host / requester / approver.
 *
 * The notification engine renders a template body into plain text and hands
 * that to the SMTP transport; a template stored with <p>/<br> markup therefore
 * arrived with the tags showing. For these events the details are instead read
 * live from the pass, so the mail is a proper layout and always matches the
 * pass (including the gate, which the stored templates don't carry).
 */

import { prisma } from '@/lib/prisma';
import { visitorMailHtml } from '@/lib/visitor-mail';
import { brandAttachments, getMailBrand, type InlineAttachment } from '@/lib/email/branding';
import { footerText } from '@/lib/email/layout';

type Action = 'SUBMITTED' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
type Tone = 'success' | 'danger' | 'warning' | 'neutral';

const COPY: Record<Action, { heading: string; badge: { text: string; tone: Tone }; intro: string; footer: string; cta: string }> = {
  SUBMITTED: {
    heading: 'Visitor pass awaiting approval',
    badge: { text: 'Pending approval', tone: 'warning' },
    intro: 'a visitor pass request needs your approval. Please review the details below.',
    footer: 'The visitor is only issued a QR once the pass is approved.',
    cta: 'Review request',
  },
  APPROVED: {
    heading: 'Visitor pass approved',
    badge: { text: 'Approved', tone: 'success' },
    intro: 'the visitor pass below has been approved. The visitor has been emailed their QR pass and will be admitted at the gate shown.',
    footer: 'You will be notified when the visitor checks in and out.',
    cta: 'View my visitors',
  },
  REJECTED: {
    heading: 'Visitor pass rejected',
    badge: { text: 'Rejected', tone: 'danger' },
    intro: 'the visitor pass below was not approved, so the visitor will not be admitted.',
    footer: 'Raise a fresh request if the visit is still needed.',
    cta: 'View my visitors',
  },
  CANCELLED: {
    heading: 'Visitor pass cancelled',
    badge: { text: 'Cancelled', tone: 'neutral' },
    intro: 'the visitor pass below has been cancelled and its QR is no longer valid.',
    footer: 'Raise a fresh request if the visit is still needed.',
    cta: 'View my visitors',
  },
};

const fmtDate = (d: Date) => d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
const fmtTime = (d: Date) => d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });

/** Returns null when the event/pass can't be resolved — caller falls back to plain text. */
export async function buildVisitorPassNotificationMail(opts: {
  companyId: number;
  eventCode: string;
  passId: number;
  /** First line of the rendered body, e.g. "Dear Roshini," — reused as the greeting. */
  greetingLine?: string;
}): Promise<{ html: string; text: string; attachments: InlineAttachment[]; replyTo?: string } | null> {
  const action = opts.eventCode.replace('VISITOR_PASS_', '') as Action;
  const copy = COPY[action];
  if (!copy) return null;

  const pass = await prisma.visitorGatePass.findFirst({
    where: { id: opts.passId, companyId: opts.companyId },
    include: {
      personToMeet: { select: { firstName: true, lastName: true } },
    },
  });
  if (!pass) return null;
  const gate = pass.gateId
    ? await prisma.visitorGate.findUnique({ where: { id: pass.gateId }, select: { name: true } })
    : null;

  const host = `${pass.personToMeet.firstName} ${pass.personToMeet.lastName}`.trim();
  const brand = await getMailBrand(opts.companyId);
  const companyName = brand.companyName;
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
  const greeting = (opts.greetingLine ?? '').trim() || 'Hello,';

  const html = visitorMailHtml(brand, {
    heading: copy.heading,
    greeting,
    intro: copy.intro,
    rows,
    badge: copy.badge,
    cta: base ? { label: copy.cta, url: `${base}${path}` } : undefined,
    footer: base ? copy.footer : `${copy.footer} In the HRMS, open ${path.replace(/^\//, '')}.`,
  });
  const text = [
    greeting,
    '',
    `${copy.heading} — ${copy.intro}`,
    '',
    ...rows.map((r) => `${r.label.padEnd(8)}: ${r.value}`),
    '',
    base ? `${copy.cta}: ${base}${path}` : copy.footer,
    '',
    `Regards,\n${companyName}`,
    footerText(brand) ? `\n--\n${footerText(brand)}` : '',
  ].join('\n').trim();
  return { html, text, attachments: brandAttachments(brand), ...(brand.replyTo ? { replyTo: brand.replyTo } : {}) };
}
