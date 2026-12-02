/**
 * Pure helpers for the Admin Revoke of an approved permission
 * (src/app/api/workforce/permission/[id]/revoke/route.ts).
 *
 * The HR approve route flags a request over the monthly free allowance with
 *   excessHours = max(0, (hours of the month's requests approved before it) + its hours − free)
 * so a request approved AFTER the revoked one carried the revoked hours in its
 * excess. Without them its excess is simply its stored excess less the
 * revoked hours (never below 0) — the same arithmetic the approve route would
 * have done had the revoked request never been approved, with no need to know
 * the allowance that applied at the time.
 */

const round2 = (n: number) => Math.round(n * 100) / 100;

/** The excess flag of a later request once `revokedHours` no longer count before it. */
export function excessAfterRevoke(excessHours: number, revokedHours: number): { exceedsAllowance: boolean; excessHours: number } {
  const next = round2(Math.max(0, (Number(excessHours) || 0) - Math.max(0, Number(revokedHours) || 0)));
  return { exceedsAllowance: next > 0, excessHours: next };
}

/**
 * Whether `other` was approved after `revoked`, i.e. the approve route counted
 * the revoked hours when it worked out `other`'s excess. Same approval instant:
 * the higher id is taken as the later one. Unknown approval time: not counted.
 */
export function approvedAfter(
  revoked: { id: number; approvedAt: Date | null },
  other: { id: number; approvedAt: Date | null }
): boolean {
  if (!revoked.approvedAt || !other.approvedAt) return false;
  const a = revoked.approvedAt.getTime();
  const b = other.approvedAt.getTime();
  return b > a || (b === a && other.id > revoked.id);
}
