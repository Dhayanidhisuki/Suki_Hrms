/**
 * Shift change revoke (2026-12-02) — what to do with the date's
 * ShiftAssignmentOverride and attendance day. Pure, no database.
 *
 * The approve route UPSERTS the override (employeeId + date is unique), so an
 * override that Shift Plan / Bulk Shift Upload had already put on that date is
 * overwritten and its earlier shift is not recorded anywhere. A revoke can
 * therefore only remove an override this request created; one it overwrote,
 * or one changed after the approval, is left as it is for HR to set in Shift
 * Plan.
 */

/** The reason the approve route writes on the override it upserts. */
export const SHIFT_CHANGE_OVERRIDE_REASON = 'Shift change request approved';

/** How far the override's createdAt may sit before the approval and still be this approval's insert (clock skew). */
export const OVERRIDE_CREATED_WINDOW_MS = 5 * 60 * 1000;

export type OverrideKeepReason =
  /** Shift Plan / Bulk Upload / another approval changed it after this approval. */
  | 'changed-since'
  /** Another approved request for the same employee and date relies on it. */
  | 'other-request'
  /** It existed before the approval, which overwrote it — the earlier shift is unknown. */
  | 'pre-existing';

export type OverrideRevokeDecision = { action: 'none' } | { action: 'delete' } | { action: 'keep'; why: OverrideKeepReason };

export function decideOverrideOnRevoke(
  override: { shiftMasterId: number; reason: string | null; createdAt: Date } | null,
  req: { requestedShiftMasterId: number; approvedAt: Date | null },
  otherApprovedSameDay: boolean,
  windowMs: number = OVERRIDE_CREATED_WINDOW_MS
): OverrideRevokeDecision {
  if (!override) return { action: 'none' };
  if (override.shiftMasterId !== req.requestedShiftMasterId || override.reason !== SHIFT_CHANGE_OVERRIDE_REASON) {
    return { action: 'keep', why: 'changed-since' };
  }
  if (otherApprovedSameDay) return { action: 'keep', why: 'other-request' };
  if (!req.approvedAt || override.createdAt.getTime() < req.approvedAt.getTime() - windowMs) {
    return { action: 'keep', why: 'pre-existing' };
  }
  return { action: 'delete' };
}

/** Statuses a person decided (leave, on-duty, WFH, permission) — never re-derived from punches. */
const DECIDED_DAY_STATUSES = new Set(['Leave', 'OnDuty', 'WFH', 'Permission']);

export type DayRevokeDecision =
  | { action: 'skip'; why: 'no-row' | 'other-shift' | 'same-shift' }
  /** Re-derive from captured punches (restoreDayFromEvidence). */
  | { action: 'rederive' }
  /** Measured against the revoked shift, but a person set it — left for HR to check. */
  | { action: 'review'; why: 'leave' | 'decided-status' | 'manual' };

/**
 * Should the attendance day be re-derived now that the override is gone?
 * Only a day that was measured against the requested shift, when the roster
 * now gives a different one. Days a person wrote (leave, decided statuses,
 * manual entries / mis-punch corrections, hand-keyed minutes) are not
 * re-derived from device punches, which would discard that work.
 */
export function decideDayOnRevoke(
  row: { shiftMasterId: number | null; leaveApplicationId: number | null; status: string; source: string; metricsManual: boolean } | null,
  requestedShiftMasterId: number,
  rosterShiftMasterId: number | null
): DayRevokeDecision {
  if (!row) return { action: 'skip', why: 'no-row' };
  if (row.shiftMasterId !== requestedShiftMasterId) return { action: 'skip', why: 'other-shift' };
  if (rosterShiftMasterId === requestedShiftMasterId) return { action: 'skip', why: 'same-shift' };
  if (row.leaveApplicationId != null) return { action: 'review', why: 'leave' };
  if (DECIDED_DAY_STATUSES.has(row.status)) return { action: 'review', why: 'decided-status' };
  if (row.source === 'manual' || row.metricsManual) return { action: 'review', why: 'manual' };
  return { action: 'rederive' };
}
