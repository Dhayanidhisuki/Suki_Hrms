/**
 * Leave Policy rules (2026-11-27) — what the Leave Policy page saves and the
 * apply / approve / credit paths follow.
 *
 * The switch is LeaveMaster.policyEffectiveFrom. While it is NULL a leave type
 * behaves exactly as it did before this page existed: the stored-but-never-
 * checked fields (notice days, probation, min/max per request, document,
 * gender, employee type, back-dated limit ...) stay unchecked, so old values
 * sitting in a company's data cannot suddenly start refusing leave. Once HR
 * saves the type with a date, every rule here applies to leave dated on/after
 * it.
 *
 * Everything in this file is pure (no database), so it is unit-tested on its
 * own; submission.ts gathers the facts and calls checkApplyRules.
 */

export interface LeavePolicyFields {
  code: string;
  name: string;
  isPaid: boolean;
  policyEffectiveFrom: Date | null;
  minServiceDays: number | null;
  probationEligible: boolean;
  probationMaxDays: number | null;
  applicableGender: string | null;
  applicableEmployeeTypes: string | null;
  applicableCategoryIds: string | null;
  applicableUnitIds: string | null;
  minDaysPerApplication: number | null;
  maxDaysPerApplication: number | null;
  maxDaysPerMonth: number | null;
  noticeDays: number | null;
  noticeAction: string | null;
  backDatedAllowed: boolean;
  backDatedLimitDays: number | null;
  documentRequiredBeyondDays: number | null;
  negativeMode: string | null;
  negativeLimitDays: number | null;
}

export interface ApplyFacts {
  /** Leave start / end (UTC midnight). */
  from: Date;
  /** Days this request debits (after half-day / sandwich). */
  count: number;
  /** Today in India (UTC midnight of the IST date). */
  today: Date;
  /** Who is entering it — HR on behalf is never refused for notice / past dates, only flagged. */
  actor: 'EMPLOYEE' | 'HR';
  joinDate: Date | null;
  /** Probation end date; null = confirmed / no probation. */
  probationEndDate: Date | null;
  gender: string | null;
  employeeTypeCode: string | null;
  categoryId: number | null;
  unitId: number | null;
  /** Days of this type already applied (pending or approved) in the start date's month. */
  usedThisMonth: number;
  /** Days of this type already applied (pending or approved) while on probation. */
  usedOnProbation: number;
  /** Balance available before this request; null = this type has no balance (unpaid). */
  available: number | null;
  hasDocument: boolean;
}

export interface ApplyOutcome {
  /** Refusals — the request is not saved. */
  blocks: string[];
  /** Notes for the approver; the request is saved. */
  flags: string[];
  /** Days that will become LOP at approval because the balance is short (negativeMode LOP). */
  lopDays: number;
}

const DAY = 86_400_000;
const n = (v: unknown): number | null => (v === null || v === undefined || v === '' ? null : Number(v));
const list = (v: string | null): string[] =>
  (v ?? '')
    .split(',')
    .map((x) => x.trim().toUpperCase())
    .filter(Boolean);
const daysBetween = (a: Date, b: Date) => Math.round((b.getTime() - a.getTime()) / DAY);
const fmt = (x: number) => (Number.isInteger(x) ? String(x) : x.toFixed(1).replace(/\.0$/, ''));

/** Is the Leave Policy switched on for this type on this date? */
export function policyActive(lm: { policyEffectiveFrom: Date | null }, on: Date): boolean {
  return lm.policyEffectiveFrom != null && on.getTime() >= lm.policyEffectiveFrom.getTime();
}

/**
 * The India calendar date of a stored instant, as UTC midnight. Joining /
 * probation dates are saved either as UTC midnight or as India midnight
 * (18:30 UTC the day before); both mean the same India day.
 */
export function istDay(d: Date): Date {
  const ist = new Date(d.getTime() + 330 * 60 * 1000);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()));
}

/** Today's date in India as UTC midnight — "applied 2 days before" counts India days. */
export function istToday(now: Date = new Date()): Date {
  const ist = new Date(now.getTime() + 330 * 60 * 1000);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()));
}

