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

import path from 'path';
import { readFile } from 'fs/promises';
import { prisma } from '@/lib/prisma';
import { readStoredFile } from '@/lib/file-storage';
import { sendEmail } from '@/lib/email/sendEmail';
import { isMailConfigured } from '@/lib/email/mailTransport';
import { EMAIL_BRAND, LOGO_CID, cleanEmailText, renderEmailHtml } from './email-layout';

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
  INTERNSHIP_ACCEPTANCE: 'Internship Acceptance',
  INTERNSHIP_COMPLETION: 'Internship Completion',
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
  'InterviewDate', 'InterviewTime', 'InterviewerName', 'MeetingLink', 'InterviewMode', 'JoinLink', 'Venue', 'ModeNote', 'JoiningDate', 'OfferNo', 'InternId', 'InternshipPeriod', 'MentorName',
  'CompanyName', 'HRContact',
] as const;

/* -------------------------------------------------------- default templates */

const SIGN = '\n\nRegards,\nHR Team\n{{CompanyName}}';
const POSITION = 'Position: {{Designation}}\nDepartment: {{Department}}';
// Mode-aware rows: only one of Meeting Link / Venue has a value, and an empty row is dropped from the email.
const PLACE_ROWS = 'Mode: {{InterviewMode}}\nMeeting Link: {{JoinLink}}\nVenue: {{Venue}}';
const INTERVIEW_BLOCK = `\n\n${POSITION}\nInterview: {{InterviewLevel}} — {{InterviewType}}\nDate: {{InterviewDate}}\nTime: {{InterviewTime}}\nInterviewer: {{InterviewerName}}\n${PLACE_ROWS}\n\n{{ModeNote}}`;
const ROUND_BLOCK = `\n\nCandidate: {{CandidateName}}\nApplication No: {{ApplicationNo}}\nRound: {{InterviewLevel}} — {{InterviewType}}\nDate: {{InterviewDate}}\nTime: {{InterviewTime}}\n${PLACE_ROWS}`;

