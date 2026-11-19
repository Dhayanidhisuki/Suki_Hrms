/**
 * The system mail triggers — every mail the app sends that is not a platform
 * notification event: recruitment, requisition approvals, visitor passes and
 * password reset. Pure data (no database), shared by the senders and by
 * Masters → Mail Templates.
 *
 * Each trigger has ready-made wording; a company's own wording (MailTemplate)
 * replaces it. Bodies are plain text:
 *   {{Name}}      a value filled in when the mail is sent (see `placeholders`);
 *   [[BLOCK]]     a part the system draws itself — details table, QR code,
 *                 button, status chip. The company can move text around it,
 *                 but cannot edit or remove it (`locked`).
 * Platform notification events (leave, attendance, approvals, documents,
 * performance, learning, F&F…) are listed from the database instead — NotificationEvent /
 * NotificationTemplate — and edited on the same page.
 */

import { DEFAULT_TEMPLATES, EVT, PLACEHOLDERS } from '@/lib/recruitment/mail-defaults';

export type LockedBlock = 'DETAILS' | 'QR_CODE' | 'BUTTON' | 'STATUS' | 'PHOTOS';

export const BLOCK_LABELS: Record<LockedBlock, string> = {
  DETAILS: 'Details table',
  QR_CODE: 'QR code',
  BUTTON: 'Action button',
  STATUS: 'Status chip',
  PHOTOS: 'Birthday photos',
};

export interface CatalogTrigger {
  code: string;
  group: string;
  name: string;
  firesWhen: string;
  recipients: string;
  defaults: { subject: string; heading: string; body: string };
  placeholders: string[];
  locked: LockedBlock[];
  /**
   * Placeholder values for the preview. The preview swaps in the company's own
   * brand values and reads master-owned lists live (DocumentList from the
   * Stage-wise Documents master) — see liveSample in mail-triggers.ts.
   */
  sample: Record<string, string>;
  /** Rows of the details table in the preview. */
  sampleRows?: { label: string; value: string }[];
  /** The on/off switch is the notification event's email switch (event-driven visitor mails). */
  toggleEvent?: boolean;
  /** Can't be switched off (password reset — users would be locked out). */
  alwaysOn?: boolean;
  /** Triggers that go out together, for the "mail cycle" view. */
  cycle?: string;
}

/** Brand values every mail can use. */
export const BRAND_PLACEHOLDERS = ['CompanyName', 'SignatureName', 'HRContact'];

const SIGN = '\n\nRegards,\n{{SignatureName}}\n{{CompanyName}}';

const SAMPLE_COMMON: Record<string, string> = {
  CompanyName: 'Your Company Pvt Ltd', SignatureName: 'HR Team', HRContact: 'hr@yourcompany.com',
};

/* ------------------------------------------------------------------ recruitment */

const REC_SAMPLE: Record<string, string> = {
  ...SAMPLE_COMMON,
  CandidateName: 'Arun Kumar', ApplicationNo: 'APP-2026-0026', Designation: 'Senior Software Engineer', Department: 'Product Engineering',
  InterviewLevel: 'Level 1', InterviewType: 'Technical', InterviewDate: '10 Nov 2026', InterviewTime: '10:30 AM',
  InterviewerName: 'Priya R', MeetingLink: 'https://meet.example.com/abc', InterviewMode: 'Online (video call)',
  JoinLink: 'https://meet.example.com/abc', Venue: '', ModeNote: 'Please join five minutes early.',
  JDNote: 'The job description for this role is attached — please go through it to prepare for the interview.',
  JoiningDate: '15 Dec 2026', OfferNo: 'OFL/2026/0013', OfferValidUntil: '20 Nov 2026', AppointmentNo: 'APT/2026/0007',
  EmployeeId: 'EMP042', HrmsLink: 'https://hrms.yourcompany.com',
  DocumentList: 'Aadhaar Card\nPAN Card', InternId: 'INT-0042', InternshipPeriod: '01 Dec 2026 – 28 Feb 2027', MentorName: 'Ravi S',
};

