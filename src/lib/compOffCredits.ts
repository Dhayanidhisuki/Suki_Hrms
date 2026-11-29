/**
 * Comp-off days with use-by dates, cash requests, lapse and payroll pricing
 * (Masters > Comp-Off Policy > Unused comp-off). Pure rules in compOffRules.ts.
 *
 *  - Every earned day must be used within useWithinDays of the day worked.
 *  - Depending on the policy the employee takes it as leave, asks for cash
 *    (CompOffEncashRequest: manager, then HR), or either.
 *  - A day not used or asked for by its use-by date lapses (lapseCompOff,
 *    run daily and whenever the employee opens the page).
 *  - HR approval debits the day (ENCASH, linked to the request); the next
 *    payroll pays it as COMPOFF_ENCASH; locking that run marks it paid.
 *  - With no use-by days set nothing lapses — the old behaviour.
 */

import { prisma } from './prisma';
import { expireCompOff } from './compOffTransactions';
import { compOffDaysForMinutes, parseHourSlabs } from './leave/policy';
import { allocate, canEncash, requestDeadline, useByOf, type CompOffRule, type CreditDay, type RateBasis, type UnusedAction } from './compOffRules';

export const PENDING_CASH = ['pending_manager', 'pending_hr'];
const round = (n: number) => Math.round(n * 100) / 100;
const todayUtc = () => {
  const now = new Date(Date.now() + 330 * 60_000); // IST calendar day
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
};

export async function compOffRuleFor(companyId: number): Promise<CompOffRule & { active: boolean }> {
  const p = await prisma.compOffPolicy.findUnique({ where: { companyId } });
  return {
    active: !!p?.isActive,
    useWithinDays: p?.useWithinDays ?? null,
    requestCloseDays: p?.requestCloseDays ?? 0,
    unusedAction: (['LEAVE_ONLY', 'ENCASH_ONLY', 'EITHER'].includes(p?.unusedAction ?? '') ? p!.unusedAction : 'LEAVE_ONLY') as UnusedAction,
    rateBasis: (['GROSS', 'BASIC', 'FLAT'].includes(p?.encashRateBasis ?? '') ? p!.encashRateBasis : 'GROSS') as RateBasis,
    flatRate: p?.encashmentRatePerDay != null ? Number(p.encashmentRatePerDay) : null,
  };
}

export interface CompOffDayView extends CreditDay {
  useBy: Date | null;
  requestBy: Date | null;
  /** The latest cash request for this day, if any. */
  request: { id: number; status: string; amount: number | null } | null;
}

/** The employee's earned comp-off days with use-by dates and cash requests. */
export async function compOffDays(employeeId: number, rule: CompOffRule): Promise<CompOffDayView[]> {
  const [txns, requests] = await Promise.all([
    prisma.compOffTransaction.findMany({ where: { employeeId }, select: { id: true, date: true, type: true, days: true, sourceType: true, sourceId: true } }),
    prisma.compOffEncashRequest.findMany({ where: { employeeId }, orderBy: { createdAt: 'desc' }, select: { id: true, creditTxnId: true, status: true, amount: true } }),
  ]);
  const creditOfRequest = new Map(requests.map((r) => [r.id, r.creditTxnId]));
  const credits = allocate(
    txns.map((t) => ({
      id: t.id,
      date: t.date,
      type: t.type,
      days: Number(t.days),
      creditTxnId: t.type === 'ENCASH' && t.sourceType === 'CASH_REQUEST' && t.sourceId ? creditOfRequest.get(t.sourceId) ?? null : null,
    })),
  );
  return credits.map((c) => {
    const useBy = useByOf(c.earnedOn, rule);
    const req = requests.find((r) => r.creditTxnId === c.creditTxnId) ?? null;
    return {
      ...c,
      useBy,
      requestBy: requestDeadline(useBy, rule),
      request: req ? { id: req.id, status: req.status, amount: req.amount != null ? Number(req.amount) : null } : null,
    };
  });
}

/** Days reserved by cash requests still waiting for a decision. */
export async function pendingCompOffCashDays(employeeId: number): Promise<number> {
  const agg = await prisma.compOffEncashRequest.aggregate({ where: { employeeId, status: { in: PENDING_CASH } }, _sum: { days: true } });
  return Number(agg._sum.days ?? 0);
}

/**
 * Lapse what passed its use-by date: a request still waiting lapses with its
 * day, and the day's unused part is expired. Returns days lapsed.
 */
export async function lapseCompOff(employeeId: number, rule: CompOffRule): Promise<number> {
  if (!rule.useWithinDays) return 0;
  // One lapse per employee at a time: two page loads at once (or the daily
  // job meeting a page load) must not both expire the same day.
  const running = lapsesInFlight.get(employeeId);
  if (running) {
    await running.catch(() => 0);
    return 0;
  }
  const run = lapseNow(employeeId, rule).finally(() => lapsesInFlight.delete(employeeId));
  lapsesInFlight.set(employeeId, run);
  return run;
}

const lapsesInFlight: Map<number, Promise<number>> = ((globalThis as unknown as { __compOffLapses?: Map<number, Promise<number>> }).__compOffLapses ??= new Map());