/** Prisma Decimal / number / null → number | null, for building LeavePolicyFields from a row. */
export function toPolicyFields(row: Record<string, unknown>): LeavePolicyFields {
  return {
    code: String(row.code ?? ''),
    name: String(row.name ?? ''),
    isPaid: row.isPaid !== false,
    policyEffectiveFrom: (row.policyEffectiveFrom as Date | null) ?? null,
    minServiceDays: n(row.minServiceDays),
    probationEligible: row.probationEligible !== false,
    probationMaxDays: n(row.probationMaxDays),
    applicableGender: (row.applicableGender as string | null) ?? null,
    applicableEmployeeTypes: (row.applicableEmployeeTypes as string | null) ?? null,
    applicableCategoryIds: (row.applicableCategoryIds as string | null) ?? null,
    applicableUnitIds: (row.applicableUnitIds as string | null) ?? null,
    minDaysPerApplication: n(row.minDaysPerApplication),
    maxDaysPerApplication: n(row.maxDaysPerApplication),
    maxDaysPerMonth: n(row.maxDaysPerMonth),
    noticeDays: n(row.noticeDays),
    noticeAction: (row.noticeAction as string | null) ?? null,
    backDatedAllowed: row.backDatedAllowed !== false,
    backDatedLimitDays: n(row.backDatedLimitDays),
    documentRequiredBeyondDays: n(row.documentRequiredBeyondDays),
    negativeMode: (row.negativeMode as string | null) ?? null,
    negativeLimitDays: n(row.negativeLimitDays),
  };
}

/** The select every caller of checkApplyRules needs from LeaveMaster. */
export const LEAVE_POLICY_SELECT = {
  code: true,
  name: true,
  isPaid: true,
  policyEffectiveFrom: true,
  minServiceDays: true,
  probationEligible: true,
  probationMaxDays: true,
  applicableGender: true,
  applicableEmployeeTypes: true,
  applicableCategoryIds: true,
  applicableUnitIds: true,
  minDaysPerApplication: true,
  maxDaysPerApplication: true,
  maxDaysPerMonth: true,
  noticeDays: true,
  noticeAction: true,
  backDatedAllowed: true,
  backDatedLimitDays: true,
  documentRequiredBeyondDays: true,
  negativeMode: true,
  negativeLimitDays: true,
} as const;

/**
 * Every apply-time rule. Returns no blocks/flags when the policy is not on
 * for the start date — the caller then runs its old balance check unchanged.
 */
