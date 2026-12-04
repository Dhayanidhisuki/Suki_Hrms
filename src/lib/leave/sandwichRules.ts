/**
 * Sandwich rule — pure functions shared by the server and the approval page
 * (no database here). See LeaveSandwichConfig in prisma/schema.prisma.
 *
 * An off day (weekly off or declared holiday) "sandwiched" between two leave
 * days can count as leave. Whether it does:
 *   1. the leave type's own tick — "Count week-offs / holidays between leave
 *      days" (paid types: LeaveMaster.sandwichPaid while its Leave Policy is
 *      on; unpaid types: countSandwichedNonWorking);
 *   2. the company's rule, for what the tick alone cannot decide:
 *      - mixedTypes: different leave types on the two sides;
 *      - holidays: whether a declared holiday can count at all;
 *      - acrossRequests: whether two separate leave requests count, or only
 *        days inside one request.
 *
 * mixedTypes ALWAYS_LOP (Suki, 2026-12-04) overrides the ticks: an off day
 * with a full leave day on both sides — any types, CL / comp-off / LOP — is
 * always LOP. With a LOP side it joins that LOP leave; with paid leave on both
 * sides it is written as LOP (no paid balance used). A worked off day, or a
 * half day on either side, never counts.
 */

export type MixedTypesRule = 'LOP_WINS' | 'PAID_SIDE' | 'NONE' | 'ALWAYS_LOP';
export type HolidayRule = 'LIKE_WEEKLY_OFF' | 'NEVER';

export interface SandwichRule {
  acrossRequests: boolean;
  mixedTypes: MixedTypesRule;
  holidays: HolidayRule;
}

/** The behaviour before the rule existed — what every company gets until HR sets one. */
export const DEFAULT_SANDWICH_RULE: SandwichRule = { acrossRequests: false, mixedTypes: 'LOP_WINS', holidays: 'LIKE_WEEKLY_OFF' };

export const MIXED_TYPES_RULES: MixedTypesRule[] = ['LOP_WINS', 'PAID_SIDE', 'NONE', 'ALWAYS_LOP'];
export const HOLIDAY_RULES: HolidayRule[] = ['LIKE_WEEKLY_OFF', 'NEVER'];

export function toSandwichRule(row: { acrossRequests?: boolean | null; mixedTypes?: string | null; holidays?: string | null } | null | undefined): SandwichRule {
  if (!row) return DEFAULT_SANDWICH_RULE;
  return {
    acrossRequests: row.acrossRequests === true,
    mixedTypes: (MIXED_TYPES_RULES as string[]).includes(row.mixedTypes ?? '') ? (row.mixedTypes as MixedTypesRule) : DEFAULT_SANDWICH_RULE.mixedTypes,
    holidays: (HOLIDAY_RULES as string[]).includes(row.holidays ?? '') ? (row.holidays as HolidayRule) : DEFAULT_SANDWICH_RULE.holidays,
  };
}

/** A leave type as the rule sees it, on the side of an off day. */
export interface SideType {
  leaveMasterId: number;
  isPaid: boolean;
  /** The type's own tick, as it stands on that date. */
  countsSandwich: boolean;
  /**
   * Only on a result of sandwichTypeFor (ALWAYS_LOP, paid leave on both sides):
   * the off days are LOP although this side's type is paid.
   */
  asLop?: boolean;
}

/**
 * Which leave type the off days between `before` and `after` take, or null when
 * they stay paid off days.
 *   - same type on both sides: counted when that type's tick is on;
 *   - different types: never when the rule is NONE; otherwise counted when either
 *     side's tick is on — as LOP when either side is unpaid (LOP_WINS), or as the
 *     paid side (PAID_SIDE); the type before the off days breaks a tie;
 *   - ALWAYS_LOP: always counted, as LOP — the LOP side when there is one,
 *     otherwise the type before with `asLop` (paid leave on both sides).
 */
