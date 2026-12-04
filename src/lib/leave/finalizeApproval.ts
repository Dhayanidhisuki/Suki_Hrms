/**
 * Stage-2 (HR) leave approval side-effects, extracted so that every path
 * which lands a leave in `approved` runs exactly the same chain:
 *
 *   plan (working days only)  →  guards  →  balance ledger
 *   →  one DailyAttendance row per planned date (with history, linked to
 *      the application)  →  MonthlyAttendanceSummary refresh
 *   →  CompOff ledger debit (COMPOFF only)
 *
 * The approve route (POST .../[id]/approve) is the interactive caller; the
 * bulk approve and bulk import routes are the others. Keeping this in one
 * place is the whole point — a second implementation would drift and
 * silently desync balances from attendance.
 *
 * Leave core, 2026-09-25 (docs/TIME_OFFICE_FLAWS_QA_2026-09-25.md §9):
 *   - only working days are written and debited (computeLeaveDays);
 *   - a half day is HalfDay with punches kept and 0.5 debited;
 *   - unpaid types write LOP and touch no ledger;
 *   - a full-day leave is refused over a worked day (WORKED_DAY) and over a
 *     date another leave already wrote (OVERLAP);
 *   - the status flip is a guarded updateMany so two approvers cannot both
 *     debit (ALREADY_ACTIONED).
 */

import { prisma } from '@/lib/prisma';
import { refreshLeaveLapse } from '@/lib/leaveAccrual';
import type { Prisma } from '@prisma/client';
import { upsertDailyAttendanceWithHistory } from '@/lib/attendanceHistory';
import { refreshSummariesForCalendarMonth } from '@/lib/biometricConversion';
import { debitCompOff } from '@/lib/compOffTransactions';
import { getAttendanceLockInRange } from '@/lib/attendanceFreeze';
import { computeLeaveDays, describeDates, datesBetween, HALF_SESSION_LABEL, LEAVE_TX_OPTS, type LeavePlan } from '@/lib/leave/leaveDays';
import { balanceHandledByPolicy, toPolicyFields } from '@/lib/leave/policy';
import { settleShortBalanceAsLop } from '@/lib/leave/splitToLop';
import { applyNeighbourSandwich } from '@/lib/leave/sandwich';

export { datesBetween };

export interface LeaveApprovalTarget {
  id: number;
  companyId: number;
  employeeId: number;
  leaveMasterId: number;
  fromDate: Date;
  toDate: Date;
  numberOfDays: number;
  isHalfDay: boolean;
  /** LeaveMaster.code — 'COMPOFF' takes the comp-off ledger path. */
  leaveCode: string;
  /** LeaveMaster.isPaid — false: LOP days, no ledger. */
  isPaid: boolean;
  countSandwichedNonWorking: boolean;
}

/** One row's outcome from a bulk approve/reject, for the UI's results table. */
export interface BulkLeaveResult {
  id: number;
  status: 'ok' | 'skipped' | 'error';
  stage?: 'manager' | 'hr';
  employeeCode?: string;
  message?: string;
}

/** A guard failure, shaped so callers can turn it into a 409 or a row error. */
export interface LeaveApprovalBlock {
  reason: 'FROZEN_MONTH' | 'INSUFFICIENT_BALANCE' | 'WORKED_DAY' | 'OVERLAP' | 'NO_WORKING_DAYS' | 'ALREADY_ACTIONED';
  message: string;
}

export class LeaveApprovalError extends Error {
  constructor(public block: LeaveApprovalBlock) {
    super(block.message);
  }
}

export function planFor(target: LeaveApprovalTarget): Promise<LeavePlan> {
  return computeLeaveDays({
    companyId: target.companyId,
    employeeId: target.employeeId,
    leaveMaster: { isPaid: target.isPaid, countSandwichedNonWorking: target.countSandwichedNonWorking },
    from: target.fromDate,
    to: target.toDate,
    isHalfDay: target.isHalfDay,
    excludeApplicationId: target.id || undefined,
    leaveMasterId: target.leaveMasterId,
  });
}

/**
 * Is ANY month touched by the range locked?
 *
 * Uses the single attendance lock rule (src/lib/attendanceFreeze.ts —
 * FROZEN, READY_FOR_PAYROLL, or payroll processed) and walks every month
 * between the two dates, not just the ends.
 */
export async function checkFrozenMonths(target: LeaveApprovalTarget): Promise<LeaveApprovalBlock | null> {
  const lock = await getAttendanceLockInRange(target.employeeId, target.fromDate, target.toDate);
  return lock ? { reason: 'FROZEN_MONTH', message: lock.message } : null;
}