const REC_INFO: Record<keyof typeof EVT, { firesWhen: string; recipients: string; cycle?: string }> = {
  APPLICATION_RECEIVED: { firesWhen: 'A candidate applies or is added', recipients: 'Candidate', cycle: 'apply' },
  CALL_INVITATION: { firesWhen: 'HR moves a screened candidate to interviews', recipients: 'Candidate', cycle: 'interview' },
  INTERVIEW_SCHEDULED: { firesWhen: 'An interview round is scheduled', recipients: 'Candidate', cycle: 'interview' },
  INTERVIEW_RESCHEDULED: { firesWhen: 'An interview is moved to a new date or time', recipients: 'Candidate', cycle: 'interview' },
  INTERVIEW_REMINDER: { firesWhen: 'The day before the interview (automatic)', recipients: 'Candidate', cycle: 'interview' },
  EVALUATION_PENDING: { firesWhen: 'The interview is over and no scorecard is in (automatic)', recipients: 'Interviewer', cycle: 'interview' },
  INTERVIEWER_ASSIGNED: { firesWhen: 'An interview round is scheduled with an interviewer', recipients: 'Interviewer', cycle: 'interview' },
  INTERVIEWER_RESCHEDULED: { firesWhen: 'An interview the interviewer takes is moved', recipients: 'Interviewer', cycle: 'interview' },
  INTERVIEWER_REMINDER: { firesWhen: 'The day before the interview (automatic)', recipients: 'Interviewer', cycle: 'interview' },
  DOCUMENT_REQUEST: { firesWhen: 'HR requests documents from a candidate', recipients: 'Candidate', cycle: 'documents' },
  DOCUMENT_REUPLOAD: { firesWhen: 'HR rejects an uploaded document', recipients: 'Candidate', cycle: 'documents' },
  INTERVIEW_SELECTED: { firesWhen: 'The candidate clears the interview rounds', recipients: 'Candidate', cycle: 'interview' },
  INTERVIEW_REJECTED: { firesWhen: 'The candidate is rejected', recipients: 'Candidate', cycle: 'interview' },
  ON_HOLD: { firesWhen: 'The candidate is put on hold', recipients: 'Candidate', cycle: 'interview' },
  FINAL_SELECTION: { firesWhen: 'The final selection is approved', recipients: 'HR / requester', cycle: 'offer' },
  OFFER_LETTER: { firesWhen: 'HR sends the offer letter (PDF attached)', recipients: 'Candidate', cycle: 'offer' },
  OFFER_REMINDER: { firesWhen: 'The offer is still open near its validity date (automatic)', recipients: 'Candidate', cycle: 'offer' },
  OFFER_ACCEPTANCE: { firesWhen: 'The candidate accepts the offer', recipients: 'HR', cycle: 'offer' },
  APPOINTMENT_ORDER: { firesWhen: 'HR sends the joining letter (PDF attached)', recipients: 'Candidate', cycle: 'joining' },
  JOINING_REMINDER: { firesWhen: 'Before the joining date (automatic)', recipients: 'Candidate', cycle: 'joining' },
  JOINING_CONFIRMATION: { firesWhen: 'The joining is approved', recipients: 'Candidate', cycle: 'joining' },
  EMPLOYEE_CREATED: { firesWhen: 'HR converts the candidate to an employee in Employee Master', recipients: 'New employee — official email, else personal email', cycle: 'joining' },
  CANCELLATION: { firesWhen: 'HR closes the application', recipients: 'Candidate', cycle: 'apply' },
  INTERNSHIP_ACCEPTANCE: { firesWhen: 'HR sends the internship acceptance letter', recipients: 'Intern', cycle: 'internship' },
  INTERNSHIP_COMPLETION: { firesWhen: 'HR sends the internship completion certificate', recipients: 'Intern', cycle: 'internship' },
};

export const recruitmentCode = (key: string) => `REC_${key}`;

/** "Interviewer Assignment" → "REC_INTERVIEWER_ASSIGNED". */
export function recruitmentCodeForEvent(event: string): string | null {
  const key = (Object.keys(EVT) as (keyof typeof EVT)[]).find((k) => EVT[k] === event);
  return key ? recruitmentCode(key) : null;
}

const RECRUITMENT: CatalogTrigger[] = (Object.keys(EVT) as (keyof typeof EVT)[]).map((key) => {
  const event = EVT[key];
  const d = DEFAULT_TEMPLATES[event];
  return {
    code: recruitmentCode(key),
    group: 'Recruitment',
    name: event,
    ...REC_INFO[key],
    defaults: { subject: d.subject, heading: event, body: d.body },
    placeholders: [...PLACEHOLDERS, 'OfferValidUntil', 'AppointmentNo', 'DocumentList', 'SignatureName'],
    // EmployeeId / HrmsLink only have values once the candidate is an employee.
    locked: [],
    sample: REC_SAMPLE,
  };
});

