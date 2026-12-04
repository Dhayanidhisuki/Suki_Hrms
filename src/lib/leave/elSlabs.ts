/**
 * Earned Leave valued by salary slab (Suki, confirmed 4 Dec 2026).
 *
 *   - 1 EL is earned per N days worked (Leave Master "Earned per days worked");
 *     it is credited in the month the year's running total of worked days
 *     passes the next multiple of N.
 *   - Its value is the take-home (EmployeeSalaryRevision.netSalary) in force at
 *     the end of that month ÷ the Leave Encashment divisor (30 for Suki).
 *   - Consecutive credits at one value form a slab; a salary revision or a new
 *     year starts the next slab.
 *   - Days are used — leave taken, encashment, year-end pay-out — OLDEST slab
 *     first. At year end the newest days carry forward (up to the carry limit),
 *     the oldest of the rest are paid in the next payroll, anything over the pay
 *     limit lapses.
 *   - At exit (Full & Final) every remaining day is paid at its own slab value.
 *
 * Worked example (user): year 1 slab A 20 @ ₹660 + slab B 15 @ ₹1,026.67, carry
 * 30 → pay 5 × ₹660. Year 2 brings the total to 50 → pay A15 + B5.
 *
 * Nothing is stored: the ledger is worked out again from the finalised monthly
 * attendance, the leave balance rows (days used) and the salary revisions each
 * time, so it always agrees with them. Used only when the company's Leave
 * Encashment basis is TAKE_HOME (Masters › Leave Masters › Leave encashment).
 */

import { prisma } from '@/lib/prisma';

export const TAKE_HOME_BASIS = 'TAKE_HOME';

const r2 = (n: number) => Math.round(n * 100) / 100;

export interface CreditMonth {
  year: number;
  /** 1–12 */
  month: number;
  /** Days worked that month (finalised summary). */
  worked: number;
  /** Value of one day credited that month (take-home ÷ divisor). */
  rate: number;
}

export interface Slab {
  year: number;
  /** Month the slab's first day was credited (1–12). */
  fromMonth: number;
  rate: number;
  days: number;
}

export interface SlabRules {
  /** Days worked per 1 day earned. */
  unit: number;
  /** Most days earned in a year (null = no cap). */
  ceiling: number | null;
  carryAllowed: boolean;
  /** Carry-forward limit (null = all). */
  carryMax: number | null;
  /** Year-end pay switched on. */
  pay: boolean;
  /** Year-end pay limit (null = all that does not carry). */
  payMax: number | null;
}

export interface YearEnd {
  year: number;
  paid: Slab[];
  lapsed: Slab[];
  carried: Slab[];
}

export interface SlabLedger {
  /** What is left now, oldest first. */
  open: Slab[];
  yearEnds: YearEnd[];
}

export const sumDays = (slabs: Slab[]) => r2(slabs.reduce((s, x) => s + x.days, 0));

/** The slabs one year's credits make, in month order. */
export function creditsOfYear(months: CreditMonth[], unit: number, ceiling: number | null): Slab[] {
  if (unit <= 0) return [];
  const sorted = [...months].sort((a, b) => a.month - b.month);
  const out: Slab[] = [];
  let worked = 0;
  let earned = 0;
  for (const m of sorted) {
    const before = Math.floor(worked / unit);
    worked += m.worked;
    let units = Math.floor(worked / unit) - before;
    if (ceiling != null) units = Math.max(0, Math.min(units, ceiling - earned));
    if (units <= 0) continue;
    earned += units;
    const last = out[out.length - 1];
    if (last && last.rate === m.rate) last.days += units;
    else out.push({ year: m.year, fromMonth: m.month, rate: m.rate, days: units });
  }
  return out;
}

/** Splits off `days` from the oldest slabs. Asking for more than there is takes everything. */
export function takeOldest(slabs: Slab[], days: number): { taken: Slab[]; rest: Slab[] } {
  const taken: Slab[] = [];
  const rest: Slab[] = [];
  let need = r2(Math.max(0, days));
  for (const s of slabs) {
    if (need <= 0) {
      rest.push({ ...s });
      continue;
    }
    const t = Math.min(s.days, need);
    taken.push({ ...s, days: r2(t) });
    if (s.days - t > 0) rest.push({ ...s, days: r2(s.days - t) });
    need = r2(need - t);
  }
  return { taken, rest };
}

