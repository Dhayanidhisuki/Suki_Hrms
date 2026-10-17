/**
 * Recruitment pipeline — stage groups and the "next step" for each candidate
 * status (BRD §5.2, §5.18). Plain module so both the pipeline grid and the
 * Candidate 360° header read the same map.
 *
 * Status codes come from the Recruitment Status master (prisma/seed-recruitment.ts
 * seeds the 20 core ones; the API also writes a few appointment/joining codes
 * that only the demo seed creates). Unknown codes fall back to the master's
 * `stageCategory` so a custom status still lands in a sensible group.
 */

import { RECRUITMENT_PATHS } from './tabDefs';

export type StageGroupKey =
  | 'applied'
  | 'screening'
  | 'interview'
  | 'verification'
  | 'selection'
  | 'offer'
  | 'joining'
  | 'closed';

export interface StageGroup {
  key: StageGroupKey;
  label: string;
  short: string;
  statusCodes: readonly string[];
  /** Master `stageCategory` values that map here when the code is unknown. */
  categories: readonly string[];
  tone: 'default' | 'success' | 'warning' | 'danger' | 'neutral';
}

/** Ordered pipeline. `closed` is terminal and is not a stepper step. */
export const STAGE_GROUPS: readonly StageGroup[] = [
  { key: 'applied', label: 'Applied', short: 'Applied', statusCodes: ['NEW'], categories: [], tone: 'default' },
  { key: 'screening', label: 'Screening', short: 'Screen', statusCodes: ['SCREENING', 'CALL_INTERVIEW'], categories: ['Screening'], tone: 'warning' },
  {
    key: 'interview',
    label: 'Interview',
    short: 'Interview',
    statusCodes: ['INTERVIEW_SCHEDULED', 'INTERVIEW_LEVEL_1', 'INTERVIEW_LEVEL_2', 'INTERVIEW_LEVEL_3'],
    categories: ['Interview'],
    tone: 'default',
  },
  { key: 'verification', label: 'Verification', short: 'Verify', statusCodes: ['DOCUMENT_VERIFICATION', 'DOCUMENTS_VERIFIED'], categories: ['Verification'], tone: 'warning' },
  { key: 'selection', label: 'Selection', short: 'Select', statusCodes: ['FINAL_APPROVAL'], categories: ['Selection'], tone: 'warning' },
  {
    key: 'offer',
    label: 'Offer',
    short: 'Offer',
    statusCodes: ['OFFER_GENERATED', 'OFFER_SENT', 'OFFER_ACCEPTED', 'OFFER_REJECTED', 'APPOINTMENT_DRAFT', 'APPOINTMENT_ISSUED', 'APPOINTMENT_ACCEPTED'],
    categories: ['Offer', 'Appointment'],
    tone: 'success',
  },
  {
    key: 'joining',
    label: 'Joining',
    short: 'Join',
    statusCodes: ['JOINING_PENDING', 'JOINING_APPROVAL', 'JOINING_APPROVED', 'JOINED', 'EMPLOYEE_CREATED'],
    categories: ['Joining'],
    tone: 'success',
  },
  { key: 'closed', label: 'Closed', short: 'Closed', statusCodes: ['REJECTED', 'ON_HOLD', 'WITHDRAWN', 'CANCELLED'], categories: [], tone: 'neutral' },
];

/** The stepper steps — every group except the terminal bucket. */
export const STAGE_STEPS = STAGE_GROUPS.filter((g) => g.key !== 'closed');

export const TERMINAL_CODES = new Set(['REJECTED', 'ON_HOLD', 'WITHDRAWN', 'CANCELLED']);

export function isTerminalCode(code: string | null | undefined): boolean {
  return !!code && TERMINAL_CODES.has(code);
}

export function stageGroupFor(
  statusCode: string | null | undefined,
  stageCategory?: string | null,
): StageGroup {
  if (statusCode) {
    const byCode = STAGE_GROUPS.find((g) => g.statusCodes.includes(statusCode));
    if (byCode) return byCode;
  }
  if (stageCategory) {
    const byCat = STAGE_GROUPS.find((g) => g.categories.includes(stageCategory));
    if (byCat) return byCat;
  }
  return STAGE_GROUPS[0];
}

export function stageGroupByKey(key: string): StageGroup | undefined {
  return STAGE_GROUPS.find((g) => g.key === key);
}

/** Group keys at or before the given one, for the stepper's completed list. */
export function completedStageKeys(active: StageGroupKey): string[] {
  const idx = STAGE_STEPS.findIndex((g) => g.key === active);
  if (idx < 0) return [];
  return STAGE_STEPS.slice(0, idx).map((g) => g.key);
}

