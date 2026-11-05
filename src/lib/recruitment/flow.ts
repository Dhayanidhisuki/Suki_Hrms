/**
 * The Recruitment flow: where a candidate stands and the one next action
 * (docs/RECRUITMENT_FLOW_2026-11-04.md §1).
 *
 * The answer comes from what actually happened — interviews held, documents
 * verified, offer and joining records — not only from the status label, which
 * can lag behind or disagree with those records. Pure function: the facts are
 * loaded by flow-facts.ts, and the list and Candidate 360° both read this.
 */

export type FlowStageKey =
  | 'applied'
  | 'screening'
  | 'interview'
  | 'evaluation'
  | 'documents'
  | 'selection'
  | 'offer'
  | 'joining'
  | 'employee'
  | 'closed';

export type FlowTone = 'info' | 'warning' | 'success' | 'neutral';

export const FLOW_STAGES: readonly { key: FlowStageKey; label: string; short: string; tone: FlowTone }[] = [
  { key: 'applied', label: 'Applied', short: 'Applied', tone: 'info' },
  { key: 'screening', label: 'Screening', short: 'Screen', tone: 'warning' },
  { key: 'interview', label: 'Interview', short: 'Interview', tone: 'info' },
  { key: 'evaluation', label: 'Evaluation', short: 'Evaluate', tone: 'warning' },
  { key: 'documents', label: 'Documents', short: 'Docs', tone: 'warning' },
  { key: 'selection', label: 'Selection', short: 'Select', tone: 'warning' },
  { key: 'offer', label: 'Offer', short: 'Offer', tone: 'success' },
  { key: 'joining', label: 'Joining', short: 'Join', tone: 'success' },
  { key: 'employee', label: 'Employee', short: 'Employee', tone: 'success' },
  { key: 'closed', label: 'Closed', short: 'Closed', tone: 'neutral' },
];

/** The stepper: every stage except the Closed bucket. */
export const FLOW_STEPS = FLOW_STAGES.filter((s) => s.key !== 'closed');

export function flowStage(key: string) {
  return FLOW_STAGES.find((s) => s.key === key) ?? FLOW_STAGES[0];
}

/** Stages before `key`, for the stepper's completed list. */
export function completedFlowStages(key: FlowStageKey): string[] {
  const i = FLOW_STEPS.findIndex((s) => s.key === key);
  return i < 0 ? [] : FLOW_STEPS.slice(0, i).map((s) => s.key);
}

export type ActionOwner = 'hr' | 'interviewer' | 'approver';

export interface FlowAction {
  label: string;
  href: string;
  owner: ActionOwner;
}

export interface CandidateFlow {
  stage: FlowStageKey;
  /** Plain words for where this candidate stands, e.g. "Level 2 — not scheduled". */
  statusText: string;
  /** The one next action; null when nothing is left to do or someone else must act first. */
  action: FlowAction | null;
  /** Who everyone else is waiting on, e.g. "Waiting for Asha Rao to evaluate". */
  waitingOn: string | null;
  /** Assigned interviewer of the open interview, so the screen can offer them Evaluate. */
  interviewerEmployeeId: number | null;
  /** Something HR should notice, e.g. the missing documents. */
  note: string | null;
  done: boolean;
  closed: boolean;
  /** Set by flow-facts for the signed-in user: may they take `action` themselves? */
  canAct: boolean;
  /** The approval waiting behind an approver action, so the viewer can be matched against it. */
  approval: { entityType: 'Selection' | 'InterviewOverride' | 'Joining'; entityId: number } | null;
}

export interface DocStageFacts {
  ok: boolean;
  missing: string[];
  notVerified: string[];
  requiredCount: number;
}

export interface FlowFacts {
  candidateId: number;
  statusCode: string | null;
  statusName: string | null;
  converted: boolean;
  lastCallOutcome: string | null;
  openInterview: {
    id: number;
    levelName: string;
    scheduledDate: Date | string;
    startTime: string;
    interviewerId: number;
    interviewerName: string;
  } | null;
  /** Evaluation summary whose result override is awaiting approval. */
  pendingOverrideId: number | null;
  /** Next level to hold; null when none is left. `mandatory` false means it may be skipped. */
  nextLevel: { name: string; retry: boolean; mandatory: boolean } | null;
  offer: { id: number; offerNo: string; status: string; acceptedAt: Date | string | null } | null;
  appointment: { apptNo: string; status: string } | null;
  joining: { id: number; approvalStatus: string; joiningStatus: string } | null;
  /** Mandatory checklist items still "Not Received". */
  checklistPending: number;
  docsBeforeOffer: DocStageFacts;
  docsBeforeJoining: DocStageFacts;
}