/** The plan-derived guards: nothing to write, worked day, another leave's day. */
export function checkPlan(target: LeaveApprovalTarget, plan: LeavePlan): LeaveApprovalBlock | null {
  if (plan.count === 0) {
    return { reason: 'NO_WORKING_DAYS', message: 'No working days in this range — every date is a weekly off or holiday.' };
  }
  const worked = target.isHalfDay ? plan.workedFullDayDates : plan.punchedDates;
  if (worked.length > 0) {
    return {
      reason: 'WORKED_DAY',
      message: target.isHalfDay
        ? `A full day is already recorded on ${describeDates(worked)} — a half-day leave cannot be taken on it.`
        : `Attendance is already punched on ${describeDates(worked)} — leave cannot be applied for a worked day.`,
    };
  }
  if (plan.linkedDates.length > 0) {
    return {
      reason: 'OVERLAP',
      message: `${describeDates(plan.linkedDates.map((d) => d.date))} already belongs to leave application #${plan.linkedDates[0].leaveApplicationId}.`,
    };
  }
  // Claiming the other half of a halved day makes it a full leave day — not
  // over a half that was actually worked.
  if (plan.halfPartner && plan.punchedDates.length > 0) {
    return {
      reason: 'WORKED_DAY',
      message: `Attendance is already punched on ${describeDates(plan.punchedDates)} — the other half was worked, so it cannot become leave.`,
    };
  }
  return null;
}

/**
 * Does the employee hold enough balance for this leave? Unpaid types have
 * no ledger and always pass.
 *
 * `alreadyReserved` lets a batch caller account for earlier rows in the same
 * file that have not been committed yet — without it, two rows for one
 * employee can each pass on the stored figure and together overdraw it.
 */
export async function checkSufficientBalance(
  target: LeaveApprovalTarget,
  alreadyReserved = 0
): Promise<LeaveApprovalBlock | null> {
  if (!target.isPaid) return null;
  const year = target.fromDate.getUTCFullYear();

  if (target.leaveCode === 'COMPOFF') {
    const compOff = await prisma.compOffBalance.findUnique({ where: { employeeId: target.employeeId } });
    const available = (compOff ? Number(compOff.balance) : 0) - alreadyReserved;
    if (available < target.numberOfDays) {
      return {
        reason: 'INSUFFICIENT_BALANCE',
        message: `Insufficient comp-off balance: ${available.toFixed(2)} day(s) available, ${target.numberOfDays} requested`,
      };
    }
    return null;
  }

  const leaveBalance = await prisma.leaveBalance.findUnique({
    where: {
      employeeId_leaveMasterId_year: {
        employeeId: target.employeeId,
        leaveMasterId: target.leaveMasterId,
        year,
      },
    },
  });
  const available = (leaveBalance ? Number(leaveBalance.closingBalance) : 0) - alreadyReserved;
  if (available < target.numberOfDays) {
    // Leave Policy: "can go below zero (up to N)" or "extra days become LOP"
    // let it through — the LOP part is settled right after the commit.
    const lm = await prisma.leaveMaster.findUnique({
      where: { id: target.leaveMasterId },
      select: { code: true, name: true, isPaid: true, policyEffectiveFrom: true, negativeMode: true, negativeLimitDays: true },
    });
    if (lm && balanceHandledByPolicy(toPolicyFields(lm), target.fromDate, available, target.numberOfDays)) return null;
    return {
      reason: 'INSUFFICIENT_BALANCE',
      message: `Insufficient ${target.leaveCode} balance: ${available.toFixed(2)} day(s) available, ${target.numberOfDays} requested`,
    };
  }
  return null;
}

/**
 * Every guard, in the order the approve route applies them. `plan` is the
 * same object passed to commitLeaveApproval so nothing is computed twice.
 * The balance check uses the PLAN's count, not the stored numberOfDays —
 * holidays may have been declared since the application was filed.
 */
export async function checkCanApprove(
  target: LeaveApprovalTarget,
  plan: LeavePlan,
  alreadyReserved = 0
): Promise<LeaveApprovalBlock | null> {
  return (
    (await checkFrozenMonths(target)) ??
    checkPlan(target, plan) ??
    (await checkSufficientBalance({ ...target, numberOfDays: plan.count }, alreadyReserved))
  );
}

/**
 * Commits the approval: flips status (guarded), corrects the day count to
 * the plan, moves the ledger (paid, non-COMPOFF), writes one linked row per
 * planned date, refreshes each touched month, and debits the comp-off
 * ledger when the type is COMPOFF.
 *
 * Callers are expected to have run `checkCanApprove` first with the same plan.
 */