/* ------------------------------------------------------------------ requisitions */

const REQ_SAMPLE = {
  ...SAMPLE_COMMON,
  RequisitionNo: 'MRF-2026-0012', Title: 'Backend Developer', Department: 'Product Engineering', Designation: 'Software Engineer',
  Vacancies: '2', Justification: 'New client project', RaisedBy: 'manager@yourcompany.com', Level: '1', TotalLevels: '2',
  Reason: 'Budget not approved this quarter', Link: 'https://hrms.yourcompany.com/approvals/recruitment/hiring',
};

const REQUISITIONS: CatalogTrigger[] = [
  {
    code: 'REQ_APPROVAL_NEEDED', group: 'Recruitment Approvals', name: 'Requisition — Approval Needed', cycle: 'requisition',
    firesWhen: 'A manpower requisition reaches an approval level', recipients: 'Approvers of that level',
    defaults: {
      subject: 'Approval needed — {{RequisitionNo}} {{Title}}',
      heading: 'Approval Needed',
      body: 'A manpower requisition is waiting for your approval (level {{Level}} of {{TotalLevels}}).\n\nRequisition: {{RequisitionNo}} — {{Title}}\nDepartment: {{Department}}\nDesignation: {{Designation}}\nVacancies: {{Vacancies}}\nJustification: {{Justification}}\nRaised by: {{RaisedBy}}\n\nReview it here: {{Link}}' + SIGN,
    },
    placeholders: ['RequisitionNo', 'Title', 'Department', 'Designation', 'Vacancies', 'Justification', 'RaisedBy', 'Level', 'TotalLevels', 'Link'],
    locked: [], sample: REQ_SAMPLE,
  },
  {
    code: 'REQ_APPROVED', group: 'Recruitment Approvals', name: 'Requisition — Approved', cycle: 'requisition',
    firesWhen: 'The last approver approves the requisition', recipients: 'Person who raised it',
    defaults: {
      subject: '{{RequisitionNo}} approved — {{Title}}',
      heading: 'Requisition Approved',
      body: 'Your manpower requisition {{RequisitionNo}} ({{Title}}) has been approved.\n\nHR can now create the job opening: {{Link}}' + SIGN,
    },
    placeholders: ['RequisitionNo', 'Title', 'Link'], locked: [], sample: REQ_SAMPLE,
  },
  {
    code: 'REQ_REJECTED', group: 'Recruitment Approvals', name: 'Requisition — Rejected', cycle: 'requisition',
    firesWhen: 'An approver rejects the requisition', recipients: 'Person who raised it',
    defaults: {
      subject: '{{RequisitionNo}} rejected — {{Title}}',
      heading: 'Requisition Rejected',
      body: 'Your manpower requisition {{RequisitionNo}} ({{Title}}) was rejected.\n\nReason: {{Reason}}\n\nYou can edit it and submit it again: {{Link}}' + SIGN,
    },
    placeholders: ['RequisitionNo', 'Title', 'Reason', 'Link'], locked: [], sample: REQ_SAMPLE,
  },
];

/* ------------------------------------------------------------------ visitor */

const VIS_SAMPLE = {
  ...SAMPLE_COMMON,
  VisitorName: 'Meena S', PassNo: 'VP/2026/0153', HostName: 'Priya R', VisitDate: '12 Nov 2026', Gate: 'Main Gate',
  CheckOutTime: '05:30 PM', Period: 'Nov 2026', TotalPasses: '48', Visitors: '61', FoodCoupons: '37', Greeting: 'Dear Priya,',
};
const VIS_ROWS = [
  { label: 'Visitor', value: 'Meena S' }, { label: 'Pass No', value: 'VP/2026/0153' }, { label: 'To meet', value: 'Priya R' },
  { label: 'Date', value: '12 Nov 2026' }, { label: 'Gate', value: 'Main Gate' }, { label: 'Purpose', value: 'Vendor meeting' },
];