const A = '/recruitment/applicants';
const I = '/recruitment/interviews';
const S = '/recruitment/offer-joining';

const q = (base: string, tab: string, id: number, extra?: Record<string, string>) =>
  `${base}?${new URLSearchParams({ tab, candidateId: String(id), ...(extra ?? {}) })}`;

const TERMINAL: Record<string, string> = {
  REJECTED: 'Rejected',
  ON_HOLD: 'On Hold',
  WITHDRAWN: 'Withdrawn',
  CANCELLED: 'Cancelled',
};

export function isClosedStatus(code: string | null | undefined): boolean {
  return !!code && code in TERMINAL;
}

const fmtDay = (d: Date | string) => new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', timeZone: 'UTC' });

function docNote(d: DocStageFacts): string | null {
  const parts: string[] = [];
  if (d.missing.length) parts.push(`Not uploaded: ${d.missing.join(', ')}`);
  if (d.notVerified.length) parts.push(`Not verified: ${d.notVerified.join(', ')}`);
  return parts.length ? parts.join(' · ') : null;
}

const flow = (stage: FlowStageKey, statusText: string, action: FlowAction | null, extra: Partial<CandidateFlow> = {}): CandidateFlow => ({
  stage,
  statusText,
  action,
  waitingOn: null,
  interviewerEmployeeId: null,
  note: null,
  done: false,
  closed: false,
  canAct: false,
  approval: null,
  ...extra,
});

