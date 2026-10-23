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

import { prisma } from '@/lib/prisma';
import { sendEmail } from '@/lib/email/sendEmail';
import { isMailConfigured, mailFrom } from '@/lib/email/mailTransport';

/* ---------------------------------------------------------------- events */

/** What a recruitment email's log says when no mail provider is set up. */
export const MAIL_NOT_CONFIGURED = 'Mail server not configured — set it up in Admin → Email Configuration → Mail Server';

export const EVT = {
  APPLICATION_RECEIVED: 'Application Received',
  CALL_INVITATION: 'Call Interview Invitation',
  INTERVIEW_SCHEDULED: 'Interview Scheduled',
  INTERVIEW_RESCHEDULED: 'Interview Rescheduled',
  INTERVIEW_REMINDER: 'Interview Reminder',
  EVALUATION_PENDING: 'Evaluation Pending',
  INTERVIEWER_ASSIGNED: 'Interviewer Assignment',
  INTERVIEWER_RESCHEDULED: 'Interviewer Reschedule Notice',
  INTERVIEWER_REMINDER: 'Interviewer Reminder',
  DOCUMENT_REQUEST: 'Document Request',
  DOCUMENT_REUPLOAD: 'Document Re-upload Request',
  INTERVIEW_SELECTED: 'Interview Selected',
  INTERVIEW_REJECTED: 'Interview Rejected',
  ON_HOLD: 'Candidate On Hold',
  FINAL_SELECTION: 'Final Selection',
  OFFER_LETTER: 'Offer Letter',
  OFFER_REMINDER: 'Offer Reminder',
  OFFER_ACCEPTANCE: 'Offer Acceptance',
  APPOINTMENT_ORDER: 'Appointment Order',
  JOINING_REMINDER: 'Joining Reminder',
  JOINING_CONFIRMATION: 'Joining Confirmation',
  CANCELLATION: 'Recruitment Cancellation',
} as const;

/** Template `event` values that count as the same event (older seeded templates use snake_case). */
const ALIASES: Record<string, string[]> = {
  [EVT.APPLICATION_RECEIVED]: ['Application Received', 'welcome'],
  [EVT.CALL_INVITATION]: ['Call Interview Invitation'],
  [EVT.INTERVIEW_SCHEDULED]: ['Interview Scheduled', 'interview_scheduled'],
  [EVT.INTERVIEW_REJECTED]: ['Interview Rejected', 'Rejection', 'rejection'],
  [EVT.OFFER_LETTER]: ['Offer Letter', 'offer_sent'],
  [EVT.JOINING_CONFIRMATION]: ['Joining Confirmation', 'joining'],
};

/** Placeholders a template may use (BRD §6.2). */
export const PLACEHOLDERS = [
  'CandidateName', 'ApplicationNo', 'Department', 'Designation', 'InterviewLevel', 'InterviewType',
  'InterviewDate', 'InterviewTime', 'InterviewerName', 'MeetingLink', 'JoiningDate', 'OfferNo',
  'CompanyName', 'HRContact',
] as const;

/* -------------------------------------------------------- default templates */

const SIGN = '\n\nRegards,\n{{CompanyName}}\n{{HRContact}}';
const INTERVIEW_BLOCK = '\n\nPosition: {{Designation}} ({{Department}})\nInterview: {{InterviewLevel}} — {{InterviewType}}\nDate: {{InterviewDate}}\nTime: {{InterviewTime}}\nInterviewer: {{InterviewerName}}\nLocation / link: {{MeetingLink}}';

