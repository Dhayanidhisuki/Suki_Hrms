/**
 * Allowed status moves for offers and appointment orders. The PATCH routes
 * take a free-text status, so without this an Offer could go Draft → Accepted
 * (skipping the approval chain) or an Accepted appointment back to Draft.
 */

export const OFFER_STATUSES = ['Draft', 'Pending Offer', 'Generated', 'Sent', 'Negotiating', 'Accepted', 'Rejected', 'Expired', 'Closed'] as const;

/** Moves the PATCH route accepts. Draft → Pending Offer / Rejected is the approval chain's; → Sent is the send action's. */
export const OFFER_TRANSITIONS: Record<string, string[]> = {
  Draft: [],
  'Pending Offer': ['Closed'],
  Generated: ['Closed'],
  Sent: ['Accepted', 'Negotiating', 'Rejected', 'Expired', 'Closed'],
  // Applicant negotiating after release: HR changes the draft salary, then Re-offer (a new version).
  Negotiating: ['Rejected', 'Closed'],
  Accepted: ['Rejected', 'Closed'],
  Rejected: ['Closed'],
  Expired: ['Closed'],
  Closed: [],
};

export const APPOINTMENT_STATUSES = ['Draft', 'Generated', 'Sent', 'Accepted', 'Declined', 'Expired', 'Closed'] as const;

export const APPOINTMENT_TRANSITIONS: Record<string, string[]> = {
  Draft: ['Sent', 'Closed'],
  Generated: ['Sent', 'Closed'],
  Sent: ['Accepted', 'Declined', 'Expired', 'Closed'],
  Accepted: ['Closed'],
  Declined: ['Closed'],
  Expired: ['Closed'],
  Closed: [],
};

/** null when the move is allowed, else the message to return (409). */
export function transitionError(kind: 'offer' | 'appointment', from: string, to: string): string | null {
  const all: readonly string[] = kind === 'offer' ? OFFER_STATUSES : APPOINTMENT_STATUSES;
  const table = kind === 'offer' ? OFFER_TRANSITIONS : APPOINTMENT_TRANSITIONS;
  if (!all.includes(to)) return `"${to}" is not a valid ${kind} status.`;
  if (from === to) return `This ${kind} is already ${to}.`;
  if (!(table[from] ?? []).includes(to)) {
    const next = table[from] ?? [];
    return `A ${from} ${kind} cannot be marked ${to}.${next.length ? ` Allowed: ${next.join(', ')}.` : ' It has no further status changes.'}`;
  }
  return null;
}

/** Candidate stage codes an appointment order owns — a Decline only rolls back from these. */
export const APPOINTMENT_STAGES = ['APPOINTMENT_DRAFT', 'APPOINTMENT_ISSUED', 'APPOINTMENT_ACCEPTED'];

/** Stage codes only the workflow routes may set (not the free status picker on Candidate 360). */
export const SYSTEM_STAGES = [
  'FINAL_APPROVAL', 'OFFER_GENERATED', 'OFFER_SENT', 'OFFER_ACCEPTED', 'OFFER_REJECTED',
  'APPOINTMENT_DRAFT', 'APPOINTMENT_ISSUED', 'APPOINTMENT_ACCEPTED',
  'JOINING_PENDING', 'JOINING_APPROVAL', 'JOINING_APPROVED', 'JOINED', 'EMPLOYEE_CREATED',
];

/** What an Admin may set by hand on Candidate 360°. Reject and Hold have their own buttons. */
export const MANUAL_STAGES = ['SCREENING', 'INTERVIEW_SCHEDULED', 'DOCUMENT_VERIFICATION', 'WITHDRAWN', 'CANCELLED'];

/** Stages from which a candidate has progressed to / completed joining. */
export const POST_JOINING_STAGES = ['JOINING_PENDING', 'JOINING_APPROVAL', 'JOINING_APPROVED', 'JOINED', 'EMPLOYEE_CREATED'];
