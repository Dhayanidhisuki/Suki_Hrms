/**
 * What every leave submission path (employee self-service, HR on behalf)
 * checks before an application is created. One place so the two routes
 * cannot drift.
 *
 * Client rules (docs/TIME_OFFICE_FLAWS_QA_2026-09-25.md §9): the server
 * computes the day count from working days; a full-day leave is refused on a
 * date that already has a punch-in; a half-day is refused only on a full
 * Present day; overlapping requests are refused; balance is checked against
 * the computed count (unpaid types have no balance); the ledger is debited
 * at approval, not here.
 */

import { prisma } from '@/lib/prisma';
import { getCompOffBalance } from '@/lib/compOffTransactions';
import { pendingCompOffCashDays } from '@/lib/compOffCredits';
import { computeLeaveDays, describeDates, utcMidnight, type LeavePlan } from '@/lib/leave/leaveDays';
import { checkApplyRules, istToday, policyActive, toPolicyFields, LEAVE_POLICY_SELECT } from '@/lib/leave/policy';

export interface SubmissionInput {
  companyId: number;
  employeeId: number;
  leaveMasterId: number;
  fromDate: Date;
  toDate: Date;
  isHalfDay: boolean;
  /** Who is entering it. Employee (ESS) may be refused for notice / past dates; HR on behalf only gets a flag. Default HR. */
  actor?: 'EMPLOYEE' | 'HR';
  /** A supporting document is attached (Leave Policy "document beyond N days"). */
  hasDocument?: boolean;
  /**
   * The caller rewrites the day's own attendance before the leave is entered
   * (attendance bulk edit, half-day leave + present half), so a Present / punched
   * day is not a reason to refuse here. Default false.
   */
  ignoreWorkedDay?: boolean;
}

export type SubmissionResult =
  | {
      ok: true;
      plan: LeavePlan;
      fromDate: Date;
      toDate: Date;
      leaveMaster: { id: number; code: string; name: string; isPaid: boolean; halfDayAllowed: boolean };
      /** Leave Policy notes for the approver (empty while the type's policy is off). */
      flags: string[];
      /** Whole days that become LOP at approval because the balance is short (Leave Policy "extra days become LOP"). */
      lopDays: number;
    }
  | { ok: false; status: 400 | 409; error: string };