const visitorPass = (action: 'SUBMITTED' | 'APPROVED' | 'REJECTED' | 'CANCELLED', o: { name: string; firesWhen: string; recipients: string; heading: string; intro: string; outro: string; subject: string }): CatalogTrigger => ({
  code: `VISITOR_PASS_${action}`, group: 'Visitor & Gate Pass', name: o.name, firesWhen: o.firesWhen, recipients: o.recipients, cycle: 'visitor',
  toggleEvent: true,
  defaults: { subject: o.subject, heading: o.heading, body: `[[STATUS]]\n\n{{Greeting}}\n\n${o.intro}\n\n[[DETAILS]]\n\n[[BUTTON]]\n\n${o.outro}` + SIGN },
  placeholders: ['Greeting', 'VisitorName', 'PassNo', 'HostName', 'VisitDate', 'Gate'],
  locked: ['STATUS', 'DETAILS', 'BUTTON'], sample: VIS_SAMPLE, sampleRows: VIS_ROWS,
});

const VISITOR: CatalogTrigger[] = [
  visitorPass('SUBMITTED', {
    name: 'Visitor Pass — Awaiting Approval', firesWhen: 'An employee requests a visitor pass', recipients: 'Approver',
    subject: 'Visitor pass awaiting approval — {{VisitorName}} ({{PassNo}})', heading: 'Visitor Pass Awaiting Approval',
    intro: 'A visitor pass request needs your approval. Please review the details below.',
    outro: 'The visitor is only issued a QR once the pass is approved.',
  }),
  visitorPass('APPROVED', {
    name: 'Visitor Pass — Approved', firesWhen: 'The visitor pass is approved', recipients: 'Host employee',
    subject: 'Visitor pass approved — {{VisitorName}} ({{PassNo}})', heading: 'Visitor Pass Approved',
    intro: 'The visitor pass below has been approved. The visitor has been emailed their QR pass and will be admitted at the gate shown.',
    outro: 'You will be notified when the visitor checks in and out.',
  }),
  visitorPass('REJECTED', {
    name: 'Visitor Pass — Rejected', firesWhen: 'The visitor pass is rejected', recipients: 'Host employee',
    subject: 'Visitor pass rejected — {{VisitorName}} ({{PassNo}})', heading: 'Visitor Pass Rejected',
    intro: 'The visitor pass below was not approved, so the visitor will not be admitted.',
    outro: 'Raise a fresh request if the visit is still needed.',
  }),
  visitorPass('CANCELLED', {
    name: 'Visitor Pass — Cancelled', firesWhen: 'The visitor pass is cancelled', recipients: 'Host employee',
    subject: 'Visitor pass cancelled — {{VisitorName}} ({{PassNo}})', heading: 'Visitor Pass Cancelled',
    intro: 'The visitor pass below has been cancelled and its QR is no longer valid.',
    outro: 'Raise a fresh request if the visit is still needed.',
  }),
  {
    code: 'VISITOR_QR_PASS', group: 'Visitor & Gate Pass', name: 'Visitor — QR Pass', cycle: 'visitor',
    firesWhen: 'The visitor pass is approved', recipients: 'Visitor',
    defaults: {
      subject: 'Your visit is approved — {{PassNo}}', heading: 'Visit Approved',
      body: 'Dear {{VisitorName}},\n\nYour visit has been approved. Present the QR below at the gate — it allows one check-in and one check-out.\n\n[[QR_CODE]]\n\n[[DETAILS]]\n\nCheck out at the gate when you leave — the same QR closes the visit.' + SIGN,
    },
    placeholders: ['VisitorName', 'PassNo', 'HostName', 'VisitDate', 'Gate'], locked: ['QR_CODE', 'DETAILS'], sample: VIS_SAMPLE, sampleRows: VIS_ROWS,
  },
  {
    code: 'VISITOR_CHECKIN_PASS', group: 'Visitor & Gate Pass', name: 'Visitor — Checked In', cycle: 'visitor',
    firesWhen: 'Security checks the visitor in (pass PDF attached)', recipients: 'Visitor',
    defaults: {
      subject: 'Your visitor pass — {{PassNo}}', heading: 'You Are Checked In',
      body: 'Dear {{VisitorName}},\n\nWelcome — your visitor pass is attached as a PDF badge. Show it at reception and remember to check out at the gate when you leave.\n\n[[DETAILS]]\n\nThe QR from your approval mail closes the visit at check-out.' + SIGN,
    },
    placeholders: ['VisitorName', 'PassNo', 'HostName'], locked: ['DETAILS'], sample: VIS_SAMPLE,
    sampleRows: [{ label: 'Pass', value: 'VP/2026/0153' }, { label: 'Valid till', value: '12 Nov 2026, 6:00 PM' }, { label: 'Food', value: 'YES — Canteen · Lunch' }],
  },
  {
    code: 'VISITOR_CHECKOUT_REMINDER', group: 'Visitor & Gate Pass', name: 'Visitor — Check-out Reminder', cycle: 'visitor',
    firesWhen: 'Before the planned check-out time (automatic)', recipients: 'Visitor',
    defaults: {
      subject: 'Reminder — please check out by {{CheckOutTime}} ({{PassNo}})', heading: 'Check-out Reminder',
      body: "Dear {{VisitorName}},\n\nYour visit's planned check-out time is {{CheckOutTime}}. Please show your QR pass at the security gate to check out.\n\nPass: {{PassNo}}\nCheck out by: {{CheckOutTime}}" + SIGN,
    },
    placeholders: ['VisitorName', 'PassNo', 'CheckOutTime'], locked: [], sample: VIS_SAMPLE,
  },
  {
    code: 'VISITOR_FOOD_SUMMARY', group: 'Visitor & Gate Pass', name: 'Visitor — Food Coupon Summary',
    firesWhen: 'Security sends the food-coupon summary (CSV attached)', recipients: 'Finance emails in Visitor Settings',
    defaults: {
      subject: 'Visitor food coupons — {{Period}}', heading: 'Visitor Food Coupons',
      body: 'Visitor pass & food-coupon summary for {{Period}}.\n\nTotal passes: {{TotalPasses}}\nVisitors: {{Visitors}}\nFood coupons: {{FoodCoupons}}\n\nThe per-party breakup is attached as CSV — use it for food-amount deduction against the supplier / customer.' + SIGN,
    },
    placeholders: ['Period', 'TotalPasses', 'Visitors', 'FoodCoupons'], locked: [], sample: VIS_SAMPLE,
  },
];

