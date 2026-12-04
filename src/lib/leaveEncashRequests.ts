/**
 * Leave encashment an employee asked for (ESS > Leave Encashment), as opposed
 * to lapsed-leave pay the credit run queues itself (lapsedLeavePay.ts).
 *
 *  - HR approval reserves the days: LeaveBalance.encashed goes up and the
 *    closing balance down, so they can't also be taken as leave.
 *  - The next payroll prices APPROVED / QUEUED requests at the company's Leave
 *    Encashment rate and pays them as LEAVE_ENCASH (priceRequestedLeaveEncash).
 *  - Locking that run marks them PAID (markLapsedLeavePayPaid covers both).
 *  - Rejecting an approved request gives the days back.
 */

import { prisma } from './prisma';
import { LAPSE_PAY_PREFIX } from './leaveAccrual';
import type { PayBases } from './lapsedLeavePay';
import { takeHomeAt, TAKE_HOME_BASIS } from './leave/elSlabs';

const round = (n: number) => Math.round(n * 100) / 100;

/** The balance year an encashment draws from: the current calendar year. */
export function encashBalanceYear(now = new Date()): number {
  return now.getUTCFullYear();
}

/** Reserve (positive) or give back (negative) encashed days on the employee's balance. */
export async function reserveEncashDays(employeeId: number, leaveMasterId: number, days: number, year = encashBalanceYear()): Promise<boolean> {
  if (days === 0) return true;
  const key = { employeeId_leaveMasterId_year: { employeeId, leaveMasterId, year } };
  const row = await prisma.leaveBalance.findUnique({ where: key, select: { closingBalance: true } });
  if (!row) return false;
  if (days > 0 && Number(row.closingBalance) < days) return false;
  await prisma.leaveBalance.update({
    where: key,
    data: { encashed: { increment: days }, closingBalance: { decrement: days } },
  });
  return true;
}

/**
 * Employee-requested encashment owed in this payroll run, attached to the run
 * (finalAmount recorded). Safe on recalculation — the same rows are re-priced.
 */
export async function priceRequestedLeaveEncash(opts: {
  companyId: number;
  employeeId: number;
  payrollRunId: number;
  wageType: 'monthly' | 'daily' | 'hourly';
  bases: PayBases;
}): Promise<{ amount: number; days: number }> {
  const { companyId, employeeId, payrollRunId, wageType, bases } = opts;
  const rows = await prisma.leaveEncashmentRequest.findMany({
    where: {
      companyId,
      employeeId,
      status: { in: ['APPROVED', 'QUEUED_FOR_PAYROLL'] },
      NOT: { leaveYear: { startsWith: LAPSE_PAY_PREFIX } },
      OR: [{ payrollRunId: null }, { payrollRunId }],
    },
    select: { id: true, daysApproved: true, daysRequested: true },
  });
  if (rows.length === 0) return { amount: 0, days: 0 };

  const config = await prisma.leaveEncashmentConfig.findUnique({ where: { companyId } });
  const denominator = config?.denominator ?? 26;
  const base = config?.calculationBasis === 'BASIC' ? bases.basic : config?.calculationBasis === 'BASIC_DA' ? bases.basicDa : bases.gross;
  // Take-home basis: today's take-home ÷ divisor (asked-for encashment is not slab-priced).
  const perDay =
    config?.calculationBasis === TAKE_HOME_BASIS
      ? (await takeHomeAt(employeeId, new Date())) / (config.denominator || 30)
      : wageType === 'daily' ? base : wageType === 'hourly' ? base * 8 : base / denominator;

  let amount = 0;
  let days = 0;
  for (const r of rows) {
    const d = Number(r.daysApproved ?? r.daysRequested);
    const rowAmount = round(perDay * d);
    amount += rowAmount;
    days += d;
    await prisma.leaveEncashmentRequest.update({
      where: { id: r.id },
      data: { payrollRunId, finalAmount: rowAmount, status: 'QUEUED_FOR_PAYROLL' },
    });
  }
  return { amount: round(amount), days: round(days) };
}
