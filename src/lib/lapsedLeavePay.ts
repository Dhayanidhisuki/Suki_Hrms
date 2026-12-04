/**
 * Salary payout for leave days that lapsed unused (a monthly / quarterly leave
 * type with no carry forward and "pay unused days" switched on in Leave Master).
 *
 * The credit run (src/lib/leaveAccrual.ts) queues a LeaveEncashmentRequest per
 * employee for the days that lapsed. The payroll calculation then calls
 * priceLapsedLeavePay for each employee: it adds up the queued days that fall
 * due in the run's month, prices them at the company's Leave Encashment rate
 * (Gross / Basic / Basic+DA ÷ 26 or 30) and the caller pays the total as an
 * earning. Locking the run marks them PAID (markLapsedLeavePayPaid).
 */

import { prisma } from './prisma';
import { LAPSE_PAY_PREFIX } from './leaveAccrual';
import { loadSlabLedger, priceDays, takeHomeAt, takeOldest, TAKE_HOME_BASIS } from './leave/elSlabs';

const round = (n: number) => Math.round(n * 100) / 100;

export interface PayBases {
  /** Full monthly (not LOP-prorated) amounts, or the per-day / per-hour rates for daily / hourly wage types. */
  gross: number;
  basic: number;
  basicDa: number;
}

/** Month a lapse payout falls due, from its remark ("LAPSE:2026-11") — null when it isn't one. */
function dueMonthOf(remark: string | null): { year: number; month: number } | null {
  const m = remark?.match(new RegExp(`^${LAPSE_PAY_PREFIX}:(\\d{4})-(\\d{2})$`));
  return m ? { year: Number(m[1]), month: Number(m[2]) } : null;
}

/**
 * The amount owed to one employee for lapsed leave in the payroll of
 * `year`-`month`, attaching those requests to the run (finalAmount recorded on
 * each). Safe to call again on recalculation — the same requests are
 * re-priced, never counted twice.
 */
export async function priceLapsedLeavePay(opts: {
  companyId: number;
  employeeId: number;
  year: number;
  month: number;
  payrollRunId: number;
  wageType: 'monthly' | 'daily' | 'hourly';
  bases: PayBases;
}): Promise<{ amount: number; days: number }> {
  const { companyId, employeeId, year, month, payrollRunId, wageType, bases } = opts;

  const queued = await prisma.leaveEncashmentRequest.findMany({
    where: {
      companyId,
      employeeId,
      status: 'QUEUED_FOR_PAYROLL',
      leaveYear: { startsWith: LAPSE_PAY_PREFIX },
      OR: [{ payrollRunId: null }, { payrollRunId }],
    },
    select: { id: true, daysApproved: true, remark: true, leaveMasterId: true, leaveYear: true },
    orderBy: { id: 'asc' },
  });
  const due = queued.filter((r) => {
    const d = dueMonthOf(r.remark);
    return d && d.year * 12 + d.month <= year * 12 + month;
  });
  if (due.length === 0) return { amount: 0, days: 0 };

  const config = await prisma.leaveEncashmentConfig.findUnique({ where: { companyId } });
  const denominator = config?.denominator ?? 26;
  const base = config?.calculationBasis === 'BASIC' ? bases.basic : config?.calculationBasis === 'BASIC_DA' ? bases.basicDa : bases.gross;
  // Monthly pay is spread over the divisor; a daily-wage rate is already per day, an hourly one is per 8 hours.
  const perDay = wageType === 'daily' ? base : wageType === 'hourly' ? base * 8 : base / denominator;
  // Take-home basis (Suki, 2026-12-04): an Earned type's year-end days are
  // priced from its salary slabs, oldest first (elSlabs.ts); any other type at
  // the take-home in force at the end of the month the pay-out is for.
  const takeHome = config?.calculationBasis === TAKE_HOME_BASIS;
  const slabPrice = takeHome ? await slabPricer(companyId, employeeId, config?.denominator || 30) : null;

  let amount = 0;
  let days = 0;
  for (const r of due) {
    const d = Number(r.daysApproved ?? 0);
    const dueAt = dueMonthOf(r.remark)!;
    const rowAmount = slabPrice ? await slabPrice(r, d, dueAt) : round(perDay * d);
    amount += rowAmount;
    days += d;
    await prisma.leaveEncashmentRequest.update({ where: { id: r.id }, data: { payrollRunId, finalAmount: rowAmount } });
  }
  return { amount: round(amount), days: round(days) };
}

/**
 * Prices lapse-pay rows on the take-home basis. Several rows for one year
 * (a re-run queues only the extra days) are priced in id order, each carrying
 * on from where the one before stopped in the year's paid slabs.
 */
async function slabPricer(companyId: number, employeeId: number, divisor: number) {
  const ledgers = new Map<number, Awaited<ReturnType<typeof loadSlabLedger>>>();
  const usedSoFar = new Map<string, number>();
  return async (r: { leaveMasterId: number; leaveYear: string }, d: number, dueAt: { year: number; month: number }): Promise<number> => {
    const fallbackRate = (await takeHomeAt(employeeId, new Date(Date.UTC(dueAt.year, dueAt.month, 0)))) / divisor;
    if (!ledgers.has(r.leaveMasterId)) ledgers.set(r.leaveMasterId, await loadSlabLedger(employeeId, r.leaveMasterId, { divisor }));
    const ledger = ledgers.get(r.leaveMasterId);
    const forYear = Number(r.leaveYear.slice(LAPSE_PAY_PREFIX.length));
    const yearEnd = ledger?.yearEnds.find((y) => y.year === forYear);
    if (!yearEnd) return round(fallbackRate * d);
    const key = `${r.leaveMasterId}:${forYear}`;
    const offset = usedSoFar.get(key) ?? 0;
    usedSoFar.set(key, offset + d);
    return priceDays(takeOldest(yearEnd.paid, offset).rest, d, fallbackRate).amount;
  };
}

/**
 * Called when a run is locked: the leave payouts attached to it are now paid —
 * lapse pay and employee-requested encashment (leaveEncashRequests.ts) alike —
 * and so are the comp-off cash requests it paid (compOffCredits.ts).
 */
export async function markLapsedLeavePayPaid(payrollRunId: number): Promise<number> {
  const now = new Date();
  const [res] = await Promise.all([
    prisma.leaveEncashmentRequest.updateMany({
      where: { payrollRunId, status: 'QUEUED_FOR_PAYROLL' },
      data: { status: 'PAID', paidAt: now },
    }),
    prisma.compOffEncashRequest.updateMany({
      where: { payrollRunId, status: 'approved' },
      data: { status: 'paid', paidAt: now },
    }),
  ]);
  return res.count;
}