/* ------------------------------------------------------------------ account */

const ACCOUNT: CatalogTrigger[] = [
  {
    code: 'AUTH_PASSWORD_RESET', group: 'Account & Security', name: 'Password Reset', alwaysOn: true,
    firesWhen: 'A user asks for a password reset on the sign-in page', recipients: 'That user',
    defaults: {
      subject: 'Reset your {{CompanyName}} HRMS password', heading: 'Password Reset',
      body: "We received a request to reset your {{CompanyName}} HRMS password.\n\n[[BUTTON]]\n\nThe link is valid for 1 hour. If you didn't request this, you can ignore this email — your password won't change." + SIGN,
    },
    placeholders: ['UserEmail'], locked: ['BUTTON'], sample: { ...SAMPLE_COMMON, UserEmail: 'user@yourcompany.com' },
  },
];

/* ------------------------------------------------------------------ celebrations */

// Sent every morning by src/lib/birthdayMail.ts (2026-11-19). [[PHOTOS]] is the
// birthday person's photo (or initials when none is on file) with their name.
const BDAY_SAMPLE = {
  ...SAMPLE_COMMON,
  EmployeeName: 'Priya Ramesh', FirstName: 'Priya', Designation: 'Software Engineer', Department: 'Product Engineering',
  RecipientName: 'Arun', BirthdayNames: 'Priya Ramesh', BirthdayCount: '1',
};

