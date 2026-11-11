/**
 * Who a recruitment approval step is waiting on, and telling them.
 *
 * A matrix step with approver type Employee names one person. Role / Position
 * steps — and the no-rule fallback — carry no per-person identifier, so they
 * are handled by the "general approver" pool: active HR Admin / Company Admin
 * users of the company plus super admins (never the requester).
 *
 * Emails here are not tied to a candidate, so they go straight through the
 * shared transport and are never logged to CommunicationLog. Nothing in this
 * file throws: a mail problem must not fail a submit or an approval.
 */

import { prisma } from '@/lib/prisma';
import { sendEmail } from '@/lib/email/sendEmail';
import { isMailConfigured } from '@/lib/email/mailTransport';
import { brandedMail } from '@/lib/email/branding';
import { employeeEmail, userEmail } from './mailer';

export const GENERAL_APPROVER_ROLES = ['HR Admin', 'Company Admin'];
export const GENERAL_APPROVER_LABEL = 'Any HR Admin / Company Admin';

export interface ApproverStepRef {
  approverType: string;
  approverId: number | null;
}

export interface ResolvedApprovers {
  /** Short text for screens: the person's name, or the pool description. */
  label: string;
  /** True when the step is open to the general pool rather than one person. */
  general: boolean;
  people: { name: string; email: string | null }[];
}

const fullName = (e: { firstName: string; lastName: string | null } | null | undefined) =>
  e ? [e.firstName, e.lastName].filter(Boolean).join(' ') : '';

export async function resolveApprovers(
  step: ApproverStepRef,
  opts: { companyId?: number | null; excludeUserId?: number | null } = {},
): Promise<ResolvedApprovers> {
  if (step.approverType === 'Employee' && step.approverId) {
    const emp = await prisma.employee.findUnique({ where: { id: step.approverId }, select: { firstName: true, lastName: true } });
    const name = fullName(emp) || 'Specific approver';
    return { label: name, general: false, people: [{ name, email: await employeeEmail(step.approverId) }] };
  }

  const users = await prisma.user.findMany({
    where: {
      isActive: true,
      deletedAt: null,
      ...(opts.excludeUserId ? { id: { not: opts.excludeUserId } } : {}),
      OR: [
        { isSuperAdmin: true },
        {
          role: { name: { in: GENERAL_APPROVER_ROLES } },
          ...(opts.companyId ? { companyId: opts.companyId } : {}),
        },
      ],
    },
    select: { email: true, employee: { select: { firstName: true, lastName: true } } },
  });
  return {
    label: GENERAL_APPROVER_LABEL,
    general: true,
    people: users.map((u) => ({ name: fullName(u.employee) || u.email, email: u.email })),
  };
}

/** Sends one mail per address (deduplicated); returns how many were handed to the mail provider. */
async function mailAll(companyId: number | null, heading: string, addresses: (string | null | undefined)[], subject: string, text: string): Promise<number> {
  const unique = [...new Set(addresses.map((a) => a?.trim().toLowerCase()).filter((a): a is string => !!a))];
  if (!unique.length) return 0;
  if (!(await isMailConfigured())) {
    console.warn(`[recruitment-approval-mail] mail not configured — not sent: ${subject} → ${unique.join(', ')}`);
    return 0;
  }
  let sent = 0;
  // The requisition's company branding (Masters → Mail Templates).
  const mail = await brandedMail(companyId, { heading, body: text });
  for (const to of unique) {
    try {
      const res = await sendEmail({ to, subject, text: mail.text, html: mail.html, attachments: mail.attachments, ...(mail.replyTo ? { replyTo: mail.replyTo } : {}) });
      if (res.ok) sent++;
      else console.error('[recruitment-approval-mail]', to, res.error);
    } catch (e) {
      console.error('[recruitment-approval-mail]', to, e);
    }
  }
  return sent;
}

const queueLink = () => {
  const base = (process.env.APP_BASE_URL ?? '').replace(/\/+$/, '');
  return `${base}/approvals/recruitment/hiring`;
};

/** A requisition just reached an approval step — tell whoever can decide it. */
export async function notifyRequisitionAwaiting(
  requisitionId: number,
  step: ApproverStepRef & { approvalLevel: number },
  totalLevels: number,
): Promise<ResolvedApprovers | null> {
  try {
    const r = await prisma.manpowerRequisition.findUnique({
      where: { id: requisitionId },
      select: {
        requisitionNo: true, title: true, vacancies: true, justification: true, companyId: true, raisedByUserId: true,
        department: { select: { name: true } }, designation: { select: { name: true } },
      },
    });
    if (!r) return null;
    const approvers = await resolveApprovers(step, { companyId: r.companyId, excludeUserId: r.raisedByUserId });
    const requester = await userEmail(r.raisedByUserId);
    await mailAll(
      r.companyId,
      'Approval Needed',
      approvers.people.map((p) => p.email),
      `Approval needed — ${r.requisitionNo} ${r.title}`,
      [
        `A manpower requisition is waiting for your approval (level ${step.approvalLevel} of ${totalLevels}).`,
        '',
        `Requisition: ${r.requisitionNo} — ${r.title}`,
        `Department: ${r.department.name}`,
        `Designation: ${r.designation.name}`,
        `Vacancies: ${r.vacancies}`,
        ...(r.justification ? [`Justification: ${r.justification}`] : []),
        ...(requester ? [`Raised by: ${requester}`] : []),
        '',
        `Review it here: ${queueLink()}`,
      ].join('\n'),
    );
    return approvers;
  } catch (e) {
    console.error('[recruitment-approval-mail] awaiting', e);
    return null;
  }
}

/** The requisition's chain finished — tell the person who raised it. */
export async function notifyRequisitionDecided(requisitionId: number, outcome: 'Approved' | 'Rejected', remarks: string | null): Promise<void> {
  try {
    const r = await prisma.manpowerRequisition.findUnique({
      where: { id: requisitionId },
      select: { requisitionNo: true, title: true, raisedByUserId: true, companyId: true },
    });
    const to = await userEmail(r?.raisedByUserId);
    if (!r || !to) return;
    const base = (process.env.APP_BASE_URL ?? '').replace(/\/+$/, '');
    await mailAll(
      r.companyId,
      `Requisition ${outcome}`,
      [to],
      `${r.requisitionNo} ${outcome.toLowerCase()} — ${r.title}`,
      outcome === 'Approved'
        ? [`Your manpower requisition ${r.requisitionNo} (${r.title}) has been approved.`, '', `HR can now create the job opening: ${base}/recruitment/requisitions`].join('\n')
        : [
            `Your manpower requisition ${r.requisitionNo} (${r.title}) was rejected.`,
            ...(remarks?.trim() ? ['', `Reason: ${remarks.trim()}`] : []),
            '',
            `You can edit it and submit it again: ${base}/recruitment/requisitions`,
          ].join('\n'),
    );
  } catch (e) {
    console.error('[recruitment-approval-mail] decided', e);
  }
}