async function lapseNow(employeeId: number, rule: CompOffRule): Promise<number> {
  const today = todayUtc();
  const days = await compOffDays(employeeId, rule);
  let lapsed = 0;
  for (const d of days) {
    if (d.remaining <= 0 || !d.useBy || d.useBy >= today) continue;
    if (d.request && PENDING_CASH.includes(d.request.status)) {
      await prisma.compOffEncashRequest.update({ where: { id: d.request.id }, data: { status: 'lapsed', rejectionReason: 'Use-by date passed before a decision' } });
    }
    const label = d.earnedOn.toISOString().slice(0, 10);
    await expireCompOff(employeeId, d.remaining, today, `Not used by ${d.useBy.toISOString().slice(0, 10)} (earned ${label})`);
    lapsed += d.remaining;
  }
  return round(lapsed);
}

/** Daily job: every employee of the company with comp-off left. */
export async function lapseCompOffForCompany(companyId: number): Promise<number> {
  const rule = await compOffRuleFor(companyId);
  if (!rule.active || !rule.useWithinDays) return 0;
  const balances = await prisma.compOffBalance.findMany({
    where: { balance: { gt: 0 }, employee: { companyId, deletedAt: null } },
    select: { employeeId: true },
  });
  let total = 0;
  for (const b of balances) total += await lapseCompOff(b.employeeId, rule);
  return round(total);
}

/** Why the employee may not ask for cash for this day now; null = they may. */
export function cashRequestBlock(day: CompOffDayView, rule: CompOffRule, today = todayUtc()): string | null {
  if (!canEncash(rule)) return 'Your company pays comp-off as leave only.';
  if (day.remaining <= 0) return 'This day is already used.';
  if (day.request && (PENDING_CASH.includes(day.request.status) || day.request.status === 'approved' || day.request.status === 'paid')) return 'A cash request for this day already exists.';
  if (day.requestBy && day.requestBy < today) return `Requests for this day closed on ${day.requestBy.toISOString().slice(0, 10)}.`;
  return null;
}

/** HR's final approval: the day comes off the balance, linked to the request. */
export async function debitForCashRequest(requestId: number): Promise<void> {
  const r = await prisma.compOffEncashRequest.findUniqueOrThrow({ where: { id: requestId } });
  const days = Number(r.days);
  await prisma.$transaction(async (tx) => {
    const balance = await tx.compOffBalance.update({
      where: { employeeId: r.employeeId },
      data: { balance: { decrement: days }, encashed: { increment: days } },
    });
    await tx.compOffTransaction.create({
      data: {
        employeeId: r.employeeId,
        date: todayUtc(),
        type: 'ENCASH',
        days: -days,
        balanceAfter: balance.balance,
        reason: `Cash for comp-off earned ${r.workedDate.toISOString().slice(0, 10)} (request #${r.id})`,
        sourceType: 'CASH_REQUEST',
        sourceId: r.id,
      },
    });
  });
}

/**
 * Approved cash requests owed in this payroll run, priced and attached to it.
 * Safe on recalculation — the same rows are re-priced.
 */
export async function priceCompOffEncash(opts: {
  companyId: number;
  employeeId: number;
  payrollRunId: number;
  daysInMonth: number;
  wageType: 'monthly' | 'daily' | 'hourly';
  bases: { gross: number; basic: number };
}): Promise<{ amount: number; days: number }> {
  const { companyId, employeeId, payrollRunId, daysInMonth, wageType, bases } = opts;
  const rows = await prisma.compOffEncashRequest.findMany({
    where: { companyId, employeeId, status: 'approved', OR: [{ payrollRunId: null }, { payrollRunId }] },
    select: { id: true, days: true },
  });
  if (rows.length === 0) return { amount: 0, days: 0 };
  const rule = await compOffRuleFor(companyId);
  const perDay = compOffDayRate(rule, wageType, bases, daysInMonth);
  let amount = 0;
  let days = 0;
  for (const r of rows) {
    const d = Number(r.days);
    const rowAmount = round(perDay * d);
    amount += rowAmount;
    days += d;
    await prisma.compOffEncashRequest.update({ where: { id: r.id }, data: { payrollRunId, amount: rowAmount } });
  }
  return { amount: round(amount), days: round(days) };
}

/** One comp-off day's pay: flat rate, or a day's gross / basic of the month. */
export function compOffDayRate(
  rule: Pick<CompOffRule, 'rateBasis' | 'flatRate'>,
  wageType: 'monthly' | 'daily' | 'hourly',
  bases: { gross: number; basic: number },
  daysInMonth: number,
): number {
  if (rule.rateBasis === 'FLAT') return rule.flatRate ?? 0;
  const base = rule.rateBasis === 'BASIC' ? bases.basic : bases.gross;
  if (wageType === 'daily') return base;
  if (wageType === 'hourly') return base * 8;
  return daysInMonth > 0 ? base / daysInMonth : 0;
}

/**
 * Comp-off days earned for working `date` (Leave Policy hour slabs, e.g.
 * 4 h = ½ day, 8 h = 1 day). Without slabs it is 1 day — the rule before the
 * slabs existed — and nothing else is read. Hours = the day's worked minutes;
 * below the first slab = 0 days.
 */
export async function compOffDaysEarned(companyId: number, employeeId: number, date: Date): Promise<number> {
  const policy = await prisma.compOffPolicy.findUnique({ where: { companyId }, select: { hourSlabs: true } });
  if (!parseHourSlabs(policy?.hourSlabs)) return 1;
  const day = await prisma.dailyAttendance.findUnique({
    where: { employeeId_date: { employeeId, date } },
    select: { workingMinutes: true },
  });
  // No worked time on record (e.g. an employee comp-off request for a day the
  // device missed): the old 1 day, rather than silently crediting nothing.
  if (!day?.workingMinutes) return 1;
  return compOffDaysForMinutes(policy?.hourSlabs, day.workingMinutes);
}
