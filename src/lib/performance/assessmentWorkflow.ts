/**
 * Performance assessment status machine (BRD §18-§27), same style as
 * src/lib/fnf/workflow.ts — plain string status, Sets for valid transitions,
 * next-status resolved from the goal set's own chainType snapshot.
 *
 * See docs/PERFORMANCE_ASSESSMENT_SCOPE_2026-09-22.md for the Q1-Q6
 * decisions this encodes (chain shape, send-back/resume, self-assessment
 * deadline, capping).
 *
 * EmployeeGoalSet.status continues the goal-setting machine
 * (DRAFT → PENDING_ACCEPTANCE → ACCEPTED → RETURNED) into assessment once
 * ACCEPTED:
 *
 *   ACCEPTED → SELF_ASSESSMENT → MANAGER_ASSESSMENT
 *     → [REVIEWER_ASSESSMENT] → [HR_FINALIZATION] → COMPLETED
 *
 *   ASSESSMENT_RETURNED is a detour from MANAGER_ASSESSMENT,
 *   REVIEWER_ASSESSMENT or HR_FINALIZATION back to an earlier stage —
 *   returnedToStage names exactly the status to resume into (Q2: resume at
 *   the stage that sent it back, not restart the whole chain).
 */

export const ASSESSMENT_CHAIN_TYPES = ['SELF_MANAGER', 'SELF_MANAGER_HR', 'SELF_MANAGER_REVIEWER_HR'] as const;
export type AssessmentChainType = (typeof ASSESSMENT_CHAIN_TYPES)[number];

export function isAssessmentChainType(value: string): value is AssessmentChainType {
  return (ASSESSMENT_CHAIN_TYPES as readonly string[]).includes(value);
}

export const ASSESSMENT_STAGE_SELF = 'SELF_ASSESSMENT';
export const ASSESSMENT_STAGE_MANAGER = 'MANAGER_ASSESSMENT';
export const ASSESSMENT_STAGE_REVIEWER = 'REVIEWER_ASSESSMENT';
export const ASSESSMENT_STAGE_HR = 'HR_FINALIZATION';
export const ASSESSMENT_RETURNED = 'ASSESSMENT_RETURNED';
export const ASSESSMENT_COMPLETED = 'COMPLETED';

/** What a manager's submit moves to, per the set's chain type. */
export function stageAfterManager(chainType: string): string {
  if (chainType === 'SELF_MANAGER_REVIEWER_HR') return ASSESSMENT_STAGE_REVIEWER;
  if (chainType === 'SELF_MANAGER_HR') return ASSESSMENT_STAGE_HR;
  return ASSESSMENT_COMPLETED;
}

/** What a reviewer's submit moves to — only reached when the chain has a reviewer, which always implies HR. */
export function stageAfterReviewer(): string {
  return ASSESSMENT_STAGE_HR;
}

export const ASSESSMENT_SELF_ACTIONABLE = new Set([ASSESSMENT_STAGE_SELF]);
export const ASSESSMENT_MANAGER_ACTIONABLE = new Set([ASSESSMENT_STAGE_MANAGER]);
export const ASSESSMENT_REVIEWER_ACTIONABLE = new Set([ASSESSMENT_STAGE_REVIEWER]);
export const ASSESSMENT_HR_ACTIONABLE = new Set([ASSESSMENT_STAGE_HR]);
// A manager may act without a self-assessment once the deadline has passed (Q3) —
// callers check selfAssessmentDueAt themselves, this just names the legal statuses.
export const ASSESSMENT_MANAGER_SKIPPABLE_FROM = new Set([ASSESSMENT_STAGE_SELF]);
export const ASSESSMENT_RETURNABLE_FROM = new Set([
  ASSESSMENT_STAGE_MANAGER,
  ASSESSMENT_STAGE_REVIEWER,
  ASSESSMENT_STAGE_HR,
]);
export const ASSESSMENT_STARTABLE_FROM = new Set(['ACCEPTED']);

/**
 * Where a "send back" from each stage resumes (Q2) — always the immediate
 * prior stage, never a pick-any-earlier-stage choice. HR returns to the
 * manager rather than the reviewer: the manager is the one accountable for
 * resubmitting, and can themselves return further to the employee if the
 * problem is there.
 */
export const PREV_STAGE: Record<string, string> = {
  [ASSESSMENT_STAGE_MANAGER]: ASSESSMENT_STAGE_SELF,
  [ASSESSMENT_STAGE_REVIEWER]: ASSESSMENT_STAGE_MANAGER,
  [ASSESSMENT_STAGE_HR]: ASSESSMENT_STAGE_MANAGER,
};

export const ASSESSMENT_STATUS_TONE: Record<string, 'neutral' | 'info' | 'warning' | 'success' | 'danger' | 'accent'> = {
  DRAFT: 'neutral',
  PENDING_ACCEPTANCE: 'warning',
  ACCEPTED: 'info',
  RETURNED: 'danger',
  SELF_ASSESSMENT: 'warning',
  MANAGER_ASSESSMENT: 'accent',
  REVIEWER_ASSESSMENT: 'accent',
  HR_FINALIZATION: 'accent',
  ASSESSMENT_RETURNED: 'danger',
  COMPLETED: 'success',
};

export const ASSESSMENT_STATUS_LABEL: Record<string, string> = {
  SELF_ASSESSMENT: 'Self-Assessment',
  MANAGER_ASSESSMENT: 'Manager Assessment',
  REVIEWER_ASSESSMENT: 'Reviewer Assessment',
  HR_FINALIZATION: 'HR Finalisation',
  ASSESSMENT_RETURNED: 'Returned',
  COMPLETED: 'Completed',
};

export function assertStatus(actual: string, allowed: Set<string>, action: string): string | null {
  if (allowed.has(actual)) return null;
  return `Cannot ${action} a goal set in status ${actual}`;
}

/** Self-assessment due date from the cycle's configured window (Q3). */
export function selfAssessmentDueDate(cycle: { selfAssessmentDeadlineDays: number }, from: Date = new Date()): Date {
  const due = new Date(from);
  due.setDate(due.getDate() + cycle.selfAssessmentDeadlineDays);
  return due;
}