/**
 * Replays the years: credits, then the year's use (oldest first), then — for a
 * finished year — the year-end split (same rule as the balance run's
 * yearEndSplit: carry first, then pay, the rest lapses; carried = newest).
 */
export function buildSlabLedger(input: {
  months: CreditMonth[];
  /** Days taken + encashed per year. */
  usedByYear: Map<number, number>;
  rules: SlabRules;
  /** Year ends up to and including this year have happened. */
  closedThroughYear: number;
}): SlabLedger {
  const years = [...new Set([...input.months.map((m) => m.year), ...input.usedByYear.keys()])].sort((a, b) => a - b);
  const yearEnds: YearEnd[] = [];
  let open: Slab[] = [];
  if (years.length === 0) return { open, yearEnds };
  for (let year = years[0]; year <= years[years.length - 1]; year++) {
    open = [...open, ...creditsOfYear(input.months.filter((m) => m.year === year), input.rules.unit, input.rules.ceiling)];
    open = takeOldest(open, input.usedByYear.get(year) ?? 0).rest;
    if (year > input.closedThroughYear) continue;
    const total = sumDays(open);
    const carry = input.rules.carryAllowed ? Math.min(total, input.rules.carryMax ?? total) : 0;
    const left = r2(total - carry);
    const pay = input.rules.pay ? Math.min(left, input.rules.payMax ?? left) : 0;
    const paid = takeOldest(open, pay);
    const lapsed = takeOldest(paid.rest, r2(left - pay));
    open = lapsed.rest;
    yearEnds.push({ year, paid: paid.taken, lapsed: lapsed.taken, carried: open.map((s) => ({ ...s })) });
  }
  return { open, yearEnds };
}

/** Prices `days` from the oldest slabs; days beyond the slabs go at `fallbackRate`. */
export function priceDays(slabs: Slab[], days: number, fallbackRate: number): { amount: number; parts: { rate: number; days: number }[] } {
  const { taken } = takeOldest(slabs, days);
  const parts = taken.map((s) => ({ rate: s.rate, days: s.days }));
  const short = r2(days - sumDays(taken));
  if (short > 0) parts.push({ rate: fallbackRate, days: short });
  return { amount: r2(parts.reduce((s, p) => s + p.rate * p.days, 0)), parts };
}

/** "20 × ₹660.00 + 15 × ₹1,026.67" */
export function describeParts(parts: { rate: number; days: number }[]): string {
  return parts.map((p) => `${p.days} × ₹${p.rate.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`).join(' + ');
}

// ─── Database ────────────────────────────────────────────────────────────

type Revision = {
  effectiveFrom: Date;
  effectiveTo: Date | null;
  netSalary: unknown;
  components?: { amount: unknown; salaryComponent: { type: string } }[];
};

/** What the revision selects for takeHomeOn. */
const REVISION_SELECT = {
  effectiveFrom: true,
  effectiveTo: true,
  netSalary: true,
  components: { select: { amount: true, salaryComponent: { select: { type: true } } } },
} as const;

/**
 * Net salary (take-home) of the revision in force on `date` — the user's rule
 * (5 Dec 2026): one EL day = net salary ÷ 30. Never gross: the stored
 * grossSalary on Suki's revisions leaves some allowances out. A revision
 * without a net falls back to its own components (earnings − deductions);
 * no salary at all → 0.
 */
export function takeHomeOn(revisions: Revision[], date: Date): number {
  const t = date.getTime();
  const sorted = [...revisions].sort((a, b) => a.effectiveFrom.getTime() - b.effectiveFrom.getTime());
  let pick: Revision | undefined;
  for (const r of sorted) {
    if (r.effectiveFrom.getTime() <= t && (r.effectiveTo == null || r.effectiveTo.getTime() >= t)) pick = r;
  }
  pick ??= [...sorted].reverse().find((r) => r.effectiveFrom.getTime() <= t) ?? sorted[0];
  if (!pick) return 0;
  const net = pick.netSalary != null ? Number(pick.netSalary) : 0;
  if (net > 0) return net;
  const fromComponents = (pick.components ?? []).reduce(
    (s, c) => s + (c.salaryComponent.type === 'deduction' ? -Number(c.amount) : c.salaryComponent.type === 'earning' ? Number(c.amount) : 0),
    0
  );
  return Math.max(0, r2(fromComponents));
}

