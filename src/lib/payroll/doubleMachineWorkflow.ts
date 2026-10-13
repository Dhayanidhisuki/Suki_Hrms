/**
 * Status transitions for Payroll > Processing > Double Machine & Other
 * Incentives.
 *
 * `complete` is what payrollCalculation pays, so it is a money control and
 * moves only through these rules, never through a raw write:
 *
 *   process ──submit──> submitted ──approve──> complete
 *      ^                   │  │                  │  │
 *      └──────return───────┘  └──hold──> hold    │  └──hold──> hold
 *      └──────────────────return───────────────────┘
 *
 *   process   entered by HR, not yet sent for approval
 *   submitted waiting in the approver's queue (Approvals → Payroll)
 *   complete  approved — the only status paid
 *   hold      deliberately not paid; return sends it back to `process`
 *
 * Maker–checker: whoever entered the amounts or submitted them cannot approve
 * them (see {@link approverConflict}); a company-admin is exempt so a small
 * team is never deadlocked.
 *
 * Same shape as the PMS module and the F&F convention in src/lib/fnf/workflow.ts:
 * a Set of legal source statuses per verb, checked before the update.
 */

export const DM_STATUSES = ['draft', 'process', 'submitted', 'hold', 'complete'] as const;
export type DmStatus = (typeof DM_STATUSES)[number];

/** submit → submitted. Sends entered amounts to the approver's queue. */
export const CAN_SUBMIT: ReadonlySet<DmStatus> = new Set(['process']);

/** approve → complete. A submitted row, or one the Admin put on hold and now wants to release. */
export const CAN_APPROVE: ReadonlySet<DmStatus> = new Set(['submitted', 'hold']);

/** hold → hold. The explicit "do not pay", honoured by payroll and the register. */
export const CAN_HOLD: ReadonlySet<DmStatus> = new Set(['draft', 'process', 'submitted', 'complete']);

/** return → process. Sends a submitted, approved or held row back for rework. */
export const CAN_RETURN: ReadonlySet<DmStatus> = new Set(['submitted', 'complete', 'hold']);

export type DmVerb = 'submit' | 'approve' | 'hold' | 'return';

const RULES: Record<DmVerb, { from: ReadonlySet<DmStatus>; to: DmStatus; activity: string }> = {
  submit: { from: CAN_SUBMIT, to: 'submitted', activity: 'double_machine_submitted' },
  approve: { from: CAN_APPROVE, to: 'complete', activity: 'double_machine_approved' },
  hold: { from: CAN_HOLD, to: 'hold', activity: 'double_machine_held' },
  return: { from: CAN_RETURN, to: 'process', activity: 'double_machine_returned' },
};

/** Who may perform each verb: the entering permission for submit, the approver permission for the rest. */
export const VERB_PERMISSION: Record<DmVerb, string> = {
  submit: 'payroll.processing.edit',
  approve: 'payroll.dm.approve',
  hold: 'payroll.dm.approve',
  return: 'payroll.dm.approve',
};

export interface TransitionPlan {
  to: DmStatus;
  activity: string;
}

/**
 * Validate a transition. Returns the plan, or an error message naming both the
 * current status and what would have been legal — a bare "invalid transition"
 * tells whoever hits it nothing.
 */
export function planTransition(verb: DmVerb, current: string): TransitionPlan | { error: string } {
  const rule = RULES[verb];
  if (!rule) return { error: `Unknown action "${verb}"` };
  if (current === rule.to) {
    return { error: `Already ${rule.to} — nothing to ${verb}` };
  }
  if (!rule.from.has(current as DmStatus)) {
    const legal = [...rule.from].join(', ');
    return {
      error: verb === 'approve' && current === 'process'
        ? 'This row has not been submitted for approval yet — submit it first'
        : `Cannot ${verb} a row that is "${current}" — only ${legal} can be ${verb === 'submit' ? 'submitted' : verb + 'd'}`,
    };
  }
  return { to: rule.to, activity: rule.activity };
}

/**
 * Maker–checker. Returns a message when `userId` took part in producing this
 * row (entered, edited or submitted it) and so may not approve it; null when
 * they may. `exempt` is true for a company-admin.
 */
export function approverConflict(
  row: { createdByUserId: number | null; updatedByUserId: number | null; submittedByUserId: number | null },
  userId: number | null,
  exempt: boolean
): string | null {
  if (exempt || !userId) return null;
  if (row.submittedByUserId === userId || row.createdByUserId === userId || row.updatedByUserId === userId) {
    return 'You entered or submitted this row, so someone else has to approve it';
  }
  return null;
}

/**
 * Columns to write for a transition. Approval fields exist only on `complete`;
 * submit fields are set by submit, kept through approve/hold, and cleared when a
 * row goes back to `process`; the reason is kept for hold/return.
 */
export function transitionColumns(to: DmStatus, userId: number | null, reason: string | null, now: Date = new Date()) {
  return {
    status: to,
    updatedByUserId: userId,
    approvedByUserId: to === 'complete' ? userId : null,
    approvedAt: to === 'complete' ? now : null,
    rejectionReason: to === 'complete' || to === 'submitted' ? null : reason,
    ...(to === 'submitted' ? { submittedByUserId: userId, submittedAt: now } : {}),
    ...(to === 'process' ? { submittedByUserId: null, submittedAt: null } : {}),
  };
}

export const DM_AMOUNT_KEYS = ['doubleMachine', 'attendanceBonus', 'shiftIncentive', 'otWeeklyInc', 'employeeR'] as const;

/** True when any of the five amounts differs (to the paisa) from what is stored. */
export function amountsChanged(
  stored: Record<(typeof DM_AMOUNT_KEYS)[number], { toString(): string } | number>,
  next: Partial<Record<(typeof DM_AMOUNT_KEYS)[number], number | null | undefined>>
): boolean {
  return DM_AMOUNT_KEYS.some((k) => Math.round(Number(stored[k]) * 100) !== Math.round(Number(next[k] ?? 0) * 100));
}

/** Columns that return an edited row to `process` with its sign-off cleared. */
export const RESET_TO_PROCESS = {
  status: 'process',
  approvedByUserId: null,
  approvedAt: null,
  submittedByUserId: null,
  submittedAt: null,
  rejectionReason: null,
} as const;