const CELEBRATIONS: CatalogTrigger[] = [
  {
    code: 'BIRTHDAY_WISHES', group: 'Celebrations', name: 'Birthday Wishes', cycle: 'birthday',
    firesWhen: "On the employee's birthday, at 9:00 am (automatic)", recipients: 'The birthday employee — official email',
    defaults: {
      subject: 'Happy Birthday, {{FirstName}}! 🎂',
      heading: 'Happy Birthday!',
      body: 'Dear {{FirstName}},\n\n[[PHOTOS]]\n\nWishing you a very happy birthday! May the year ahead bring you good health, happiness and success in everything you do.\n\nThank you for all you bring to the team — enjoy your special day!' + SIGN,
    },
    placeholders: ['EmployeeName', 'FirstName', 'Designation', 'Department'], locked: ['PHOTOS'], sample: BDAY_SAMPLE,
  },
  {
    code: 'BIRTHDAY_TODAY_ALL', group: 'Celebrations', name: "Today's Birthdays — to all employees", cycle: 'birthday',
    firesWhen: 'On any day with a birthday, at 9:00 am (automatic)', recipients: 'Every other active employee — official email',
    defaults: {
      subject: "Today's birthday: {{BirthdayNames}} 🎉",
      heading: "Today's Birthdays",
      body: 'Dear {{RecipientName}},\n\nToday we celebrate the birthday of {{BirthdayNames}}.\n\n[[PHOTOS]]\n\nDo take a moment to wish them a wonderful day!' + SIGN,
    },
    placeholders: ['RecipientName', 'BirthdayNames', 'BirthdayCount'], locked: ['PHOTOS'], sample: BDAY_SAMPLE,
  },
];

export const CATALOG: CatalogTrigger[] = [...RECRUITMENT, ...REQUISITIONS, ...VISITOR, ...CELEBRATIONS, ...ACCOUNT];

const BY_CODE = new Map(CATALOG.map((t) => [t.code, t]));
export const catalogTrigger = (code: string) => BY_CODE.get(code) ?? null;

/** Notification-event codes the catalog draws itself (its entry wins on the page). */
export const CATALOG_EVENT_CODES = new Set(CATALOG.map((t) => t.code));

/* ------------------------------------------------------------------ notification groups */

/** Where a platform notification event sits on the page. */
export function notificationGroup(code: string, moduleCode: string): string {
  if (code.startsWith('WF_')) return 'Approval Workflow';
  if (code.startsWith('DOCUMENT_')) return 'Documents';
  if (code.startsWith('ANNOUNCEMENT')) return 'Announcements';
  switch (moduleCode) {
    case 'ATTN': return 'Attendance';
    case 'LEAV': return 'Leave';
    case 'ESSV': return 'Visitor & Gate Pass';
    case 'CORE': return 'Employee Lifecycle';
    case 'PAYR': return 'Payroll';
    case 'TRDV': return 'Learning';
    case 'PERF': return 'Performance';
    case 'FNFS': return 'Full & Final';
    default: return 'Other';
  }
}

export const GROUP_ORDER = [
  'Recruitment', 'Recruitment Approvals', 'Attendance', 'Leave', 'Approval Workflow', 'Employee Lifecycle', 'Documents',
  'Visitor & Gate Pass', 'Performance', 'Learning', 'Full & Final', 'Payroll', 'Celebrations', 'Announcements', 'Account & Security', 'Other',
];

/* ------------------------------------------------------------------ validation */

const TOKEN = /\[\[([A-Z_]+)\]\]/g;

/** Problems with a company's wording for a catalog trigger; empty when it can be saved. */
export function catalogProblems(t: CatalogTrigger, v: { subject: string; heading: string; body: string }): string[] {
  const out: string[] = [];
  if (!v.subject.trim()) out.push('Subject is required');
  if (v.subject.length > 300) out.push('Subject is too long (max 300 characters)');
  if (!v.heading.trim()) out.push('Heading is required');
  if (v.heading.length > 120) out.push('Heading is too long (max 120 characters)');
  if (!v.body.trim()) out.push('Message is required');
  const used = [...v.body.matchAll(TOKEN)].map((m) => m[1]);
  for (const b of t.locked) {
    const n = used.filter((u) => u === b).length;
    if (n === 0) out.push(`The ${BLOCK_LABELS[b]} block [[${b}]] must stay in the message`);
    if (n > 1) out.push(`The ${BLOCK_LABELS[b]} block [[${b}]] can appear only once`);
  }
  for (const u of new Set(used)) if (!t.locked.includes(u as LockedBlock)) out.push(`[[${u}]] is not a block this mail has`);
  const allowed = new Set([...t.placeholders, ...BRAND_PLACEHOLDERS]);
  for (const m of `${v.subject}\n${v.heading}\n${v.body}`.matchAll(/\{\{\s*(\w+)\s*\}\}/g)) {
    if (!allowed.has(m[1])) out.push(`{{${m[1]}}} is not a field this mail can fill`);
  }
  return [...new Set(out)];
}