/** Used when no active Email Template exists for an event; HR can override any of them in the master. */
export const DEFAULT_TEMPLATES: Record<string, { subject: string; body: string }> = {
  [EVT.APPLICATION_RECEIVED]: { subject: 'Application received — {{Designation}} — {{CompanyName}}', body: 'Dear {{CandidateName}},\n\nThank you for applying for {{Designation}} in {{Department}}. Your application number is {{ApplicationNo}}. We will contact you shortly.' + SIGN },
  [EVT.CALL_INVITATION]: { subject: 'Interview Invitation — {{Designation}} — {{CompanyName}}', body: 'Dear {{CandidateName}},\n\nThank you for speaking with us. We would like to take your application for {{Designation}} in {{Department}} forward to the interview stage. The interview schedule will follow shortly.' + SIGN },
  [EVT.INTERVIEW_SCHEDULED]: { subject: 'Interview Scheduled — {{Designation}} — {{CompanyName}}', body: 'Dear {{CandidateName}},\n\nYour interview has been scheduled.' + INTERVIEW_BLOCK + '\n\nPlease carry a photo ID and join on time.' + SIGN },
  [EVT.INTERVIEW_RESCHEDULED]: { subject: 'Interview Rescheduled — {{Designation}} — {{CompanyName}}', body: 'Dear {{CandidateName}},\n\nYour interview has been rescheduled. The new details are below.' + INTERVIEW_BLOCK + SIGN },
  [EVT.INTERVIEW_REMINDER]: { subject: 'Reminder: interview tomorrow — {{Designation}} — {{CompanyName}}', body: 'Dear {{CandidateName}},\n\nThis is a reminder of your interview tomorrow.' + INTERVIEW_BLOCK + SIGN },
  [EVT.INTERVIEWER_ASSIGNED]: { subject: 'Interview assigned — {{CandidateName}} ({{ApplicationNo}})', body: 'Dear {{InterviewerName}},\n\nYou have been assigned to interview {{CandidateName}} ({{ApplicationNo}}) for {{Designation}} in {{Department}}.\n\nRound: {{InterviewLevel}} — {{InterviewType}}\nDate: {{InterviewDate}}\nTime: {{InterviewTime}}\nLocation / link: {{MeetingLink}}\n\nPlease submit your evaluation in the Recruitment module after the interview.' + SIGN },
  [EVT.INTERVIEWER_RESCHEDULED]: { subject: 'Interview rescheduled — {{CandidateName}} ({{ApplicationNo}})', body: 'Dear {{InterviewerName}},\n\nThe interview with {{CandidateName}} ({{ApplicationNo}}) has been rescheduled.\n\nRound: {{InterviewLevel}} — {{InterviewType}}\nNew date: {{InterviewDate}}\nTime: {{InterviewTime}}\nLocation / link: {{MeetingLink}}' + SIGN },
  [EVT.INTERVIEWER_REMINDER]: { subject: 'Reminder: interview tomorrow — {{CandidateName}}', body: 'Dear {{InterviewerName}},\n\nReminder: you are interviewing {{CandidateName}} ({{ApplicationNo}}) tomorrow.\n\nRound: {{InterviewLevel}} — {{InterviewType}}\nDate: {{InterviewDate}}\nTime: {{InterviewTime}}\nLocation / link: {{MeetingLink}}' + SIGN },
  [EVT.EVALUATION_PENDING]: { subject: 'Evaluation pending — {{CandidateName}} ({{ApplicationNo}})', body: 'Dear {{InterviewerName}},\n\nYour interview with {{CandidateName}} ({{ApplicationNo}}) for {{Designation}} on {{InterviewDate}} has no evaluation yet. Please submit the scorecard in the Recruitment module.' + SIGN },
  [EVT.DOCUMENT_REQUEST]: { subject: 'Documents required — {{Designation}} — {{CompanyName}}', body: 'Dear {{CandidateName}},\n\nPlease submit the following documents so we can continue with your application ({{ApplicationNo}}):\n\n{{DocumentList}}' + SIGN },
  [EVT.DOCUMENT_REUPLOAD]: { subject: 'Please re-upload a document — {{CompanyName}}', body: 'Dear {{CandidateName}},\n\nWe could not accept the following document(s) for application {{ApplicationNo}}:\n\n{{DocumentList}}\n\nPlease upload a corrected copy.' + SIGN },
  [EVT.INTERVIEW_SELECTED]: { subject: 'You have cleared the interview rounds — {{CompanyName}}', body: 'Dear {{CandidateName}},\n\nCongratulations! You have cleared the interview rounds for {{Designation}} in {{Department}}. Our team will contact you about the next steps.' + SIGN },
  [EVT.INTERVIEW_REJECTED]: { subject: 'Update on your application — {{CompanyName}}', body: 'Dear {{CandidateName}},\n\nThank you for your interest in {{Designation}} at {{CompanyName}}. After careful consideration we will not be taking your application forward at this time. We wish you every success.' + SIGN },
  [EVT.ON_HOLD]: { subject: 'Your application is on hold — {{CompanyName}}', body: 'Dear {{CandidateName}},\n\nYour application for {{Designation}} ({{ApplicationNo}}) is on hold for now. We will get back to you as soon as there is an update.' + SIGN },
  [EVT.FINAL_SELECTION]: { subject: 'Selection approved — {{CandidateName}} ({{ApplicationNo}})', body: 'The final selection of {{CandidateName}} ({{ApplicationNo}}) for {{Designation}} in {{Department}} has been approved. The offer letter can now be generated.' + SIGN },
  [EVT.OFFER_LETTER]: { subject: 'Offer letter — {{Designation}} — {{CompanyName}}', body: 'Dear {{CandidateName}},\n\nWe are pleased to offer you the position of {{Designation}} in {{Department}}. Please find your offer letter ({{OfferNo}}) attached. Your proposed joining date is {{JoiningDate}}.\n\nKindly confirm your acceptance by replying to this email.' + SIGN },
  [EVT.OFFER_REMINDER]: { subject: 'Reminder: your offer ({{OfferNo}}) — {{CompanyName}}', body: 'Dear {{CandidateName}},\n\nThis is a reminder about the offer ({{OfferNo}}) we sent you for {{Designation}}. It is valid until {{OfferValidUntil}}. Please let us know your decision.' + SIGN },
  [EVT.OFFER_ACCEPTANCE]: { subject: 'Offer accepted — {{CandidateName}} ({{OfferNo}})', body: '{{CandidateName}} ({{ApplicationNo}}) has accepted offer {{OfferNo}} for {{Designation}} in {{Department}}. Joining date: {{JoiningDate}}.' + SIGN },
  [EVT.APPOINTMENT_ORDER]: { subject: 'Appointment order — {{Designation}} — {{CompanyName}}', body: 'Dear {{CandidateName}},\n\nPlease find your appointment order ({{AppointmentNo}}) for the position of {{Designation}} in {{Department}} attached. Your joining date is {{JoiningDate}}.\n\nKindly confirm your acceptance by replying to this email.' + SIGN },
  [EVT.JOINING_REMINDER]: { subject: 'Joining reminder — {{CompanyName}}', body: 'Dear {{CandidateName}},\n\nWe look forward to welcoming you on {{JoiningDate}} as {{Designation}} in {{Department}}. Please bring your original documents.' + SIGN },
  [EVT.JOINING_CONFIRMATION]: { subject: 'Welcome to {{CompanyName}}', body: 'Dear {{CandidateName}},\n\nWelcome aboard! Your joining as {{Designation}} in {{Department}} has been confirmed. Your employee details are being set up.' + SIGN },
  [EVT.CANCELLATION]: { subject: 'Your application has been closed — {{CompanyName}}', body: 'Dear {{CandidateName}},\n\nYour application ({{ApplicationNo}}) for {{Designation}} has been closed. Thank you for your time.' + SIGN },
};

