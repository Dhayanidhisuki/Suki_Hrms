/**
 * Recruitment email (BRD §4.5, masters §6, §13).
 *
 * One entry point — sendRecruitmentEmail() — that finds the template for an
 * event (the Email Template master, else the built-in default below), fills the
 * {{Placeholders}}, sends through the shared mail transport (SMTP or MS365),
 * and writes a CommunicationLog row recording what happened:
 *   Sent    the mail provider accepted it
 *   Failed  with the reason (including "mail server not configured")
 * It never throws — callers are workflow steps that must not fail because an
 * email did.
 */

import { documentsForMail, isCandidateMail } from '@/lib/doc-templates/mail-attachments';
import path from 'path';
import { readFile } from 'fs/promises';
import { prisma } from '@/lib/prisma';
import { readStoredFile } from '@/lib/file-storage';
import { sendEmail } from '@/lib/email/sendEmail';
import { isMailConfigured } from '@/lib/email/mailTransport';
import { brandedMail, getMailBrand } from '@/lib/email/branding';
import { cleanEmailText } from './email-layout';
import { recruitmentCodeForEvent } from '@/lib/email/mail-catalog';
import { resolveCopy } from '@/lib/email/copy-recipients';
import { appBaseUrl } from '@/lib/appBaseUrl';

/* ---------------------------------------------------------------- events */

/** What a recruitment email's log says when no mail provider is set up. */
export const MAIL_NOT_CONFIGURED = 'Mail server not configured — set it up in Admin → Email Configuration → Mail Server';

import { ALIASES, DEFAULT_TEMPLATES, EVT, PLACEHOLDERS } from './mail-defaults';
export { DEFAULT_TEMPLATES, EVT, PLACEHOLDERS };

/* ---------------------------------------------------------------- rendering */

/** Fills {{Name}} (and the older {Name}) placeholders; unknown ones become empty, so raw braces never reach a candidate. */
export function renderPlaceholders(text: string, vars: Record<string, string>): string {
  return text
    .replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k: string) => vars[k] ?? '')
    .replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? '');
}

/**
 * Everything that makes a body into a finished email, in the sending company's
 * branding (Masters → Mail Templates): clean text (what is logged), the text
 * part with the footer, the branded HTML, the inline logo, and where replies go.
 */
export async function brandedEmail(event: string, body: string, companyId?: number | null) {
  const text = cleanEmailText(body);
  const mail = await brandedMail(companyId, { heading: event, body: text });
  return {
    text,
    textWithFooter: mail.text,
    html: mail.html,
    inline: mail.attachments,
    replyTo: mail.replyTo,
  };
}

const fmtDate = (d: Date | string | null | undefined) => (d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '');

/** Values for every placeholder that can be derived from a candidate; `extra` adds/overrides. */
export async function buildVars(candidateId: number, extra: Record<string, string> = {}): Promise<{ vars: Record<string, string>; email: string | null; departmentId: number | null; designationId: number | null; companyId: number | null }> {
  const c = await prisma.candidate.findUnique({
    where: { id: candidateId },
    select: {
      email: true, firstName: true, lastName: true, applicationNo: true, departmentId: true, designationId: true, companyId: true,
      department: { select: { name: true } }, designation: { select: { name: true } },
      convertedEmployee: { select: { employeeCode: true, oldEmployeeCode: true } },
    },
  });
  // The candidate's own company — every company's mails carry its own name and contact.
  const brand = await getMailBrand(c?.companyId ?? null);
  const vars: Record<string, string> = {
    CandidateName: c ? `${c.firstName} ${c.lastName}`.trim() : '',
    ApplicationNo: c?.applicationNo ?? '',
    Department: c?.department?.name ?? '',
    Designation: c?.designation?.name ?? '',
    InterviewLevel: '', InterviewType: '', InterviewDate: '', InterviewTime: '', InterviewerName: '', MeetingLink: '',
    InterviewMode: '', JoinLink: '', Venue: '', ModeNote: '', JDNote: '',
    InternId: '', InternshipPeriod: '', MentorName: '',
    JoiningDate: '', OfferNo: '', OfferValidUntil: '', DocumentList: '',
    // Once converted: the Emp ID the company uses (its own code if set, else the system code) and the HRMS address.
    EmployeeId: c?.convertedEmployee ? (c.convertedEmployee.oldEmployeeCode || c.convertedEmployee.employeeCode) : '',
    HrmsLink: appBaseUrl() ?? '',
    CompanyName: brand.companyName,
    HRContact: brand.replyTo ?? '',
    SignatureName: brand.signatureName,
    ...extra,
  };
  return { vars, email: c?.email ?? null, departmentId: c?.departmentId ?? null, designationId: c?.designationId ?? null, companyId: brand.companyId };
}

export { fmtDate };

/* ---------------------------------------------------------------- template lookup */