export interface PipelineAction {
  label: string;
  href: string;
}

export interface NextStep {
  primary: PipelineAction;
  secondary?: PipelineAction;
}

const q = (base: string, tab: string, candidateId: number, extra?: Record<string, string>) => {
  const params = new URLSearchParams({ tab, candidateId: String(candidateId), ...(extra ?? {}) });
  return `${base}?${params}`;
};

/**
 * Live facts the list / 360 APIs return so the next step reflects what has
 * actually happened, not just the status label.
 */
export interface NextStepContext {
  /** An interview is Pending/Scheduled (not yet evaluated). */
  hasPendingInterview?: boolean;
  /** OfferLetter.status of the latest proposal/offer, if any. */
  latestOfferStatus?: string | null;
}

const APPROVALS_FINAL_SELECTION = '/approvals/recruitment/final-selection';

/**
 * The one thing HR should do next for a candidate in this status, plus an
 * optional secondary route. Terminal and end-of-pipeline statuses return null.
 */
export function nextStepFor(
  statusCode: string | null | undefined,
  candidateId: number,
  ctx: NextStepContext = {},
): NextStep | null {
  const A = RECRUITMENT_PATHS.applicants;
  const I = RECRUITMENT_PATHS.interviews;
  const O = RECRUITMENT_PATHS.offerJoining;

  switch (statusCode) {
    case 'NEW':
    case 'SCREENING':
      return { primary: { label: 'Call Interview', href: q(A, 'call-interview', candidateId) } };
    case 'CALL_INTERVIEW':
      return { primary: { label: 'Schedule Interview', href: q(I, 'scheduling', candidateId) } };
    case 'INTERVIEW_SCHEDULED':
    case 'INTERVIEW_LEVEL_1':
    case 'INTERVIEW_LEVEL_2':
    case 'INTERVIEW_LEVEL_3':
      // Evaluate only while an interview is actually waiting to be scored;
      // once the last one is evaluated the next move is the next round.
      if (ctx.hasPendingInterview === false) {
        return { primary: { label: 'Schedule Interview', href: q(I, 'scheduling', candidateId) } };
      }
      return {
        primary: { label: 'Evaluate', href: q(I, 'evaluation', candidateId) },
        secondary: { label: 'Schedule next level', href: q(I, 'scheduling', candidateId) },
      };
    case 'DOCUMENT_VERIFICATION':
      return { primary: { label: 'Verify Documents', href: q(I, 'verification', candidateId) } };
    case 'DOCUMENTS_VERIFIED':
      return { primary: { label: 'Propose Selection', href: q(O, 'selection', candidateId) } };
    case 'FINAL_APPROVAL':
      // The proposal is a Draft until the approver signs off; the offer can't
      // be generated before that, so point at the approval queue instead.
      if (ctx.latestOfferStatus === 'Draft') {
        return {
          primary: { label: 'Approve Selection', href: APPROVALS_FINAL_SELECTION },
          secondary: { label: 'View proposal', href: q(O, 'selection', candidateId) },
        };
      }
      return { primary: { label: 'Generate Offer', href: q(O, 'offer', candidateId) } };
    case 'OFFER_GENERATED':
      return { primary: { label: 'Send Offer', href: q(O, 'offer', candidateId) } };
    case 'OFFER_SENT':
      return { primary: { label: 'Track Offer', href: q(O, 'offer', candidateId) } };
    case 'OFFER_REJECTED':
      return { primary: { label: 'Revise Offer', href: q(O, 'offer', candidateId) } };
    case 'OFFER_ACCEPTED':
    case 'APPOINTMENT_DRAFT':
    case 'APPOINTMENT_ISSUED':
      return { primary: { label: 'Appointment Order', href: q(O, 'appointment', candidateId) } };
    case 'APPOINTMENT_ACCEPTED':
    case 'JOINING_PENDING':
    case 'JOINING_APPROVAL':
      return { primary: { label: 'Joining', href: q(O, 'joining', candidateId, { sub: 'checklist' }) } };
    case 'JOINING_APPROVED':
    case 'JOINED':
      return { primary: { label: 'Convert to Employee', href: q(O, 'joining', candidateId, { sub: 'push-to-employee' }) } };
    default:
      return null;
  }
}

/** Whole days since an ISO timestamp — for the "in stage for N days" hint. */
export function daysSince(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const ms = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(ms)) return null;
  return Math.max(0, Math.floor(ms / 86_400_000));
}