/* ---------------------------------------------------------------- rendering */

/** Fills {{Name}} (and the older {Name}) placeholders; unknown ones become empty. */
export function renderPlaceholders(text: string, vars: Record<string, string>): string {
  return text
    .replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k: string) => vars[k] ?? '')
    .replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? vars[k] : m));
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const toHtml = (text: string) => `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5">${esc(text).replace(/\n/g, '<br>')}</div>`;

let companyCache: { name: string; at: number } | null = null;
async function companyName(): Promise<string> {
  if (companyCache && Date.now() - companyCache.at < 5 * 60_000) return companyCache.name;
  const c = await prisma.company.findFirst({ orderBy: { id: 'asc' }, select: { name: true } });
  companyCache = { name: c?.name ?? '', at: Date.now() };
  return companyCache.name;
}

const fmtDate = (d: Date | string | null | undefined) => (d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '');

/** Values for every placeholder that can be derived from a candidate; `extra` adds/overrides. */
export async function buildVars(candidateId: number, extra: Record<string, string> = {}): Promise<{ vars: Record<string, string>; email: string | null; departmentId: number | null; designationId: number | null }> {
  const c = await prisma.candidate.findUnique({
    where: { id: candidateId },
    select: {
      email: true, firstName: true, lastName: true, applicationNo: true, departmentId: true, designationId: true,
      department: { select: { name: true } }, designation: { select: { name: true } },
    },
  });
  const vars: Record<string, string> = {
    CandidateName: c ? `${c.firstName} ${c.lastName}`.trim() : '',
    ApplicationNo: c?.applicationNo ?? '',
    Department: c?.department?.name ?? '',
    Designation: c?.designation?.name ?? '',
    InterviewLevel: '', InterviewType: '', InterviewDate: '', InterviewTime: '', InterviewerName: '', MeetingLink: '',
    JoiningDate: '', OfferNo: '', OfferValidUntil: '', DocumentList: '',
    CompanyName: await companyName(),
    HRContact: (await mailFrom()).replace(/^.*<|>.*$/g, '') || '',
    ...extra,
  };
  return { vars, email: c?.email ?? null, departmentId: c?.departmentId ?? null, designationId: c?.designationId ?? null };
}

export { fmtDate };

/* ---------------------------------------------------------------- template lookup */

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

    const template = await findTemplate(input.event, built.departmentId, built.designationId);
    const source = template ? { subject: template.subject, body: template.body } : DEFAULT_TEMPLATES[input.event];
    if (!source) return { status: 'Skipped', error: `No template for "${input.event}"` };

    const subject = renderPlaceholders(source.subject, built.vars).slice(0, 500);
    const body = renderPlaceholders(source.body, built.vars);

    let status: 'Sent' | 'Failed' = 'Failed';
    let error: string | null = null;
    if (!(await isMailConfigured())) {
      error = MAIL_NOT_CONFIGURED;
    } else {
      const res = await sendEmail({
        to,
        ...(template?.ccRecipients ? { cc: template.ccRecipients } : {}),
        ...(template?.bccRecipients ? { bcc: template.bccRecipients } : {}),
        subject,
        text: body,
        html: toHtml(body),
        attachments: input.attachments,
      });
      if (res.ok) status = 'Sent';
      else error = res.error;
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
        attachmentName: input.attachments?.[0]?.filename?.slice(0, 200) ?? null,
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