/**
 * The older Email Template master's wording for an event, for any department
 * and designation — what goes out today when the company hasn't saved its own
 * wording in Masters → Mail Templates.
 */
export async function legacyRecruitmentTemplate(event: string) {
  const t = await findTemplate(event, null, null);
  return t ? { subject: t.subject, body: t.body, cc: t.ccRecipients ?? null, bcc: t.bccRecipients ?? null } : null;
}

async function findTemplate(event: string, departmentId: number | null, designationId: number | null) {
  const events = ALIASES[event] ?? [event];
  const rows = await prisma.emailTemplate.findMany({
    where: { event: { in: events }, isActive: true, deletedAt: null, OR: [{ language: 'en' }, { language: '' }] },
    orderBy: { id: 'desc' },
  });
  if (!rows.length) return null;
  const score = (t: (typeof rows)[number]) => {
    if (t.departmentId != null && t.departmentId !== departmentId) return -1;
    if (t.designationId != null && t.designationId !== designationId) return -1;
    return (t.departmentId != null ? 2 : 0) + (t.designationId != null ? 1 : 0);
  };
  return rows.map((t) => ({ t, s: score(t) })).filter((x) => x.s >= 0).sort((a, b) => b.s - a.s)[0]?.t ?? null;
}

/* ---------------------------------------------------------------- template attachment */

const ATTACHMENT_TYPES: Record<string, string> = {
  '.pdf': 'application/pdf', '.doc': 'application/msword', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.txt': 'text/plain',
};

/**
 * The Email Template master's "Attachment (URL)". A file stored by this app
 * (/api/uploads/… or uploads/…) or under public/ is attached; a web link is
 * added to the mail as a line instead — the server does not fetch outside URLs.
 * A file that can't be read is skipped (logged), so the mail still goes.
 */