export function sandwichTypeFor(before: SideType, after: SideType, rule: SandwichRule): SideType | null {
  if (rule.mixedTypes === 'ALWAYS_LOP') {
    if (!before.isPaid) return before;
    if (!after.isPaid) return after;
    return { ...before, asLop: true };
  }
  if (before.leaveMasterId === after.leaveMasterId) return before.countsSandwich ? before : null;
  if (rule.mixedTypes === 'NONE') return null;
  if (!before.countsSandwich && !after.countsSandwich) return null;
  if (rule.mixedTypes === 'LOP_WINS') {
    if (!before.isPaid) return before;
    if (!after.isPaid) return after;
    return before;
  }
  if (before.isPaid) return before;
  if (after.isPaid) return after;
  return before;
}

/** Whether an off day of this kind may be counted at all under the company's rule. */
export function offDayMayCount(kind: 'WEEKLY_OFF' | 'HOLIDAY', rule: SandwichRule): boolean {
  return kind === 'WEEKLY_OFF' || rule.holidays === 'LIKE_WEEKLY_OFF';
}

export interface PlannedDay {
  /** YYYY-MM-DD */
  date: string;
  kind: 'WORK' | 'WEEKLY_OFF' | 'HOLIDAY';
  /** The type chosen for a working day; for an off day, the type it counts as (null = stays an off day). */
  leaveMasterId: number | null;
  /** Working day only: the approver made it a half day — which half is leave (null/absent = full day). */
  half?: 'FIRST' | 'SECOND' | null;
}

/**
 * Fills in the off days of a leave's day line from the working days around them:
 * every run of off days with a leave day on both sides takes `sandwichTypeFor`
 * those two days; other off days stay off days. Working days are left as given.
 * `typeOf` describes a leave type id (unknown ids leave the off days alone).
 * `lopLeaveMasterId`: the company's unpaid type, for off days ALWAYS_LOP puts
 * between two paid days (without it those stay off days).
 */
export function fillOffDays(
  days: PlannedDay[],
  typeOf: (leaveMasterId: number) => SideType | undefined,
  rule: SandwichRule,
  lopLeaveMasterId?: number | null
): PlannedDay[] {
  const out = days.map((d) => ({ ...d }));
  let i = 0;
  while (i < out.length) {
    if (out[i].kind === 'WORK') {
      i++;
      continue;
    }
    const start = i;
    while (i < out.length && out[i].kind !== 'WORK') i++;
    const beforeDay = out[start - 1];
    const afterDay = out[i];
    // A half day on either side is no sandwich (Suki rule, 2026-12-04).
    const before = beforeDay?.leaveMasterId != null && !beforeDay.half ? typeOf(beforeDay.leaveMasterId) : undefined;
    const after = afterDay?.leaveMasterId != null && !afterDay.half ? typeOf(afterDay.leaveMasterId) : undefined;
    const counted = before && after ? sandwichTypeFor(before, after, rule) : null;
    const countedId = counted ? (counted.asLop ? lopLeaveMasterId ?? null : counted.leaveMasterId) : null;
    for (let k = start; k < i; k++) {
      out[k].leaveMasterId = countedId != null && offDayMayCount(out[k].kind as 'WEEKLY_OFF' | 'HOLIDAY', rule) ? countedId : null;
    }
  }
  return out;
}

/** The unpaid (LOP) type among a leave's day-line types — where ALWAYS_LOP puts a paid-both-sides off day. */
export function lopTypeId(types: { id: number; isPaid: boolean }[]): number | null {
  return types.find((t) => !t.isPaid)?.id ?? null;
}

/** Short words for the rule, for Masters and messages. */
export const MIXED_TYPES_LABEL: Record<MixedTypesRule, string> = {
  LOP_WINS: 'Counted when either type counts them — as LOP if either side is LOP',
  PAID_SIDE: 'Counted when either type counts them — as the paid leave',
  NONE: 'Not counted — they stay paid off days',
  ALWAYS_LOP: 'Always LOP — whatever the leave on each side (CL, comp-off or LOP)',
};
export const HOLIDAY_RULE_LABEL: Record<HolidayRule, string> = {
  LIKE_WEEKLY_OFF: 'Same as a weekly off',
  NEVER: 'Never counted — a holiday stays paid',
};
