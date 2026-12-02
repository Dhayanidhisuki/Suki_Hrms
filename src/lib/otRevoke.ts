/**
 * Database side of the Admin Revoke of approved Overtime / Comp-Off
 * (2026-12-02): taking a comp-off credit back, and putting back one that an
 * approval took away. Pure rules in otRevokeRules.ts.
 *
 * The comp-off ledger is append-only: a revoke never edits or deletes the
 * CREDIT row an approval wrote. It adds a reversing DEBIT row (same
 * sourceType / sourceId as the credit, reason "Revoked by Admin: …") and moves
 * CompOffBalance back — balance and earned down, as if the day had never been
 * earned (not counted as `used`). The COMPOFF LeaveBalance row that
 * grantCompOff raised is lowered the same way (OT approval / OT-to-comp-off
 * conversion only — the Comp-Off request approval never wrote it).
 *
 * A credit already spent is never taken back: the balance may not go below
 * what is left after pending cash requests, and pending comp-off leave must
 * still have something to draw from — otherwise RevokeRefused (409) names
 * what to cancel first.
 */

import type { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { compOffReversalBlock } from './otRevokeRules';

type Db = Prisma.TransactionClient | typeof prisma;

/** A revoke that must not go ahead; the route answers 409 with the message. */
export class RevokeRefused extends Error {
  readonly status = 409;
}

export const REVOKE_TX_OPTS = { maxWait: 10_000, timeout: 60_000 };

/** Today's calendar date in India, as a UTC midnight (the ledger's date column). */
function todayIst(): Date {
  const now = new Date(Date.now() + 330 * 60_000);
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

const PENDING_CASH = ['pending_manager', 'pending_hr'];
const PENDING_LEAVE = ['pending_manager', 'pending_hr'];

/** The latest comp-off CREDIT an approval wrote (sourceType + sourceId), or null. */
export async function findCompOffCredit(db: Db, employeeId: number, sourceType: string, sourceId: number) {
  const row = await db.compOffTransaction.findFirst({
    where: { employeeId, type: 'CREDIT', sourceType, sourceId },
    orderBy: { id: 'desc' },
    select: { id: true, days: true, date: true },
  });
  return row ? { id: row.id, days: Number(row.days), date: row.date } : null;
}

/** The latest comp-off DEBIT an approval wrote (an OT conversion taking the day back), or null. */
export async function findCompOffDebit(db: Db, employeeId: number, sourceType: string, sourceId: number) {
  const row = await db.compOffTransaction.findFirst({
    where: { employeeId, type: 'DEBIT', sourceType, sourceId },
    orderBy: { id: 'desc' },
    select: { id: true, days: true, date: true },
  });
  return row ? { id: row.id, days: Math.abs(Number(row.days)), date: row.date } : null;
}

/** Why `days` of comp-off (credit `creditTxnId`) cannot be taken back now, or null. */
export async function compOffReversalProblem(db: Db, employeeId: number, days: number, creditTxnId: number | null): Promise<string | null> {
  const balance = await db.compOffBalance.findUnique({ where: { employeeId }, select: { balance: true } });
  const pendingCash = await db.compOffEncashRequest.aggregate({ where: { employeeId, status: { in: PENDING_CASH } }, _sum: { days: true } });
  const linkedCash = creditTxnId
    ? await db.compOffEncashRequest.findMany({ where: { employeeId, creditTxnId }, select: { id: true, status: true }, orderBy: { id: 'desc' } })
    : [];
  const pendingLeave = await db.leaveApplication.findMany({
    where: { employeeId, status: { in: PENDING_LEAVE }, leaveMaster: { code: 'COMPOFF' } },
    select: { id: true, numberOfDays: true },
    orderBy: { fromDate: 'asc' },
  });
  const approvedLeave = await db.leaveApplication.findMany({
    where: { employeeId, status: 'approved', leaveMaster: { code: 'COMPOFF' } },
    select: { id: true },
    orderBy: { fromDate: 'desc' },
    take: 3,
  });
  return compOffReversalBlock({
    days,
    balance: balance ? Number(balance.balance) : 0,
    pendingCashDays: Number(pendingCash._sum.days ?? 0),
    linkedCash,
    pendingLeave: pendingLeave.map((l) => ({ id: l.id, days: Number(l.numberOfDays) })),
    approvedLeaveIds: approvedLeave.map((l) => l.id),
  });
}

/** Moves the COMPOFF LeaveBalance (the row grantCompOff raises) by `delta` days in `year`. */
async function adjustCompOffLeaveBalance(db: Db, employeeId: number, year: number, delta: number): Promise<void> {
  if (delta === 0) return;
  const compOff = await db.leaveMaster.findUnique({ where: { code: 'COMPOFF' }, select: { id: true } });
  if (!compOff) return;
  const key = { employeeId_leaveMasterId_year: { employeeId, leaveMasterId: compOff.id, year } };
  const existing = await db.leaveBalance.findUnique({ where: key });
  if (!existing) {
    if (delta < 0) return;
    await db.leaveBalance.create({
      data: { employeeId, leaveMasterId: compOff.id, year, openingBalance: 0, accrued: delta, availed: 0, adjusted: 0, closingBalance: delta },
    });
    return;
  }
  const accrued = Math.max(0, Number(existing.accrued) + delta);
  const closingBalance = Number(existing.openingBalance) + accrued - Number(existing.availed) + Number(existing.adjusted);
  await db.leaveBalance.update({ where: { id: existing.id }, data: { accrued, closingBalance } });
}

/**
 * Takes back a comp-off credit an approval wrote: a reversing DEBIT row and
 * the balance moved back. Throws RevokeRefused when the credit is spent.
 * `leaveYear`: also lower the COMPOFF LeaveBalance of that year (only where
 * the approval raised it via grantCompOff).
 */
export async function reverseCompOffCredit(
  tx: Prisma.TransactionClient,
  input: { employeeId: number; days: number; creditTxnId: number; sourceType: string; sourceId: number; reason: string; leaveYear: number | null }
): Promise<void> {
  const { employeeId, days } = input;
  if (days <= 0) return;
  const problem = await compOffReversalProblem(tx, employeeId, days, input.creditTxnId);
  if (problem) throw new RevokeRefused(problem);
  const balance = await tx.compOffBalance.update({
    where: { employeeId },
    data: { balance: { decrement: days }, earned: { decrement: days } },
  });
  await tx.compOffTransaction.create({
    data: {
      employeeId,
      date: todayIst(),
      type: 'DEBIT',
      days: -days,
      balanceAfter: balance.balance,
      reason: input.reason.slice(0, 500),
      sourceType: input.sourceType,
      sourceId: input.sourceId,
    },
  });
  if (input.leaveYear != null) await adjustCompOffLeaveBalance(tx, employeeId, input.leaveYear, -days);
}

/**
 * Puts back comp-off an approval took away (a "comp-off to OT" conversion
 * debited the day): a CREDIT row dated the day worked (so its use-by date is
 * the original one), balance up and `used` down, and the COMPOFF LeaveBalance
 * of that year raised again.
 */
export async function restoreCompOffDebit(
  tx: Prisma.TransactionClient,
  input: { employeeId: number; days: number; earnedOn: Date; sourceType: string; sourceId: number; reason: string }
): Promise<void> {
  const { employeeId, days } = input;
  if (days <= 0) return;
  const balance = await tx.compOffBalance.upsert({
    where: { employeeId },
    create: { employeeId, balance: days, earned: days },
    update: { balance: { increment: days }, used: { decrement: days } },
  });
  await tx.compOffTransaction.create({
    data: {
      employeeId,
      date: input.earnedOn,
      type: 'CREDIT',
      days,
      balanceAfter: balance.balance,
      reason: input.reason.slice(0, 500),
      sourceType: input.sourceType,
      sourceId: input.sourceId,
    },
  });
  await adjustCompOffLeaveBalance(tx, employeeId, input.earnedOn.getUTCFullYear(), days);
}

/** The day's history (oldest first), for working out what an approval replaced. */
export async function dayHistory(db: Db, employeeId: number, date: Date) {
  return db.dailyAttendanceHistory.findMany({
    where: { employeeId, date },
    orderBy: { id: 'asc' },
    select: { id: true, remarks: true, changedByUserId: true, changedAt: true, otMinutesCalculated: true, otMinutesApproved: true, otApprovalStatus: true },
  });
}