/** Used when no active Email Template exists for an event; HR can override any of them in the master. */
export const DEFAULT_TEMPLATES: Record<string, { subject: string; body: string }> = {
  [EVT.APPLICATION_RECEIVED]: { subject: 'Application received — {{CompanyName}}', body: `Dear {{CandidateName}},\n\nThank you for your interest in {{CompanyName}}. We have received your application and our team will contact you shortly.\n\nApplication No: {{ApplicationNo}}\n${POSITION}` + SIGN },
  [EVT.CALL_INVITATION]: { subject: 'Interview invitation — {{CompanyName}}', body: `Dear {{CandidateName}},\n\nThank you for speaking with us. We would like to take your application forward to the interview stage, and the schedule will follow shortly.\n\nApplication No: {{ApplicationNo}}\n${POSITION}` + SIGN },
  [EVT.INTERVIEW_SCHEDULED]: { subject: 'Interview scheduled — {{CompanyName}}', body: 'Dear {{CandidateName}},\n\nYour interview has been scheduled. The details are below.' + INTERVIEW_BLOCK + SIGN },
  [EVT.INTERVIEW_RESCHEDULED]: { subject: 'Interview rescheduled — {{CompanyName}}', body: 'Dear {{CandidateName}},\n\nYour interview has been rescheduled. The new details are below.' + INTERVIEW_BLOCK + SIGN },
  [EVT.INTERVIEW_REMINDER]: { subject: 'Reminder: your interview tomorrow — {{CompanyName}}', body: 'Dear {{CandidateName}},\n\nThis is a reminder of your interview tomorrow.' + INTERVIEW_BLOCK + SIGN },
  [EVT.INTERVIEWER_ASSIGNED]: { subject: 'Interview assigned — {{CandidateName}} ({{ApplicationNo}})', body: 'Dear {{InterviewerName}},\n\nYou have been assigned to take this interview.' + ROUND_BLOCK + '\n\nPlease submit your evaluation in the Recruitment module after the interview.' + SIGN },
  [EVT.INTERVIEWER_RESCHEDULED]: { subject: 'Interview rescheduled — {{CandidateName}} ({{ApplicationNo}})', body: 'Dear {{InterviewerName}},\n\nThis interview has been rescheduled. The new details are below.' + ROUND_BLOCK + SIGN },
  [EVT.INTERVIEWER_REMINDER]: { subject: 'Reminder: interview tomorrow — {{CandidateName}}', body: 'Dear {{InterviewerName}},\n\nThis is a reminder of the interview you are taking tomorrow.' + ROUND_BLOCK + SIGN },
  [EVT.EVALUATION_PENDING]: { subject: 'Evaluation pending — {{CandidateName}} ({{ApplicationNo}})', body: 'Dear {{InterviewerName}},\n\nThis interview has no evaluation yet. Please submit the scorecard in the Recruitment module.' + ROUND_BLOCK + SIGN },
  [EVT.DOCUMENT_REQUEST]: { subject: 'Documents required — {{CompanyName}}', body: 'Dear {{CandidateName}},\n\nPlease submit the following documents so that we can continue with your application ({{ApplicationNo}}).\n\n{{DocumentList}}' + SIGN },
  [EVT.DOCUMENT_REUPLOAD]: { subject: 'Please upload a document again — {{CompanyName}}', body: 'Dear {{CandidateName}},\n\nWe could not accept the following document(s) for your application ({{ApplicationNo}}). Please upload a corrected copy.\n\n{{DocumentList}}' + SIGN },
  [EVT.INTERVIEW_SELECTED]: { subject: 'You have cleared the interview rounds — {{CompanyName}}', body: `Dear {{CandidateName}},\n\nCongratulations! You have cleared the interview rounds, and our team will contact you about the next steps.\n\nApplication No: {{ApplicationNo}}\n${POSITION}` + SIGN },
  [EVT.INTERVIEW_REJECTED]: { subject: 'Update on your application — {{CompanyName}}', body: 'Dear {{CandidateName}},\n\nThank you for your interest in {{CompanyName}} and for the time you gave us. After careful consideration, we will not be taking your application forward at this time.\n\nWe wish you every success.' + SIGN },
  [EVT.ON_HOLD]: { subject: 'Your application is on hold — {{CompanyName}}', body: 'Dear {{CandidateName}},\n\nYour application ({{ApplicationNo}}) is on hold for now. We will get back to you as soon as there is an update.' + SIGN },
  [EVT.FINAL_SELECTION]: { subject: 'Selection approved — {{CandidateName}} ({{ApplicationNo}})', body: `The final selection below has been approved, and the offer letter can now be generated.\n\nCandidate: {{CandidateName}}\nApplication No: {{ApplicationNo}}\nOffer No: {{OfferNo}}\n${POSITION}` + SIGN },
  [EVT.OFFER_LETTER]: { subject: 'Offer letter from {{CompanyName}} — {{OfferNo}}', body: `Dear {{CandidateName}},\n\nCongratulations! We are pleased to offer you a position with {{CompanyName}}. Your offer letter is attached to this email.\n\n${POSITION}\nDate of Joining: {{JoiningDate}}\nOffer No: {{OfferNo}}\nOffer Valid Until: {{OfferValidUntil}}\n\nPlease read the letter carefully, then sign and return a copy to confirm your acceptance. If you have any questions, just reply to this email.` + SIGN },
  [EVT.OFFER_REMINDER]: { subject: 'Reminder: your offer {{OfferNo}} — {{CompanyName}}', body: 'Dear {{CandidateName}},\n\nThis is a reminder about the offer we sent you. Please let us know your decision before it lapses.\n\nOffer No: {{OfferNo}}\nOffer Valid Until: {{OfferValidUntil}}\nDate of Joining: {{JoiningDate}}' + SIGN },
  [EVT.OFFER_ACCEPTANCE]: { subject: 'Offer accepted — {{CandidateName}} ({{OfferNo}})', body: `The candidate below has accepted the offer.\n\nCandidate: {{CandidateName}}\nApplication No: {{ApplicationNo}}\nOffer No: {{OfferNo}}\n${POSITION}\nDate of Joining: {{JoiningDate}}` + SIGN },
  [EVT.APPOINTMENT_ORDER]: { subject: 'Joining letter from {{CompanyName}} — {{AppointmentNo}}', body: `Dear {{CandidateName}},\n\nFurther to your acceptance of our offer, your joining letter is attached to this email.\n\n${POSITION}\nDate of Joining: {{JoiningDate}}\nLetter No: {{AppointmentNo}}\n\nPlease sign and return a copy to confirm your acceptance. If you have any questions, just reply to this email.` + SIGN },
  [EVT.JOINING_REMINDER]: { subject: 'Joining reminder — {{CompanyName}}', body: `Dear {{CandidateName}},\n\nWe look forward to welcoming you. Please bring your original documents on your first day.\n\n${POSITION}\nDate of Joining: {{JoiningDate}}` + SIGN },
  [EVT.JOINING_CONFIRMATION]: { subject: 'Welcome to {{CompanyName}}', body: `Dear {{CandidateName}},\n\nWelcome aboard! Your joining has been confirmed, and your employee details are being set up.\n\n${POSITION}\nDate of Joining: {{JoiningDate}}` + SIGN },
  [EVT.INTERNSHIP_ACCEPTANCE]: { subject: 'Your internship with {{CompanyName}} — {{InternId}}', body: 'Dear {{CandidateName}},\n\nCongratulations! You have been accepted for an internship with {{CompanyName}}. Your internship acceptance letter is attached to this email.\n\nIntern ID: {{InternId}}\nDepartment: {{Department}}\nInternship Period: {{InternshipPeriod}}\nMentor: {{MentorName}}\n\nPlease report to the HR department on your first day with a copy of this letter and your college ID card.' + SIGN },
  [EVT.INTERNSHIP_COMPLETION]: { subject: 'Internship completion certificate — {{CompanyName}}', body: 'Dear {{CandidateName}},\n\nThank you for completing your internship with {{CompanyName}}. Your internship completion certificate is attached to this email.\n\nIntern ID: {{InternId}}\nDepartment: {{Department}}\nInternship Period: {{InternshipPeriod}}\n\nWe wish you every success.' + SIGN },
  [EVT.CANCELLATION]: { subject: 'Your application has been closed — {{CompanyName}}', body: 'Dear {{CandidateName}},\n\nYour application ({{ApplicationNo}}) has been closed. Thank you for your time and your interest in {{CompanyName}}.' + SIGN },
};