export function checkApplyRules(lm: LeavePolicyFields, f: ApplyFacts): ApplyOutcome {
  const out: ApplyOutcome = { blocks: [], flags: [], lopDays: 0 };
  if (!policyActive(lm, f.from)) return out;
  const hr = f.actor === 'HR';

  // ── Who can take it
  if (lm.minServiceDays && f.joinDate) {
    const join = istDay(f.joinDate);
    const served = daysBetween(join, f.from);
    if (served < lm.minServiceDays) {
      const can = new Date(join.getTime() + lm.minServiceDays * DAY);
      out.blocks.push(`${lm.name} can be taken after ${lm.minServiceDays} days of service (from ${can.toISOString().slice(0, 10)}).`);
    }
  }
  const gender = (lm.applicableGender ?? '').toUpperCase();
  if (gender && gender !== 'ALL') {
    const g = (f.gender ?? '').trim().toUpperCase();
    if (!g || !g.startsWith(gender[0])) out.blocks.push(`${lm.name} is only for ${gender.toLowerCase()} employees.`);
  }
  const types = list(lm.applicableEmployeeTypes);
  if (types.length && !types.includes((f.employeeTypeCode ?? '').toUpperCase())) {
    out.blocks.push(`${lm.name} is not available for this employee type.`);
  }
  const cats = list(lm.applicableCategoryIds);
  if (cats.length && !cats.includes(String(f.categoryId ?? ''))) out.blocks.push(`${lm.name} is not available for this category.`);
  const units = list(lm.applicableUnitIds);
  if (units.length && !units.includes(String(f.unitId ?? ''))) out.blocks.push(`${lm.name} is not available for this unit.`);

  const onProbation = f.probationEndDate != null && istDay(f.probationEndDate).getTime() > f.from.getTime();
  if (onProbation) {
    if (!lm.probationEligible) out.blocks.push(`${lm.name} cannot be taken during probation.`);
    else if (lm.probationMaxDays != null && f.usedOnProbation + f.count > lm.probationMaxDays) {
      out.blocks.push(`During probation at most ${fmt(lm.probationMaxDays)} day(s) of ${lm.name}; ${fmt(f.usedOnProbation)} already applied.`);
    }
  }

  // ── Applying
  if (lm.minDaysPerApplication != null && f.count < lm.minDaysPerApplication) {
    out.blocks.push(`${lm.name} must be at least ${fmt(lm.minDaysPerApplication)} day(s) in one request.`);
  }
  if (lm.maxDaysPerApplication != null && f.count > lm.maxDaysPerApplication) {
    out.blocks.push(`${lm.name} can be at most ${fmt(lm.maxDaysPerApplication)} day(s) in one request.`);
  }
  if (lm.maxDaysPerMonth != null && f.usedThisMonth + f.count > lm.maxDaysPerMonth) {
    out.blocks.push(`At most ${fmt(lm.maxDaysPerMonth)} day(s) of ${lm.name} a month; ${fmt(f.usedThisMonth)} already applied this month.`);
  }

  const ahead = daysBetween(f.today, f.from);
  if (lm.noticeDays && ahead >= 0 && ahead < lm.noticeDays) {
    const msg = `Late notice: applied ${ahead} day(s) before, ${lm.noticeDays} needed.`;
    if (lm.noticeAction === 'BLOCK' && !hr) out.blocks.push(`${lm.name} must be applied ${lm.noticeDays} day(s) in advance.`);
    else out.flags.push(msg);
  }
  if (ahead < 0) {
    const back = -ahead;
    if (!lm.backDatedAllowed) {
      if (hr) out.flags.push(`Past date entered by HR (${back} day(s) back).`);
      else out.blocks.push(`${lm.name} cannot be applied for a past date.`);
    } else if (lm.backDatedLimitDays != null && back > lm.backDatedLimitDays) {
      if (hr) out.flags.push(`Past date entered by HR (${back} day(s) back, limit ${lm.backDatedLimitDays}).`);
      else out.blocks.push(`${lm.name} can be applied at most ${lm.backDatedLimitDays} day(s) after the date.`);
    }
  }
  if (lm.documentRequiredBeyondDays != null && f.count > lm.documentRequiredBeyondDays && !f.hasDocument) {
    out.flags.push(`Document needed (more than ${fmt(lm.documentRequiredBeyondDays)} day(s)).`);
  }

  // ── Short balance
  if (lm.isPaid && f.available != null && f.available < f.count) {
    const short = Math.round((f.count - f.available) * 100) / 100;
    const mode = lm.negativeMode ?? 'BLOCK';
    if (mode === 'LIMIT') {
      const limit = lm.negativeLimitDays ?? 0;
      if (f.available - f.count < -limit) {
        out.blocks.push(`Insufficient ${lm.code} balance: ${fmt(f.available)} available, ${fmt(f.count)} requested (can go down to −${fmt(limit)}).`);
      } else out.flags.push(`Balance goes below zero by ${fmt(short)} day(s).`);
    } else if (mode === 'LOP') {
      // Whole days move to LOP at approval, so a half-day shortfall rounds up.
      out.lopDays = Math.ceil(short);
      out.flags.push(`${fmt(out.lopDays)} day(s) will be LOP (balance ${fmt(Math.max(0, f.available))}).`);
    } else {
      out.blocks.push(`Insufficient ${lm.code} balance: ${fmt(f.available)} available, ${fmt(f.count)} requested`);
    }
  }
  return out;
}

/** True when the short-balance rule lets the request through (LIMIT within limit, or LOP). */
export function balanceHandledByPolicy(lm: LeavePolicyFields, from: Date, available: number, count: number): boolean {
  if (!policyActive(lm, from) || available >= count) return false;
  const mode = lm.negativeMode ?? 'BLOCK';
  if (mode === 'LOP') return true;
  if (mode === 'LIMIT') return available - count >= -(lm.negativeLimitDays ?? 0);
  return false;
}