export async function templateAttachment(
  url: string | null | undefined,
): Promise<{ file?: { filename: string; content: Buffer; contentType?: string }; link?: string } | null> {
  const raw = url?.trim();
  if (!raw) return null;
  if (/^https?:\/\//i.test(raw)) return { link: raw };
  const clean = raw.split(/[?#]/)[0];
  const filename = path.basename(clean) || 'attachment';
  const contentType = ATTACHMENT_TYPES[path.extname(filename).toLowerCase()];
  try {
    const stored = clean.match(/^\/?(?:api\/)?uploads\/(.+)$/);
    if (stored) return { file: { filename, content: await readStoredFile(decodeURIComponent(stored[1])), contentType } };
    const publicRoot = path.join(process.cwd(), 'public');
    const full = path.resolve(publicRoot, '.' + path.posix.normalize('/' + decodeURIComponent(clean)));
    if (!full.startsWith(publicRoot + path.sep)) return null;
    return { file: { filename, content: await readFile(full), contentType } };
  } catch (err) {
    console.error('[recruitment-mail] template attachment could not be read:', raw, err instanceof Error ? err.message : err);
    return null;
  }
}

/** Puts a paragraph just above the sign-off ("Regards," …), or at the end when there is none. */
export function beforeSignOff(body: string, paragraph: string): string {
  const signOffs = [...body.matchAll(/\n[ \t]*\n(?=[ \t]*(?:warm |best |kind )?(?:regards|thanks|thank you|sincerely|yours)\b)/gi)];
  const last = signOffs.at(-1);
  if (last?.index == null) return `${body.trimEnd()}\n\n${paragraph}`;
  return `${body.slice(0, last.index).trimEnd()}\n\n${paragraph}${body.slice(last.index)}`;
}

/* ---------------------------------------------------------------- sending */

export interface SendRecruitmentEmailInput {
  candidateId: number;
  event: string;
  /** Recipient; defaults to the candidate's own email. */
  to?: string | null;
  vars?: Record<string, string>;
  attachments?: { filename: string; content: Buffer; contentType?: string }[];
  triggeredBy?: 'Auto' | 'Manual' | 'Reminder';
  createdById?: number | null;
}

export interface SendRecruitmentEmailResult {
  status: 'Sent' | 'Failed' | 'Skipped';
  logId?: number;
  error?: string;
}

export async function sendRecruitmentEmail(input: SendRecruitmentEmailInput): Promise<SendRecruitmentEmailResult> {
  try {
    const built = await buildVars(input.candidateId, input.vars);
    const to = (input.to ?? built.email ?? '').trim();
    if (!to) return { status: 'Skipped', error: 'No recipient email address' };

    // Wording, in order: the company's own (Masters → Mail Templates), the older
    // Email Template master, the built-in default.
    const code = recruitmentCodeForEvent(input.event);
    const custom = code && built.companyId != null
      ? await prisma.mailTemplate.findUnique({ where: { companyId_triggerCode: { companyId: built.companyId, triggerCode: code } } })
      : null;
    if (custom && !custom.isEnabled) return { status: 'Skipped', error: 'Switched off in Masters → Mail Templates' };
    // A row with empty wording only holds on/off and CC / BCC — the wording then comes from below.
    const own = custom && custom.body.trim() ? custom : null;
    const template = own ? null : await findTemplate(input.event, built.departmentId, built.designationId);
    const source = own
      ? { subject: own.subject, body: own.body }
      : template ? { subject: template.subject, body: template.body } : DEFAULT_TEMPLATES[input.event];
    if (!source) return { status: 'Skipped', error: `No template for "${input.event}"` };

    const subject = renderPlaceholders(source.subject, built.vars).slice(0, 500);
    const heading = own?.heading.trim() ? renderPlaceholders(own.heading, built.vars) : input.event;
    const extra = await templateAttachment(template?.attachmentUrl);
    let bodyText = renderPlaceholders(source.body, built.vars) + (extra?.link ? `\n\nAttachment: ${extra.link}` : '');
    // Wording saved before {{JDNote}} existed still tells the candidate why the JD is attached.
    const jdNote = built.vars.JDNote?.trim();
    if (jdNote && !/\{\{\s*JDNote\s*\}\}/.test(source.body)) bodyText = beforeSignOff(bodyText, jdNote);
    const finished = await brandedEmail(heading, bodyText, built.companyId);
    const body = finished.text;
    // CC / BCC: typed addresses plus the employees picked (their official email).
    // The company's own (Mail Templates), else the older template's.
    const cc = (custom ? await resolveCopy(built.companyId, custom.cc, custom.ccEmployeeIds) : undefined) || template?.ccRecipients;
    const bcc = (custom ? await resolveCopy(built.companyId, custom.bcc, custom.bccEmployeeIds) : undefined) || template?.bccRecipients;

    let status: 'Sent' | 'Failed' = 'Failed';
    let error: string | null = null;
    // Documents this trigger attaches (Document Templates → Used in mails) — only on
    // a mail that goes to the candidate themself, never to an interviewer or HR.
    const docs = code && built.companyId != null && (await isCandidateMail(code))
      ? await documentsForMail({ companyId: built.companyId, triggerCode: code, candidateId: input.candidateId, already: input.attachments ?? [] })
      : null;
    const blocked = docs && docs.failed.length && docs.onFailure === 'BLOCK'
      ? `Not sent — ${docs.failed.join(', ')} could not be attached (issue it first, or set this mail to send without it)`
      : null;
    if (blocked) {
      error = blocked;
    } else if (!(await isMailConfigured())) {
      error = MAIL_NOT_CONFIGURED;
    } else {
      const res = await sendEmail({
        to,
        ...(cc ? { cc } : {}),
        ...(bcc ? { bcc } : {}),
        subject,
        replyTo: finished.replyTo,
        text: finished.textWithFooter,
        html: finished.html,
        attachments: [...(input.attachments ?? []), ...(docs?.attachments ?? []), ...(extra?.file ? [extra.file] : []), ...finished.inline],
      });
      if (res.ok) status = 'Sent';
      else error = res.error;
      if (res.ok && docs?.failed.length) error = `Sent without ${docs.failed.join(', ')} (not found)`;
    }

    const log = await prisma.communicationLog.create({
      data: {
        candidateId: input.candidateId,
        emailTemplateId: template?.id ?? null,
        eventType: input.event.slice(0, 40),
        toEmail: to.slice(0, 100),
        subject,
        body,
        status,
        errorMessage: error ? error.slice(0, 500) : null,
        attachmentName: (input.attachments?.[0]?.filename ?? extra?.file?.filename)?.slice(0, 200) ?? null,
        triggeredBy: input.triggeredBy ?? 'Auto',
        createdById: input.createdById ?? null,
        sentAt: new Date(),
      },
    });
    return { status, logId: log.id, ...(error ? { error } : {}) };
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Email failed';
    console.error('[recruitment-mail]', input.event, msg);
    return { status: 'Failed', error: msg };
  }
}

/* ---------------------------------------------------------------- recipient helpers */

/** An employee's email: their login address, else the official email on their job record. */
export async function employeeEmail(employeeId: number | null | undefined): Promise<string | null> {
  if (!employeeId) return null;
  const e = await prisma.employee.findUnique({
    where: { id: employeeId },
    select: { user: { select: { email: true } }, jobInfos: { orderBy: { id: 'desc' }, take: 1, select: { officialEmail: true } } },
  });
  return e?.user?.email ?? e?.jobInfos[0]?.officialEmail ?? null;
}

export async function userEmail(userId: number | null | undefined): Promise<string | null> {
  if (!userId) return null;
  return (await prisma.user.findUnique({ where: { id: userId }, select: { email: true } }))?.email ?? null;
}