/* ---------------------------------------------------------------- rendering */

/** Fills {{Name}} (and the older {Name}) placeholders; unknown ones become empty, so raw braces never reach a candidate. */
export function renderPlaceholders(text: string, vars: Record<string, string>): string {
  return text
    .replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k: string) => vars[k] ?? '')
    .replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? '');
}

let companyCache: { name: string; at: number } | null = null;
async function companyName(): Promise<string> {
  if (companyCache && Date.now() - companyCache.at < 5 * 60_000) return companyCache.name;
  const c = await prisma.company.findFirst({ orderBy: { id: 'asc' }, select: { name: true } });
  companyCache = { name: c?.name ?? '', at: Date.now() };
  return companyCache.name;
}

let logoCache: Buffer | null | undefined;
async function emailLogo(): Promise<Buffer | null> {
  if (logoCache === undefined) {
    logoCache = await readFile(path.join(process.cwd(), 'public', 'suki-logo-email.png')).catch(() => null);
  }
  return logoCache;
}

/** Everything that makes a body into a finished email: clean text, the branded HTML, the inline logo, and where replies go. */
export async function brandedEmail(event: string, body: string) {
  const text = cleanEmailText(body);
  const logo = await emailLogo();
  return {
    text,
    html: renderEmailHtml({ heading: event, body: text, companyName: await companyName(), hasLogo: Boolean(logo) }),
    inline: logo ? [{ filename: 'suki-logo.png', content: logo, contentType: 'image/png', cid: LOGO_CID }] : [],
    replyTo: EMAIL_BRAND.email,
  };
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
    InterviewMode: '', JoinLink: '', Venue: '', ModeNote: '',
    InternId: '', InternshipPeriod: '', MentorName: '',
    JoiningDate: '', OfferNo: '', OfferValidUntil: '', DocumentList: '',
    CompanyName: await companyName(),
    HRContact: EMAIL_BRAND.email,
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
    const extra = await templateAttachment(template?.attachmentUrl);
    const bodyText = renderPlaceholders(source.body, built.vars) + (extra?.link ? `\n\nAttachment: ${extra.link}` : '');
    const finished = await brandedEmail(input.event, bodyText);
    const body = finished.text;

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
        replyTo: finished.replyTo,
        text: body,
        html: finished.html,
        attachments: [...(input.attachments ?? []), ...(extra?.file ? [extra.file] : []), ...finished.inline],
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
