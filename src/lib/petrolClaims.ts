/**
 * Petrol expense claims — the pieces shared by the ESS submit route, the HR
 * decision route and the two pages that render them.
 *
 * A claim is several travel days submitted together; HR decides them
 * day-by-day (multi-select), so the claim's own status and payable amount
 * are DERIVED from its days rather than set directly. Payroll never reads
 * the claim: it keeps summing APPROVED PetrolAllowanceEntry rows.
 */

export type PetrolDayStatus = 'PENDING' | 'APPROVED' | 'REJECTED';
export type PetrolClaimStatus = 'PENDING' | 'APPROVED' | 'PARTIAL' | 'REJECTED';

export const PETROL_CLAIM_STATUSES: PetrolClaimStatus[] = ['PENDING', 'APPROVED', 'PARTIAL', 'REJECTED'];

/** Supporting-document rules (same shape as chat attachments). */
export const PETROL_ATTACHMENT_MAX_BYTES = 5 * 1024 * 1024;
export const PETROL_ATTACHMENT_TYPES: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'application/pdf': '.pdf',
};

/** Most days one claim may hold — a month of daily travel plus a little slack. */
export const PETROL_CLAIM_MAX_DAYS = 31;

/**
 * Claim status from its days: PENDING while any day is still undecided;
 * once every day is decided, APPROVED if all were approved, REJECTED if all
 * were rejected, PARTIAL for any mix. An empty claim can't exist, but a
 * defensive PENDING keeps the function total.
 */
export function deriveClaimStatus(dayStatuses: readonly string[]): PetrolClaimStatus {
  if (dayStatuses.length === 0) return 'PENDING';
  if (dayStatuses.some((s) => s === 'PENDING')) return 'PENDING';
  const approved = dayStatuses.filter((s) => s === 'APPROVED').length;
  if (approved === dayStatuses.length) return 'APPROVED';
  if (approved === 0) return 'REJECTED';
  return 'PARTIAL';
}

/** Payable total = the approved amounts of APPROVED days only. */
export function sumApproved(days: readonly { status: string; approvedAmount: number }[]): number {
  return round2(days.reduce((sum, d) => (d.status === 'APPROVED' ? sum + d.approvedAmount : sum), 0));
}

export function round2(n: number): number {
  return Number(n.toFixed(2));
}

/** "2026-10-05" → the UTC-midnight Date rows are stored with, or null if malformed. */
export function parseTravelDate(iso: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const d = new Date(`${iso}T00:00:00.000Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso ? null : d;
}