// ─── Credit ──────────────────────────────────────────────────────────────

export type RoundingRule = 'NEAREST_HALF' | 'UP_HALF' | 'DOWN_HALF' | 'NONE';

export function roundDays(x: number, rule: string | null | undefined): number {
  switch (rule ?? 'NEAREST_HALF') {
    case 'UP_HALF':
      return Math.ceil(x * 2 - 1e-9) / 2;
    case 'DOWN_HALF':
      return Math.floor(x * 2 + 1e-9) / 2;
    case 'NONE':
      return Math.round(x * 100) / 100;
    default:
      return Math.round(x * 2) / 2;
  }
}

/**
 * A yearly fixed credit for someone who joined during `year`:
 *   PRORATA_DAYS — annual × months left ÷ 12; the join month counts only if
 *                  they joined on or before cutOffDay; rounded by roundingRule.
 *   NO_CREDIT_FIRST_PERIOD — nothing in the join year.
 *   anything else (FULL_PERIOD / null) — the full amount.
 * Joined before the year → full; joined after → 0.
 */
export function joinYearCredit(
  annualDays: number,
  joinDate: Date | null | undefined,
  year: number,
  rule: string | null | undefined,
  cutOffDay: number | null | undefined,
  rounding: string | null | undefined
): number {
  if (!joinDate) return annualDays;
  const j = istDay(joinDate);
  const jy = j.getUTCFullYear();
  if (jy < year) return annualDays;
  if (jy > year) return 0;
  if (rule === 'NO_CREDIT_FIRST_PERIOD') return 0;
  if (rule !== 'PRORATA_DAYS') return annualDays;
  const cut = cutOffDay ?? 31;
  const monthsLeft = 12 - j.getUTCMonth() - (j.getUTCDate() > cut ? 1 : 0);
  return roundDays((annualDays * Math.max(0, monthsLeft)) / 12, rounding);
}

/**
 * Year end, for a type with the policy on: of last year's closing balance,
 * `carry` moves into the new year (up to the carry limit), then `pay` is paid
 * in salary (up to the pay limit), the rest lapses.
 */
export function yearEndSplit(
  closing: number,
  opts: { carryAllowed: boolean; carryMax: number | null; pay: boolean; payMax: number | null }
): { carry: number; pay: number; lapse: number } {
  const left0 = Math.max(0, closing);
  const carry = opts.carryAllowed ? Math.min(left0, opts.carryMax ?? left0) : 0;
  const left1 = left0 - carry;
  const pay = opts.pay ? Math.min(left1, opts.payMax ?? left1) : 0;
  const r = (x: number) => Math.round(x * 100) / 100;
  return { carry: r(carry), pay: r(pay), lapse: r(left1 - pay) };
}

// ─── Comp-off hour slabs ─────────────────────────────────────────────────

/** Parses CompOffPolicy.hourSlabs; bad or empty JSON → null (old rule: 1 day). */
export function parseHourSlabs(json: string | null | undefined): [number, number][] | null {
  if (!json) return null;
  try {
    const v = JSON.parse(json);
    if (!Array.isArray(v)) return null;
    const rows = v
      .map((r) => [Number(r?.[0]), Number(r?.[1])] as [number, number])
      .filter(([h, d]) => Number.isFinite(h) && Number.isFinite(d) && h > 0 && d > 0)
      .sort((a, b) => a[0] - b[0]);
    return rows.length ? rows : null;
  } catch {
    return null;
  }
}

/**
 * Comp-off days for `minutes` worked on an off day: the highest slab reached
 * (4 h = 0.5, 8 h = 1 ...); below the first slab 0. No slabs → 1 day, the
 * rule before slabs existed (the qualifying-hours check happens elsewhere).
 */
export function compOffDaysForMinutes(slabsJson: string | null | undefined, minutes: number | null | undefined): number {
  const slabs = parseHourSlabs(slabsJson);
  if (!slabs) return 1;
  const hours = Math.max(0, Number(minutes ?? 0)) / 60;
  let days = 0;
  for (const [h, d] of slabs) if (hours + 1e-9 >= h) days = d;
  return days;
}
