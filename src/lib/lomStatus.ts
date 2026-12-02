/**
 * DailyAttendance.lomApprovalStatus values, in one place.
 *
 *   null      — not queued (no LOM to deduct);
 *   pending   — waiting for an approver (payroll deducts nothing yet);
 *   approved  — lomApprovedMinutes are deducted by payroll;
 *   rejected  — waived, nothing deducted;
 *   revoked   — an Admin withdrew the approval (2026-12-02): nothing deducted,
 *               final — never re-queued, never re-approved.
 *
 * Pure (no imports) so client pages can use it too.
 */

/** Decided statuses: no deduction, and nothing left to approve. */
export const LOM_WAIVED_STATUSES: readonly string[] = ['rejected', 'revoked'];

/** A human decision that automatic writers (device sync, re-derive) must keep. */
export const LOM_DECIDED_STATUSES: readonly string[] = ['approved', 'rejected', 'revoked'];

/** True when the day's LOM costs nothing because it was rejected or revoked. */
export function isLomWaived(status: string | null | undefined): boolean {
  return LOM_WAIVED_STATUSES.includes(status ?? '');
}

/** True once a person has approved, rejected or revoked the day's LOM. */
export function isLomDecided(status: string | null | undefined): boolean {
  return LOM_DECIDED_STATUSES.includes(status ?? '');
}
