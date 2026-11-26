/**
 * Pure mis-punch rules (no database): which requests use up the monthly
 * limit, and how many salary days the missing-punch days still open at
 * finalise cost. Masters > Mis-Punch Policy sets the numbers; DB access is in
 * mispunchPolicy.ts / mispunchUsage.ts.
 */

export type CorrectionType = 'MISSING_PUNCH' | 'WRONG_TIME';
export const CORRECTION_TYPES: CorrectionType[] = ['MISSING_PUNCH', 'WRONG_TIME'];
export const CORRECTION_TYPE_LABEL: Record<CorrectionType, string> = {
  MISSING_PUNCH: 'Missing punch',
  WRONG_TIME: 'Wrong punch time',
};

export interface LimitRule {
  maxRequestsPerMonth: number;
  countMissingPunch: boolean;
  countWrongTime: boolean;
  countRejected: boolean;
}

export interface DeductRule {
  /** DAY = `days` for each open MP day; GROUP = `days` for every `groupSize` open MP days. */
  mode: 'DAY' | 'GROUP';
  days: number;
  groupSize: number;
  freeDays: number;
  /** A missing punch on a week-off / holiday stays paid as that off day. */
  offDayPaid: boolean;
}

/** The rule before the policy had these settings: every open MP day is a full unpaid day. */
export const LEGACY_DEDUCT_RULE: DeductRule = { mode: 'DAY', days: 1, groupSize: 3, freeDays: 0, offDayPaid: false };

/** Type of a request; null on rows raised before the type existed. */
export function correctionTypeOf(row: { correctionType?: string | null }): CorrectionType | null {
  return row.correctionType === 'MISSING_PUNCH' || row.correctionType === 'WRONG_TIME' ? row.correctionType : null;
}

/** Type to suggest for a day: both punches there means the time is wrong, else a punch is missing. */
export function suggestedCorrectionType(day: { inTime?: unknown; outTime?: unknown } | null | undefined): CorrectionType {
  return day && day.inTime && day.outTime ? 'WRONG_TIME' : 'MISSING_PUNCH';
}

/** Does this request use up a slot of the monthly limit? Untyped (old) rows count whenever any type counts. */
export function countsTowardLimit(row: { correctionType?: string | null; status: string }, rule: LimitRule): boolean {
  if (row.status === 'rejected' && !rule.countRejected) return false;
  if (!['pending_manager', 'pending_hr', 'approved', 'rejected'].includes(row.status)) return false;
  const type = correctionTypeOf(row);
  return type ? typeIsLimited(type, rule) : rule.countMissingPunch || rule.countWrongTime;
}

/** Is this type limited at all? An unticked type can be raised without limit. */
export function typeIsLimited(type: CorrectionType, rule: LimitRule): boolean {
  return type === 'MISSING_PUNCH' ? rule.countMissingPunch : rule.countWrongTime;
}

export interface Usage {
  limit: number;
  /** Approved requests that count. */
  approved: number;
  /** Waiting at any stage. */
  pending: number;
  /** Rejected requests — part of `used` only when the policy counts them. */
  rejected: number;
  rejectedCounted: boolean;
  /** approved + pending (+ rejected when counted). */
  used: number;
  /** limit − used; negative when over the limit. */
  left: number;
}

export function usageOf(rows: { correctionType?: string | null; status: string }[], rule: LimitRule): Usage {
  let approved = 0, pending = 0, rejected = 0;
  for (const r of rows) {
    // Rejected rows are tallied even when they don't count, so the screens can show them.
    const type = correctionTypeOf(r);
    if (!(type ? typeIsLimited(type, rule) : rule.countMissingPunch || rule.countWrongTime)) continue;
    if (r.status === 'approved') approved++;
    else if (r.status === 'pending_manager' || r.status === 'pending_hr') pending++;
    else if (r.status === 'rejected') rejected++;
  }
  const used = approved + pending + (rule.countRejected ? rejected : 0);
  return { limit: rule.maxRequestsPerMonth, approved, pending, rejected, rejectedCounted: rule.countRejected, used, left: rule.maxRequestsPerMonth - used };
}

export interface MispunchDeduction {
  /** Open MP days in the month. */
  open: number;
  /** Of those, on a week-off / holiday and kept paid. */
  paidOffDays: number;
  /** Not deducted because of the free allowance. */
  free: number;
  /** Days the rule was applied to. */
  counted: number;
  /** Salary days deducted. */
  days: number;
}

/**
 * Salary days taken for missing-punch days still open at finalise.
 * `offDay` = how many of the open MP days fall on a week-off or holiday.
 */
export function mispunchDeduction(open: number, offDay: number, rule: DeductRule): MispunchDeduction {
  const paidOffDays = rule.offDayPaid ? Math.min(open, Math.max(0, offDay)) : 0;
  const eligible = Math.max(0, open - paidOffDays);
  const free = Math.min(eligible, Math.max(0, Math.floor(rule.freeDays)));
  const counted = eligible - free;
  const per = Math.max(0, rule.days);
  const raw = rule.mode === 'GROUP'
    ? Math.floor(counted / Math.max(1, Math.floor(rule.groupSize))) * per
    : counted * per;
  return { open, paidOffDays, free, counted, days: Math.round(raw * 100) / 100 };
}

/** One-line description of the rule, for hints and dialogs. */
export function describeDeductRule(rule: DeductRule): string {
  const d = rule.days === 1 ? '1 day' : `${rule.days} day`;
  if (rule.days <= 0) return 'No salary deduction for open missing punches';
  const base = rule.mode === 'GROUP'
    ? `Every ${rule.groupSize} open missing punch${rule.groupSize === 1 ? '' : 'es'} = ${d} deducted`
    : `Each open missing punch = ${d} deducted`;
  return rule.freeDays > 0 ? `${base} (first ${rule.freeDays} free)` : base;
}