export function computeFlow(f: FlowFacts): CandidateFlow {
  const id = f.candidateId;
  const s = f.statusCode ?? 'NEW';
  const hr = (label: string, href: string): FlowAction => ({ label, href, owner: 'hr' });

  // ── Finished ──
  if (f.converted || s === 'EMPLOYEE_CREATED') {
    return flow('employee', 'Employee created', null, { done: true });
  }

  // ── Closed ──
  if (s in TERMINAL) return flow('closed', TERMINAL[s], null, { closed: true });

  // ── Joining ──
  if (f.joining) {
    if (f.joining.approvalStatus === 'Approved') {
      return flow('employee', 'Joining approved — not yet an employee', hr('Convert to Employee', q(S, 'joining', id, { sub: 'progress' })));
    }
    if (f.joining.approvalStatus === 'Rejected') {
      return flow('joining', 'Joining rejected', null, { note: 'The joining was rejected. Reject the candidate, or ask an Admin to reopen.' });
    }
    if (f.checklistPending > 0) {
      return flow('joining', `Joining started — ${f.checklistPending} checklist item${f.checklistPending === 1 ? '' : 's'} pending`, hr('Complete Checklist', q(S, 'joining', id, { sub: 'progress' })));
    }
    return flow('joining', 'Checklist complete — awaiting joining approval', { label: 'Approve Joining', href: q(S, 'joining', id, { sub: 'progress' }), owner: 'approver' }, { waitingOn: 'Waiting for joining approval', approval: { entityType: 'Joining', entityId: f.joining.id } });
  }

  // ── Offer accepted → joining letter ──
  const offer = f.offer;
  const accepted = offer && (offer.status === 'Accepted' || (offer.status === 'Closed' && offer.acceptedAt != null));
  if (accepted) {
    const appt = f.appointment;
    if (appt?.status === 'Accepted') return flow('joining', 'Joining letter accepted', hr('Start Joining', q(S, 'joining', id, { sub: 'progress' })));
    if (appt?.status === 'Sent') return flow('joining', 'Joining letter sent', hr('Record Letter Acceptance', q(S, 'joining-letter', id)));
    if (appt?.status === 'Draft' || appt?.status === 'Generated') return flow('joining', 'Joining letter ready to send', hr('Send Joining Letter', q(S, 'joining-letter', id)));
    if (!f.docsBeforeJoining.ok) {
      return flow('joining', 'Offer accepted — joining documents pending', hr('Collect Joining Documents', q(S, 'documents', id)), { note: docNote(f.docsBeforeJoining) });
    }
    return flow('joining', 'Offer accepted', hr('Issue Joining Letter', q(S, 'joining-letter', id)));
  }

  // ── Selection and offer ──
  if (offer) {
    switch (offer.status) {
      case 'Draft':
        return flow('selection', 'Selection proposed — awaiting approval', { label: 'Approve Selection', href: '/approvals/recruitment/final-selection', owner: 'approver' }, { waitingOn: 'Waiting for selection approval', approval: { entityType: 'Selection', entityId: offer.id } });
      case 'Pending Offer':
        return flow('offer', 'Selection approved', hr('Generate Offer', q(S, 'offer', id)));
      case 'Generated':
        return flow('offer', 'Offer letter generated', hr('Send Offer', q(S, 'offer', id)));
      case 'Sent':
        return flow('offer', 'Offer sent — awaiting the candidate', hr('Record Candidate Response', q(S, 'offer', id)));
      case 'Rejected':
      case 'Expired':
        // A rejected selection proposal is also a Rejected row; it sends the candidate back to Documents Verified, handled below.
        if (s === 'OFFER_REJECTED') return flow('offer', offer.status === 'Expired' ? 'Offer expired' : 'Offer declined', hr('Revise Offer', q(S, 'offer', id)));
        break;
      default:
        break;
    }
  }

  // ── Evaluation ──
  if (f.pendingOverrideId != null) {
    return flow('evaluation', 'Result override awaiting approval', { label: 'Approve Override', href: '/approvals/recruitment/interview-override', owner: 'approver' }, { waitingOn: 'Waiting for override approval', approval: { entityType: 'InterviewOverride', entityId: f.pendingOverrideId } });
  }
  if (f.openInterview) {
    const o = f.openInterview;
    return flow('evaluation', `${o.levelName} — ${fmtDay(o.scheduledDate)}, ${o.startTime}`, { label: 'Evaluate', href: q(I, 'evaluation', id, { scheduleId: String(o.id) }), owner: 'interviewer' }, {
      waitingOn: `Waiting for ${o.interviewerName} to evaluate`,
      interviewerEmployeeId: o.interviewerId,
    });
  }

  // ── Documents and selection ──
  if (s === 'DOCUMENT_VERIFICATION' || s === 'DOCUMENTS_VERIFIED' || s === 'FINAL_APPROVAL') {
    if (!f.docsBeforeOffer.ok) {
      return flow('documents', 'Before-offer documents pending', hr('Verify Documents', q(S, 'documents', id)), { note: docNote(f.docsBeforeOffer) });
    }
    return flow('selection', 'Documents verified', hr('Propose Selection', q(S, 'selection', id)));
  }

  // ── Interview ──
  if (s === 'CALL_INTERVIEW' || s.startsWith('INTERVIEW_')) {
    const stage: FlowStageKey = s === 'CALL_INTERVIEW' ? 'screening' : 'interview';
    if (f.nextLevel) {
      const { name, retry } = f.nextLevel;
      return flow(stage, retry ? `${name} — re-interview needed` : s === 'CALL_INTERVIEW' ? 'Call cleared' : `${name} — not scheduled`, hr(retry ? 'Schedule Re-interview' : 'Schedule Interview', q(I, 'scheduling', id)), { note: stage === 'interview' || retry ? null : `Next: ${name}` });
    }
    // Every level is passed but the status never moved on.
    if (!f.docsBeforeOffer.ok) return flow('documents', 'Interviews complete', hr('Verify Documents', q(S, 'documents', id)), { note: docNote(f.docsBeforeOffer) });
    return flow('selection', 'Interviews complete', hr('Propose Selection', q(S, 'selection', id)));
  }

  // ── Later statuses with no record behind them (old data) ──
  if (s.startsWith('OFFER_') || s.startsWith('APPOINTMENT_') || s.startsWith('JOINING_') || s === 'JOINED') {
    return flow('selection', `${f.statusName ?? s} — no matching record`, hr('Propose Selection', q(S, 'selection', id)), { note: 'The status says this candidate is further along, but no offer or joining record exists.' });
  }

  // ── Screening ──
  if (s === 'SCREENING' || f.lastCallOutcome) {
    return flow('screening', f.lastCallOutcome ? `Last call: ${f.lastCallOutcome}` : 'Screening', hr('Log Screening Call', q(A, 'screening', id)));
  }
  return flow('applied', 'New application', hr('Log Screening Call', q(A, 'screening', id)));
}