export async function commitLeaveApproval(
  target: LeaveApprovalTarget,
  plan: LeavePlan,
  userId: number | null,
  /** neighbourSandwich: false when the caller applies the across-requests rule itself (a split leave's parts). */
  opts: { neighbourSandwich?: boolean } = {}
): Promise<void> {
  const year = target.fromDate.getUTCFullYear();
  const touchedMonths = new Set<string>();
  const days = plan.count;
  const label = `Leave #${target.id} (${target.leaveCode})`;
  const neighbourIds = [target.id];

  await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    // Either pending step: callers only commit at the last step of the flow, and
    // a Masters > Approval Chain whose last step is the Reporting Manager leaves
    // the leave at pending_manager there (2026-11-29 — before, only pending_hr
    // flipped and that last approval failed as "already actioned"). A leave
    // that was already decided is still refused.
    const flipped = await tx.leaveApplication.updateMany({
      where: { id: target.id, status: { in: ['pending_manager', 'pending_hr'] } },
      data: {
        status: 'approved',
        approvedByUserId: userId,
        approvedAt: new Date(),
        numberOfDays: days,
        calendarDays: plan.calendarDays,
        nonWorkingDaysCounted: plan.nonWorkingCounted,
      },
    });
    if (flipped.count === 0) {
      throw new LeaveApprovalError({ reason: 'ALREADY_ACTIONED', message: 'This application has already been actioned.' });
    }

    // Comp-Off never gets a LeaveBalance row — it draws from CompOffBalance
    // instead (debited below via debitCompOff), same split
    // checkSufficientBalance already applies. Writing one here anyway
    // created a phantom "Compensatory Off" balance row alongside the real
    // ledger, showing as a duplicate/negative KPI card. Unpaid leave
    // likewise has no paid balance to debit — its days stamp as LOP below.
    if (target.isPaid && target.leaveCode !== 'COMPOFF') {
      await tx.leaveBalance.upsert({
        where: {
          employeeId_leaveMasterId_year: {
            employeeId: target.employeeId,
            leaveMasterId: target.leaveMasterId,
            year,
          },
        },
        update: {
          availed: { increment: days },
          closingBalance: { decrement: days },
        },
        create: {
          employeeId: target.employeeId,
          leaveMasterId: target.leaveMasterId,
          year,
          availed: days,
          closingBalance: -days,
        },
      });
    }

    const punched = new Set(plan.punchedDates.map((d) => d.getTime()));
    for (const entry of plan.dates) {
      const link = { leaveApplicationId: target.id, leaveDayKind: entry.kind, source: 'manual' as const };
      if (entry.kind === 'HALF' && plan.halfPartner && plan.halfPartner.date.getTime() === entry.date.getTime()) {
        await foldIntoHalfPartner(tx, target, plan.halfPartner.leaveApplicationId, entry.date, userId);
        neighbourIds.push(plan.halfPartner.leaveApplicationId);
        touchedMonths.add(`${entry.date.getUTCFullYear()}-${entry.date.getUTCMonth() + 1}`);
        continue;
      }
      if (entry.kind === 'HALF') {
        // Half day: the worked half's punches stay; the day is half leave.
        await upsertDailyAttendanceWithHistory(
          tx,
          target.employeeId,
          entry.date,
          { ...link, status: 'HalfDay', remarks: `Half-day ${label}${entry.half ? ` (${HALF_SESSION_LABEL[entry.half]})` : ''}` },
          { userId, changedBySource: 'manual' }
        );
      } else {
        // An employee who actually came in and punched on an approved leave
        // day keeps their real Present attendance — stamping it 'Leave'/'LOP'
        // would erase a genuine punch. The day still reads as on approved
        // leave via the LeaveApplication itself.
        const existing = await tx.dailyAttendance.findUnique({
          where: { employeeId_date: { employeeId: target.employeeId, date: entry.date } },
          select: { status: true },
        });
        if (existing?.status === 'Present') {
          touchedMonths.add(`${entry.date.getUTCFullYear()}-${entry.date.getUTCMonth() + 1}`);
          continue;
        }
        // Full leave day (paid → Leave, unpaid → LOP; a sandwiched off day takes
        // the leave's status, or LOP under the company's ALWAYS_LOP rule): a
        // clean row, no punch data left underneath the status.
        const hadPunches = punched.has(entry.date.getTime());
        const asLop = !target.isPaid || (entry.kind === 'SANDWICH' && !!plan.sandwichAsLop);
        await upsertDailyAttendanceWithHistory(
          tx,
          target.employeeId,
          entry.date,
          {
            ...link,
            status: asLop ? 'LOP' : 'Leave',
            inTime: null,
            outTime: null,
            workingMinutes: 0,
            lateMinutes: 0,
            earlyOutMinutes: 0,
            ...(hadPunches ? { otMinutesCalculated: 0 } : {}),
            remarks: entry.kind === 'SANDWICH' ? `Off day sandwiched by ${label}${asLop && target.isPaid ? ' — LOP' : ''}` : label,
          },
          { userId, changedBySource: 'manual' }
        );
      }
      touchedMonths.add(`${entry.date.getUTCFullYear()}-${entry.date.getUTCMonth() + 1}`);
    }
  }, LEAVE_TX_OPTS);

  for (const key of touchedMonths) {
    const [y, m] = key.split('-').map(Number);
    await refreshSummariesForCalendarMonth(target.employeeId, y, m);
  }

  // A leave for an already-finished month uses that month's credit, not the
  // current one: redo the lapse before the short-balance check reads it.
  if (target.isPaid && target.leaveCode !== 'COMPOFF') {
    await refreshLeaveLapse(target.employeeId, target.leaveMasterId, target.fromDate);
  }

  // Leave Policy "extra days become LOP": move the short days to LOP now.
  if (target.isPaid && target.leaveCode !== 'COMPOFF') {
    await settleShortBalanceAsLop(target.id, target.companyId, userId);
  }

  if (target.leaveCode === 'COMPOFF') {
    await debitCompOff(
      target.employeeId,
      days,
      target.fromDate,
      'LEAVE',
      target.id,
      `Comp-off leave approved (${days} day(s))`
    );
  }

  // Masters > Leave Masters "count across separate requests": off days between
  // this leave and another approved one. A no-op unless the company turned it on.
  if (opts.neighbourSandwich !== false) {
    await applyNeighbourSandwich(neighbourIds, target.companyId, userId);
  }
}