export async function validateLeaveSubmission(input: SubmissionInput): Promise<SubmissionResult> {
  const leaveMaster = await prisma.leaveMaster.findFirst({
    where: { id: input.leaveMasterId, isActive: true, deletedAt: null },
    select: { id: true, halfDayAllowed: true, countSandwichedNonWorking: true, sandwichPaid: true, ...LEAVE_POLICY_SELECT },
  });
  if (!leaveMaster) return { ok: false, status: 400, error: 'Invalid or inactive leave type' };

  const fromDate = utcMidnight(input.fromDate);
  const toDate = input.isHalfDay ? fromDate : utcMidnight(input.toDate);
  if (toDate < fromDate) return { ok: false, status: 400, error: 'toDate cannot be before fromDate' };
  // The other half of a day the approver halved may always be claimed (as the
  // same type), even where the type is full-day only for employees.
  const partner = input.isHalfDay ? await findHalfDayPartner(input.employeeId, fromDate) : null;
  if (partner && partner.leaveMasterId !== leaveMaster.id) {
    return {
      ok: false,
      status: 400,
      error: `The other half of ${describeDates([fromDate])} is ${partner.typeName} (leave #${partner.id}) — the remaining half can be claimed only as ${partner.typeName}.`,
    };
  }
  if (input.isHalfDay && !leaveMaster.halfDayAllowed && !partner) {
    return { ok: false, status: 400, error: `${leaveMaster.name} cannot be taken as a half day` };
  }

  const plan = await computeLeaveDays({
    companyId: input.companyId,
    employeeId: input.employeeId,
    leaveMaster: {
      isPaid: leaveMaster.isPaid,
      countSandwichedNonWorking: leaveMaster.countSandwichedNonWorking,
      sandwichPaid: leaveMaster.sandwichPaid && policyActive(leaveMaster, fromDate),
    },
    from: fromDate,
    to: toDate,
    isHalfDay: input.isHalfDay,
  });

  if (plan.count === 0) {
    return { ok: false, status: 400, error: 'No working days in this range — every date is a weekly off or holiday.' };
  }
  if (partner && plan.punchedDates.length > 0 && !input.ignoreWorkedDay) {
    return {
      ok: false,
      status: 400,
      error: `Attendance is already punched on ${describeDates(plan.punchedDates)} — the other half was worked, so it cannot be claimed as leave.`,
    };
  }
  const worked = input.ignoreWorkedDay ? [] : input.isHalfDay ? plan.workedFullDayDates : plan.punchedDates;
  if (worked.length > 0) {
    return {
      ok: false,
      status: 400,
      error: input.isHalfDay
        ? `A full day is already recorded on ${describeDates(worked)} — a half-day leave cannot be taken on it.`
        : `Attendance is already punched on ${describeDates(worked)} — leave cannot be applied for a worked day.`,
    };
  }

  // Overlap with anything still open or approved. The friendly early check;
  // approval closes the race with the OVERLAP guard on linked rows.
  const clash = await prisma.leaveApplication.findFirst({
    where: {
      employeeId: input.employeeId,
      status: { in: ['pending_manager', 'pending_hr', 'approved'] },
      fromDate: { lte: toDate },
      toDate: { gte: fromDate },
      ...(partner ? { id: { not: partner.id } } : {}),
    },
    select: { id: true, fromDate: true, toDate: true, status: true },
  });
  if (clash) {
    return {
      ok: false,
      status: 409,
      error: `Overlaps leave application #${clash.id} (${describeDates([clash.fromDate])} – ${describeDates([clash.toDate])}, ${clash.status.replace('_', ' ')}).`,
    };
  }

  // Balance before this request (null = unpaid type, nothing to check).
  let available: number | null = null;
  if (leaveMaster.isPaid) {
    if (leaveMaster.code === 'COMPOFF') {
      const compOff = await getCompOffBalance(input.employeeId);
      // Days waiting on a cash request are reserved for it (compOffCredits.ts).
      available = Number(compOff.balance) - (await pendingCompOffCashDays(input.employeeId));
    } else {
      const balance = await prisma.leaveBalance.findUnique({
        where: { employeeId_leaveMasterId_year: { employeeId: input.employeeId, leaveMasterId: leaveMaster.id, year: fromDate.getUTCFullYear() } },
      });
      // No row = nothing credited yet; the old check let that through, so keep it (null) while the policy is off.
      available = balance ? Number(balance.closingBalance) : null;
    }
  }

  const policy = toPolicyFields(leaveMaster);
  if (policyActive(policy, fromDate)) {
    const facts = await gatherFacts(input, leaveMaster.id, fromDate);
    const outcome = checkApplyRules(policy, {
      ...facts,
      from: fromDate,
      count: plan.count,
      today: istToday(),
      actor: input.actor ?? 'HR',
      available: leaveMaster.isPaid ? (available ?? 0) : null,
      hasDocument: !!input.hasDocument,
    });
    if (outcome.blocks.length) return { ok: false, status: 400, error: outcome.blocks.join(' ') };
    return { ok: true, plan, fromDate, toDate, leaveMaster: pick(leaveMaster), flags: outcome.flags, lopDays: outcome.lopDays };
  }

  // Policy off: exactly the old balance check.
  if (leaveMaster.isPaid && available != null && available < plan.count) {
    return {
      ok: false,
      status: 400,
      error:
        leaveMaster.code === 'COMPOFF'
          ? `Insufficient comp-off balance: ${available.toFixed(2)} day(s) available, ${plan.count} requested`
          : `Insufficient ${leaveMaster.code} balance: ${available} available, ${plan.count} requested`,
    };
  }

  return { ok: true, plan, fromDate, toDate, leaveMaster: pick(leaveMaster), flags: [], lopDays: 0 };
}

/**
 * The approved leave whose half day falls on `date` (the approver halved it,
 * or a half-day leave was taken), or null. Its other half is what a half-day
 * request on that date claims.
 */
