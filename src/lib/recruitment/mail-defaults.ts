/**
 * Recruitment mail events and their ready-made wording. Pure data (no database)
 * so the mail catalog (Masters → Mail Templates) and the mailer share it.
 * A company's own wording, when saved, lives in MailTemplate and wins over this.
 */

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
  EMPLOYEE_CREATED: 'Employee ID Assigned',
  CANCELLATION: 'Recruitment Cancellation',
  INTERNSHIP_ACCEPTANCE: 'Internship Acceptance',
  INTERNSHIP_COMPLETION: 'Internship Completion',
} as const;

/** Template `event` values that count as the same event (older seeded templates use snake_case). */
export const ALIASES: Record<string, string[]> = {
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
  'InterviewDate', 'InterviewTime', 'InterviewerName', 'MeetingLink', 'InterviewMode', 'JoinLink', 'Venue', 'ModeNote', 'JDNote', 'JoiningDate', 'OfferNo', 'InternId', 'InternshipPeriod', 'MentorName',
  'EmployeeId', 'HrmsLink',
  'CompanyName', 'HRContact', 'SignatureName',
] as const;

/* -------------------------------------------------------- default templates */

const SIGN = '\n\nRegards,\n{{SignatureName}}\n{{CompanyName}}';
const POSITION = 'Position: {{Designation}}\nDepartment: {{Department}}';
// Mode-aware rows: only one of Meeting Link / Venue has a value, and an empty row is dropped from the email.
const PLACE_ROWS = 'Mode: {{InterviewMode}}\nMeeting Link: {{JoinLink}}\nVenue: {{Venue}}';
const INTERVIEW_BLOCK = `\n\n${POSITION}\nInterview: {{InterviewLevel}} — {{InterviewType}}\nDate: {{InterviewDate}}\nTime: {{InterviewTime}}\nInterviewer: {{InterviewerName}}\n${PLACE_ROWS}\n\n{{ModeNote}}`;
const ROUND_BLOCK = `\n\nCandidate: {{CandidateName}}\nApplication No: {{ApplicationNo}}\nRound: {{InterviewLevel}} — {{InterviewType}}\nDate: {{InterviewDate}}\nTime: {{InterviewTime}}\n${PLACE_ROWS}`;

/** Used when no active Email Template exists for an event; HR can override any of them in the master. */
export const DEFAULT_TEMPLATES: Record<string, { subject: string; body: string }> = {
  [EVT.APPLICATION_RECEIVED]: { subject: 'Application received — {{CompanyName}}', body: `Dear {{CandidateName}},\n\nThank you for your interest in {{CompanyName}}. We have received your application and our team will contact you shortly.\n\nApplication No: {{ApplicationNo}}\n${POSITION}` + SIGN },
  [EVT.CALL_INVITATION]: { subject: 'Interview invitation — {{CompanyName}}', body: `Dear {{CandidateName}},\n\nThank you for speaking with us. We would like to take your application forward to the interview stage, and the schedule will follow shortly.\n\nApplication No: {{ApplicationNo}}\n${POSITION}` + SIGN },
  [EVT.INTERVIEW_SCHEDULED]: { subject: 'Interview scheduled — {{CompanyName}}', body: 'Dear {{CandidateName}},\n\nYour interview has been scheduled. The details are below.' + INTERVIEW_BLOCK + '\n\n{{JDNote}}' + SIGN },
  [EVT.INTERVIEW_RESCHEDULED]: { subject: 'Interview rescheduled — {{CompanyName}}', body: 'Dear {{CandidateName}},\n\nYour interview has been rescheduled. The new details are below.' + INTERVIEW_BLOCK + '\n\n{{JDNote}}' + SIGN },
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
  [EVT.EMPLOYEE_CREATED]: { subject: 'Your Employee ID — {{EmployeeId}} — {{CompanyName}}', body: `Dear {{CandidateName}},\n\nWelcome to {{CompanyName}}! You have been added to our employee records. Please use your Employee ID in all communication with HR.\n\nEmployee ID: {{EmployeeId}}\n${POSITION}\nDate of Joining: {{JoiningDate}}\nHRMS: {{HrmsLink}}\n\nHR will share your HRMS login details separately.` + SIGN },
  [EVT.INTERNSHIP_ACCEPTANCE]: { subject: 'Your internship with {{CompanyName}} — {{InternId}}', body: 'Dear {{CandidateName}},\n\nCongratulations! You have been accepted for an internship with {{CompanyName}}. Your internship acceptance letter is attached to this email.\n\nIntern ID: {{InternId}}\nDepartment: {{Department}}\nInternship Period: {{InternshipPeriod}}\nMentor: {{MentorName}}\n\nPlease report to the HR department on your first day with a copy of this letter and your college ID card.' + SIGN },
  [EVT.INTERNSHIP_COMPLETION]: { subject: 'Internship completion certificate — {{CompanyName}}', body: 'Dear {{CandidateName}},\n\nThank you for completing your internship with {{CompanyName}}. Your internship completion certificate is attached to this email.\n\nIntern ID: {{InternId}}\nDepartment: {{Department}}\nInternship Period: {{InternshipPeriod}}\n\nWe wish you every success.' + SIGN },
  [EVT.CANCELLATION]: { subject: 'Your application has been closed — {{CompanyName}}', body: 'Dear {{CandidateName}},\n\nYour application ({{ApplicationNo}}) has been closed. Thank you for your time and your interest in {{CompanyName}}.' + SIGN },
};
