/**
 * Pure rules for the Admin Revoke of approved Overtime / Comp-Off (2026-12-02).
 * No database access — the DB side is src/lib/otRevoke.ts, the routes are
 * /api/workforce/{attendance/ot,ot-request,ot-conversion-request,comp-off-request}/[id]/revoke.
 */

const round2 = (n: number) => Math.round(n * 100) / 100;

/** "1 day", "0.5 day", "2 days". */
export function daysLabel(n: number): string {
  const v = round2(n);
  return `${v} day${v === 1 || v === 0.5 ? '' : 's'}`;
}

/** Cash requests for a comp-off day that still hold (or already paid) it. */
export const LIVE_CASH_STATUSES = ['pending_manager', 'pending_hr', 'approved', 'paid'];

export interface CompOffReversalFacts {
  /** Days the approval credited — what the revoke takes back. */
  days: number;
  /** CompOffBalance.balance now. */
  balance: number;
  /** Days reserved by cash requests waiting for a decision (any credit). */
  pendingCashDays: number;
  /** Cash requests raised against this very credit. */
  linkedCash: { id: number; status: string }[];
  /** Comp-off leave applications waiting for a decision — they draw on the balance when approved. */
  pendingLeave: { id: number; days: number }[];
  /** The latest approved comp-off leave applications, named when the balance is already spent. */
  approvedLeaveIds: number[];
}

/**
 * Why a comp-off credit cannot be taken back, or null when it can. The
 * balance may never go negative: a credit already used (leave taken, cash
 * paid) has to be undone there first, and the message names what to cancel.
 */
export function compOffReversalBlock(f: CompOffReversalFacts): string | null {
  const days = round2(f.days);
  if (days <= 0) return null;

  const paid = f.linkedCash.find((c) => c.status === 'paid');
  if (paid) {
    return `This comp-off day was already paid out as cash (cash request #${paid.id}) — the approval can no longer be revoked.`;
  }
  const live = f.linkedCash.find((c) => LIVE_CASH_STATUSES.includes(c.status));
  if (live) {
    const what = live.status === 'approved' ? 'approved' : 'waiting for a decision';
    return `Comp-off cash request #${live.id} for this day is ${what} — ${live.status === 'approved' ? 'cancel' : 'reject'} it first, then revoke.`;
  }

  const available = round2(f.balance - f.pendingCashDays);
  if (available < days) {
    const held = f.pendingCashDays > 0 ? ` (after ${daysLabel(f.pendingCashDays)} held by pending cash requests)` : '';
    const cancel = f.approvedLeaveIds.length
      ? `Cancel comp-off leave ${f.approvedLeaveIds.map((id) => `#${id}`).join(', ')} first`
      : 'Cancel the comp-off leave or cash payout that used it first';
    return `The ${daysLabel(days)} of comp-off this approval credited ${days === 1 || days === 0.5 ? 'has' : 'have'} already been used — only ${daysLabel(Math.max(0, available))} left on the balance${held}. ${cancel}, then revoke.`;
  }

  const pendingDays = round2(f.pendingLeave.reduce((s, l) => s + l.days, 0));
  if (f.pendingLeave.length && round2(available - pendingDays) < days) {
    const ids = f.pendingLeave.map((l) => `#${l.id}`).join(', ');
    return `Pending comp-off leave ${ids} (${daysLabel(pendingDays)}) would be left without balance — reject ${f.pendingLeave.length === 1 ? 'it' : 'them'} first, then revoke.`;
  }
  return null;
}

/** The minutes an approved OT request added to the day: the last approver's change, else the minutes requested. */
export function otClaimMinutes(requestedMinutes: number, proposal: string | number | null | undefined): number {
  if (proposal == null || proposal === '') return requestedMinutes;
  const n = Number(proposal);
  return Number.isFinite(n) ? Math.max(0, Math.min(n, requestedMinutes)) : requestedMinutes;
}

/** One DailyAttendanceHistory snapshot (the superseded values of the day). */
export interface DaySnapshot {
  id: number;
  remarks: string | null;
  changedByUserId: number | null;
  otMinutesCalculated: number;
  otMinutesApproved: number | null;
  otApprovalStatus: string | null;
}

/** The remark stamp the OT request approve route writes on the day. */
export const otClaimStamp = (requestId: number) => `OT Request #${requestId} approved`;