export async function takeHomeAt(employeeId: number, date: Date): Promise<number> {
  const revisions = await prisma.employeeSalaryRevision.findMany({ where: { employeeId }, select: REVISION_SELECT });
  return takeHomeOn(revisions, date);
}

/** The company's divisor for one leave day (Leave Encashment config; 30 when none). */
export async function encashDivisor(companyId: number): Promise<number> {
  const cfg = await prisma.leaveEncashmentConfig.findUnique({ where: { companyId }, select: { denominator: true } });
  return cfg?.denominator || 30;
}

const istYear = (now = new Date()) => new Date(now.getTime() + 330 * 60 * 1000).getUTCFullYear();

/**
 * One employee's slab ledger for one Earned leave type. `closedThroughYear`
 * defaults to last year (this year's year end has not happened yet).
 */
export async function loadSlabLedger(
  employeeId: number,
  leaveMasterId: number,
  opts: { divisor: number; closedThroughYear?: number; asOf?: Date }
): Promise<(SlabLedger & { currentRate: number }) | null> {
  const lm = await prisma.leaveMaster.findUnique({
    where: { id: leaveMasterId },
    select: {
      accrualType: true,
      daysWorkedPerAccrualUnit: true,
      annualCeilingDays: true,
      carryForwardAllowed: true,
      carryForwardMaxDays: true,
      yearEndPay: true,
      yearEndPayMaxDays: true,
      policyEffectiveFrom: true,
    },
  });
  if (!lm || lm.accrualType !== 'EARNED_PER_DAYS_WORKED' || !lm.daysWorkedPerAccrualUnit) return null;

  const balances = await prisma.leaveBalance.findMany({
    where: { employeeId, leaveMasterId },
    select: { year: true, availed: true, encashed: true },
  });
  const startYear = Math.min(...[...balances.map((b) => b.year), lm.policyEffectiveFrom?.getUTCFullYear() ?? Infinity]);
  const [summaries, revisions] = await Promise.all([
    Number.isFinite(startYear)
      ? prisma.monthlyAttendanceSummary.findMany({
          where: { employeeId, year: { gte: startYear }, status: { in: ['FINALIZED', 'FROZEN'] } },
          select: { year: true, month: true, presentDays: true },
        })
      : Promise.resolve([] as { year: number; month: number; presentDays: unknown }[]),
    prisma.employeeSalaryRevision.findMany({ where: { employeeId }, select: REVISION_SELECT }),
  ]);

  const rateFor = (year: number, month: number) => r2(takeHomeOn(revisions, new Date(Date.UTC(year, month, 0))) / opts.divisor);
  const months: CreditMonth[] = summaries.map((s) => ({ year: s.year, month: s.month, worked: Number(s.presentDays), rate: rateFor(s.year, s.month) }));
  const usedByYear = new Map<number, number>();
  for (const b of balances) usedByYear.set(b.year, Number(b.availed) + Number(b.encashed));

  const policyOn = lm.policyEffectiveFrom != null;
  const ledger = buildSlabLedger({
    months,
    usedByYear,
    rules: {
      unit: lm.daysWorkedPerAccrualUnit,
      ceiling: policyOn && lm.annualCeilingDays != null ? Number(lm.annualCeilingDays) : null,
      carryAllowed: lm.carryForwardAllowed,
      carryMax: lm.carryForwardMaxDays != null ? Number(lm.carryForwardMaxDays) : null,
      pay: policyOn && lm.yearEndPay,
      payMax: lm.yearEndPayMaxDays != null ? Number(lm.yearEndPayMaxDays) : null,
    },
    closedThroughYear: opts.closedThroughYear ?? istYear() - 1,
  });
  const asOf = opts.asOf ?? new Date();
  return { ...ledger, currentRate: r2(takeHomeOn(revisions, asOf) / opts.divisor) };
}
