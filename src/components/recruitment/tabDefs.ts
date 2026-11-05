/**
 * Tab definitions for the Recruitment module's tab-based pages.
 * Plain module (no 'use client') so both server pages and the client tab
 * strip can import it — mirrors components/masters/employeeMasterTabs.ts.
 * (Named tabDefs rather than recruitmentTabs so it can't collide with
 * RecruitmentTabs.tsx on case-insensitive filesystems.)
 *
 * The flow these pages follow: docs/RECRUITMENT_FLOW_2026-11-04.md. Older tab
 * keys still arrive through bookmarks and links; the *_TAB_ALIASES maps send
 * them to the tab that holds that work now.
 */

export type RecruitmentTabDef = {
  key: string;
  label: string;
  /** What the tab is for. */
  summary: string;
  /** Nested sub-tabs (Joining tab inside Selection & Joining). */
  subs?: readonly RecruitmentTabDef[];
};

export const RECRUITMENT_PATHS = {
  dashboard: '/recruitment/dashboard',
  applicants: '/recruitment/applicants',
  interviews: '/recruitment/interviews',
  offerJoining: '/recruitment/offer-joining',
  jobPostings: '/recruitment/job-postings',
  internship: '/recruitment/internship',
} as const;

/* ------------------------------ Applicants ------------------------------ */

export const APPLICANT_TABS = [
  { key: 'overview', label: 'Overview', summary: 'Every candidate, their stage and the one next action. Add applicants here.' },
  { key: 'screening', label: 'Screening Calls', summary: 'Who to call next, and the outcome of each call.' },
  { key: 'follow-ups', label: 'Follow-ups', summary: 'Optional reminders on candidates: overdue, today and upcoming.' },
  { key: 'register', label: 'Old Applicant Register', summary: 'The simple register that predates this pipeline, kept for records entered there.' },
  { key: 'candidate-360', label: 'Candidate 360°', summary: 'Everything about one candidate in one place.' },
] as const satisfies readonly RecruitmentTabDef[];

export const APPLICANT_TAB_ALIASES: Record<string, string> = {
  pipeline: 'overview',
  'new-applicant': 'overview',
  'call-interview': 'screening',
  'applicant-list': 'register',
};

export type ApplicantTabKey = (typeof APPLICANT_TABS)[number]['key'];

/* ------------------------------ Interviews ------------------------------ */

export const INTERVIEW_TABS = [
  { key: 'scheduling', label: 'Schedule', summary: 'Schedule, reschedule or cancel interviews.' },
  { key: 'my-interviews', label: 'My Interviews', summary: 'Interviews assigned to you.' },
  { key: 'evaluation', label: 'Evaluation', summary: 'Score an interview and record the result.' },
] as const satisfies readonly RecruitmentTabDef[];

export type InterviewTabKey = (typeof INTERVIEW_TABS)[number]['key'];

/* --------------------------- Joining sub-tabs --------------------------- */

export const JOINING_SUB_TABS = [
  { key: 'progress', label: 'Checklist & Approval', summary: 'Start joining, tick the checklist, approve, and convert to employee.' },
  { key: 'forms', label: 'Joining Forms', summary: 'Joining form, joining report, statutory forms and other documents.' },
] as const satisfies readonly RecruitmentTabDef[];

export type JoiningSubTabKey = (typeof JOINING_SUB_TABS)[number]['key'];

/** The forms inside Joining Forms. Their keys are also the old ?sub= values. */
export const JOINING_FORMS = [
  { key: 'application', label: 'Joining Form' },
  { key: 'joining-report', label: 'Joining Report' },
  { key: 'gratuity', label: 'Gratuity Form F' },
  { key: 'pf', label: 'PF Form 2' },
  { key: 'esi', label: 'ESI Form 1' },
  { key: 'insurance', label: 'Insurance Form' },
  { key: 'other-documents', label: 'Other Documents' },
] as const;

/* ---------------------------- Selection & Joining ---------------------------- */

export const OFFER_JOINING_TABS = [
  { key: 'documents', label: 'Documents', summary: 'Documents due before the offer letter and before the joining letter.' },
  { key: 'selection', label: 'Final Selection', summary: 'Propose salary and joining date, and send for approval.' },
  { key: 'offer', label: 'Offer Letter', summary: 'Generate and send the offer, and record the response.' },
  { key: 'joining-letter', label: 'Joining Letter', summary: 'Issue the joining letter (appointment order) after the offer is accepted.' },
  { key: 'joining', label: 'Joining', summary: 'Joining checklist, forms, approval and conversion to employee.', subs: JOINING_SUB_TABS },
] as const satisfies readonly RecruitmentTabDef[];

export const OFFER_JOINING_TAB_ALIASES: Record<string, string> = {
  appointment: 'joining-letter',
};

export type OfferJoiningTabKey = (typeof OFFER_JOINING_TABS)[number]['key'];

/* ------------------------------- Helpers ------------------------------- */

export function findRecruitmentTab<T extends { readonly key: string }>(
  tabs: readonly T[],
  key: unknown,
): T {
  return tabs.find((t) => t.key === key) ?? tabs[0];
}