export async function findHalfDayPartner(
  employeeId: number,
  date: Date
): Promise<{ id: number; leaveMasterId: number; typeName: string } | null> {
  const row = await prisma.dailyAttendance.findUnique({
    where: { employeeId_date: { employeeId, date: utcMidnight(date) } },
    select: { leaveApplicationId: true, leaveDayKind: true },
  });
  if (!row?.leaveApplicationId || row.leaveDayKind !== 'HALF') return null;
  const app = await prisma.leaveApplication.findFirst({
    where: { id: row.leaveApplicationId, status: 'approved' },
    select: { id: true, leaveMasterId: true, leaveMaster: { select: { name: true } } },
  });
  return app ? { id: app.id, leaveMasterId: app.leaveMasterId, typeName: app.leaveMaster.name } : null;
}

function pick(lm: { id: number; code: string; name: string; isPaid: boolean; halfDayAllowed: boolean }) {
  return { id: lm.id, code: lm.code, name: lm.name, isPaid: lm.isPaid, halfDayAllowed: lm.halfDayAllowed };
}

/** The employee facts the Leave Policy rules need — read only when the policy is on. */
async function gatherFacts(input: SubmissionInput, leaveMasterId: number, fromDate: Date) {
  const monthStart = new Date(Date.UTC(fromDate.getUTCFullYear(), fromDate.getUTCMonth(), 1));
  const monthEnd = new Date(Date.UTC(fromDate.getUTCFullYear(), fromDate.getUTCMonth() + 1, 0));
  const open = ['pending_manager', 'pending_hr', 'approved'];
  const [emp, inMonth] = await Promise.all([
    prisma.employee.findUnique({
      where: { id: input.employeeId },
      select: {
        personalDetails: { select: { gender: true } },
        jobInfos: {
          where: { effectiveTo: null },
          take: 1,
          select: { joinDate: true, probationEndDate: true, confirmationDate: true, categoryId: true, unitId: true, employeeType: { select: { code: true } } },
        },
      },
    }),
    prisma.leaveApplication.aggregate({
      where: { employeeId: input.employeeId, leaveMasterId, status: { in: open }, fromDate: { gte: monthStart, lte: monthEnd } },
      _sum: { numberOfDays: true },
    }),
  ]);
  const job = emp?.jobInfos[0];
  // Confirmed early = off probation, whatever the planned end date says.
  const probationEndDate = job?.confirmationDate ? null : (job?.probationEndDate ?? null);
  let usedOnProbation = 0;
  if (probationEndDate && job?.joinDate) {
    const agg = await prisma.leaveApplication.aggregate({
      where: { employeeId: input.employeeId, leaveMasterId, status: { in: open }, fromDate: { gte: job.joinDate, lt: probationEndDate } },
      _sum: { numberOfDays: true },
    });
    usedOnProbation = Number(agg._sum.numberOfDays ?? 0);
  }
  return {
    joinDate: job?.joinDate ?? null,
    probationEndDate,
    gender: emp?.personalDetails?.gender ?? null,
    employeeTypeCode: job?.employeeType?.code ?? null,
    categoryId: job?.categoryId ?? null,
    unitId: job?.unitId ?? null,
    usedThisMonth: Number(inMonth._sum.numberOfDays ?? 0),
    usedOnProbation,
  };
}

/** The part of a plan the UI shows before submitting. */
export function planSummary(plan: LeavePlan) {
  return {
    count: plan.count,
    calendarDays: plan.calendarDays,
    nonWorkingCounted: plan.nonWorkingCounted,
    skippedDates: plan.skippedDates.map((s) => ({ date: s.date.toISOString().slice(0, 10), reason: s.reason })),
    punchedDates: plan.punchedDates.map((d) => d.toISOString().slice(0, 10)),
    workedFullDayDates: plan.workedFullDayDates.map((d) => d.toISOString().slice(0, 10)),
    sandwichDates: plan.dates.filter((d) => d.kind === 'SANDWICH').map((d) => d.date.toISOString().slice(0, 10)),
  };
}