/** The minutes the approve route wrote in its stamp ("OT Request #12 approved: +90m"), or null. */
export function claimMinutesFromRemarks(remarks: (string | null | undefined)[], requestId: number): number | null {
  const re = new RegExp(`OT Request #${requestId} approved: \\+(\\d+)m`);
  for (const r of remarks) {
    const m = r ? re.exec(r) : null;
    if (m) return Number(m[1]);
  }
  return null;
}

export type ClaimApprovalTrace =
  /** The approval updated an existing day: `before` is the day just before it. */
  | { kind: 'snapshot'; before: DaySnapshot }
  /** The approval created the day (there was no attendance row). */
  | { kind: 'created' }
  /** The day no longer carries the approval's stamp — fall back to arithmetic. */
  | { kind: 'unknown' };

/**
 * Finds what the day looked like before an OT request's approval, from the
 * day's history (ordered oldest first) and its current remarks. The approve
 * route stamps the remark with "OT Request #id approved", so the first history
 * row carrying the stamp is the approved day being superseded; the row right
 * before it — written by the approver — is the day before the approval.
 */
export function traceClaimApproval(
  history: DaySnapshot[],
  currentRemarks: string | null,
  requestId: number,
  approverUserId: number | null
): ClaimApprovalTrace {
  const stamp = otClaimStamp(requestId);
  const sorted = [...history].sort((a, b) => a.id - b.id);
  const firstStamped = sorted.findIndex((h) => h.remarks?.includes(stamp));
  const stampedNow = currentRemarks?.includes(stamp) ?? false;
  if (firstStamped === -1 && !stampedNow) return { kind: 'unknown' };
  const before = firstStamped === -1 ? sorted : sorted.slice(0, firstStamped);
  const last = before[before.length - 1];
  if (!last) return { kind: 'created' };
  if (approverUserId != null && last.changedByUserId !== approverUserId) return { kind: 'unknown' };
  return { kind: 'snapshot', before: last };
}

export interface DayOt {
  otMinutesCalculated: number;
  otMinutesApproved: number | null;
}

/**
 * The day's OT fields with an OT request's approval taken out. The approve
 * route added `requestedMinutes` to the calculated OT and `minutes` to the
 * approved OT and set the day 'approved'. The approved minutes are only ever
 * changed by approvals, so they are subtracted; the calculated minutes are put
 * back only when they still hold the claim (a later device sync may have
 * rewritten them from the punches). The status goes back to what it was before
 * (from the history snapshot), else 'approved' while other approved minutes
 * remain, else none.
 */
export function withoutOtClaim(
  day: DayOt,
  claim: { requestedMinutes: number; minutes: number },
  before: DaySnapshot | null
): { otMinutesCalculated: number; otMinutesApproved: number | null; otApprovalStatus: string | null } {
  const stillHolds = !before || day.otMinutesCalculated === before.otMinutesCalculated + claim.requestedMinutes;
  const otMinutesCalculated = stillHolds ? Math.max(0, day.otMinutesCalculated - claim.requestedMinutes) : day.otMinutesCalculated;
  const remaining = (day.otMinutesApproved ?? 0) - claim.minutes;
  const otMinutesApproved = remaining > 0 ? remaining : before && before.otMinutesApproved === 0 ? 0 : null;
  const otApprovalStatus = before ? before.otApprovalStatus : remaining > 0 ? 'approved' : null;
  return { otMinutesCalculated, otMinutesApproved, otApprovalStatus };
}

/**
 * The OT minutes an "OT to comp-off" conversion cleared, from the day's
 * history: the snapshot the approver wrote at the conversion (closest to the
 * decision time, still settled as approved OT). Null when none is found.
 */
export function minutesBeforeConversion(
  history: (DaySnapshot & { changedAt: Date })[],
  decidedAt: Date | null,
  decidedByUserId: number | null,
  windowMs = 10 * 60_000
): number | null {
  if (!decidedAt) return null;
  const t = decidedAt.getTime();
  const near = history
    .filter((h) => h.otApprovalStatus === 'approved' && h.otMinutesApproved != null)
    .filter((h) => decidedByUserId == null || h.changedByUserId === decidedByUserId)
    .filter((h) => Math.abs(h.changedAt.getTime() - t) <= windowMs)
    .sort((a, b) => Math.abs(a.changedAt.getTime() - t) - Math.abs(b.changedAt.getTime() - t));
  return near[0]?.otMinutesApproved ?? null;
}