/**
 * The approved request claims the other half of a day the approver halved on
 * leave #partnerId (2026-12-04). The day becomes one full leave day of the
 * partner: the partner grows by 0.5, this request keeps the ledger debit it
 * just made but counts 0 days of its own (so nothing is counted twice), and the
 * attendance row is a full leave day linked to the partner. Cancelling the
 * partner gives back the whole day.
 */
async function foldIntoHalfPartner(
  tx: Prisma.TransactionClient,
  target: LeaveApprovalTarget,
  partnerId: number,
  date: Date,
  userId: number | null
): Promise<void> {
  const partner = await tx.leaveApplication.findUnique({
    where: { id: partnerId },
    select: { id: true, status: true, leaveMasterId: true, isHalfDay: true, fromDate: true, toDate: true, leaveMaster: { select: { code: true, isPaid: true } } },
  });
  if (!partner || partner.status !== 'approved') {
    throw new LeaveApprovalError({ reason: 'OVERLAP', message: `${describeDates([date])} already belongs to leave application #${partnerId}.` });
  }
  if (partner.leaveMasterId !== target.leaveMasterId) {
    throw new LeaveApprovalError({
      reason: 'OVERLAP',
      message: `The other half of ${describeDates([date])} is ${partner.leaveMaster.code} (leave #${partner.id}) — the remaining half must be the same type.`,
    });
  }
  const singleDay = partner.fromDate.getTime() === partner.toDate.getTime();
  await tx.leaveApplication.update({
    where: { id: partner.id },
    data: { numberOfDays: { increment: 0.5 }, ...(singleDay && partner.isHalfDay ? { isHalfDay: false } : {}) },
  });
  const own = await tx.leaveApplication.findUnique({ where: { id: target.id }, select: { reason: true } });
  await tx.leaveApplication.update({
    where: { id: target.id },
    data: { numberOfDays: 0, reason: `Other half of leave #${partner.id} — added to it${own?.reason ? ` · ${own.reason}` : ''}`.slice(0, 500) },
  });
  await upsertDailyAttendanceWithHistory(
    tx,
    target.employeeId,
    date,
    {
      leaveApplicationId: partner.id,
      leaveDayKind: 'LEAVE',
      source: 'manual',
      status: partner.leaveMaster.isPaid ? 'Leave' : 'LOP',
      inTime: null,
      outTime: null,
      workingMinutes: 0,
      lateMinutes: 0,
      earlyOutMinutes: 0,
      remarks: `Leave #${partner.id} (${partner.leaveMaster.code}) — both halves (other half #${target.id})`,
    },
    { userId, changedBySource: 'manual' }
  );
}
