/**
 * Annual leave credit run — the "Phase 1 has no accrual job" gap called out
 * in src/app/api/workforce/leave/applications/route.ts and .../approve/route.ts
 * finally gets a job. Per client BRD (see project_brd_business_rules memory):
 * leave is credited YEARLY (not monthly), Earned Leave accrues 1 day per 20
 * working days worked (not a flat entitlement), and Casual Leave does NOT
 * carry forward — both now expressed as data on LeaveMaster
 * (accrualType/daysWorkedPerAccrualUnit/carryForwardAllowed/carryForwardMaxDays)
 * rather than hardcoded here, so any future leave type just sets its own rule.
 * "Fixed amount" types can instead be credited MONTHLY or QUARTERLY
 * (LeaveMaster.accrualBasis) — yearly stays the default.
 *
 * Admin-triggered (like Finalize/Freeze/Sync-now elsewhere in this app), not
 * a cron — running it twice for the same year is safe (upsert), so it can be
 * re-run after correcting a leave type's configuration.
 */

import { prisma } from './prisma';
import { joinYearCredit, yearEndSplit } from './leave/policy';

export interface AccrualRunResult {
  year: number;
  /** Monthly / quarterly leave types were credited for the periods started through this month (0 = none). */
  throughMonth: number;
  employeesProcessed: number;
  leaveTypesProcessed: number;
  balancesWritten: number;
}

/**
 * Sums MonthlyAttendanceSummary.presentDays across every month of `year`
 * for one employee — the "days worked" figure EARNED_PER_DAYS_WORKED divides
 * by. Only counts months that have been finalized/frozen (an OPEN month's
 * present-day count is still provisional and could still change).
 */
async function daysWorkedInYear(employeeId: number, year: number): Promise<number> {
  const summaries = await prisma.monthlyAttendanceSummary.findMany({
    where: { employeeId, year, status: { in: ['FINALIZED', 'FROZEN'] } },
    select: { presentDays: true },
  });
  return summaries.reduce((sum, s) => sum + Number(s.presentDays), 0);
}

/**
 * Grants 1 Comp-Off day for one employee, dated to `earnedOn`'s year —
 * called from the OT Approval HR stage when weekly-off/holiday OT is
 * settled as Comp-Off instead of paid overtime (BRD: "Either based on
 * approval"). Whole-day grant regardless of hours worked, matching the
 * standard convention (BRD left the exact accrual rule "Dynamic" — this is
 * the simplest reading until the client specifies otherwise). Adds onto
 * whatever balance already exists for the year rather than overwriting it.
 */
export async function grantCompOff(employeeId: number, earnedOn: Date, days = 1): Promise<void> {
  if (days <= 0) return;
  const compOff = await prisma.leaveMaster.findUnique({ where: { code: 'COMPOFF' } });
  if (!compOff) throw new Error('COMPOFF leave type is not configured — run scripts/seed-compoff-leave-type.mjs');

  const year = earnedOn.getUTCFullYear();
  const existing = await prisma.leaveBalance.findUnique({
    where: { employeeId_leaveMasterId_year: { employeeId, leaveMasterId: compOff.id, year } },
  });

  const accrued = (existing ? Number(existing.accrued) : 0) + days;
  const availed = existing ? Number(existing.availed) : 0;
  const adjusted = existing ? Number(existing.adjusted) : 0;
  const openingBalance = existing ? Number(existing.openingBalance) : 0;
  const closingBalance = openingBalance + accrued - availed + adjusted;

  await prisma.leaveBalance.upsert({
    where: { employeeId_leaveMasterId_year: { employeeId, leaveMasterId: compOff.id, year } },
    update: { accrued, closingBalance },
    create: { employeeId, leaveMasterId: compOff.id, year, openingBalance: 0, accrued, availed: 0, adjusted: 0, closingBalance },
  });
}

/**
 * How many credit periods of a MONTHLY / QUARTERLY leave type have started by
 * `throughMonth`, for an employee whose entitlement begins in `startMonth`
 * (their join month when they joined this year, else 1). A period is credited
 * at its start, in full — a month joined in counts, a quarter joined in counts.
 * 0 when `throughMonth` hasn't reached `startMonth`.
 */
function periodsCredited(basis: 'MONTHLY' | 'QUARTERLY', throughMonth: number, startMonth: number): number {
  if (throughMonth < startMonth) return 0;
  if (basis === 'MONTHLY') return throughMonth - startMonth + 1;
  return Math.ceil(throughMonth / 3) - Math.ceil(startMonth / 3) + 1;
}

/** The month a run credits through when the caller doesn't say: past years in full, this year up to now, future years not at all. */
export function defaultThroughMonth(year: number, now: Date = new Date()): number {
  // India date: just after midnight IST it is still yesterday in UTC.
  const ist = new Date(now.getTime() + 330 * 60 * 1000);
  const currentYear = ist.getUTCFullYear();
  if (year < currentYear) return 12;
  if (year === currentYear) return ist.getUTCMonth() + 1;
  return 0;
}

/** Marks a LeaveEncashmentRequest as lapsed-leave pay (leaveYear = LAPSE2026) so it never mixes with employee-raised encashment. */
export const LAPSE_PAY_PREFIX = 'LAPSE';
export const lapsePayLeaveYear = (year: number) => `${LAPSE_PAY_PREFIX}${year}`;

/**
 * Queues the salary payout for lapsed leave days: a QUEUED_FOR_PAYROLL
 * LeaveEncashmentRequest that the payroll run picks up (see
 * src/lib/payrollCalculation.ts) and the lock marks PAID. Idempotent — only the
 * days not already queued/paid for this employee, leave type and year are
 * added. Requests HR cancelled still count, so a cancelled payout stays
 * cancelled when the credit is run again. `remark` carries the month the run
 * credited through ("LAPSE:2026-11"): the payroll of that month pays it.
 */
async function queueLapsedLeavePay(companyId: number, employeeId: number, leaveMasterId: number, year: number, throughMonth: number, payableDays: number) {
  const leaveYear = lapsePayLeaveYear(year);
  const already = await prisma.leaveEncashmentRequest.aggregate({
    where: { employeeId, leaveMasterId, leaveYear },
    _sum: { daysRequested: true },
  });
  const delta = Math.round((payableDays - Number(already._sum.daysRequested ?? 0)) * 100) / 100;
  if (delta <= 0) return;
  await prisma.leaveEncashmentRequest.create({
    data: {
      companyId,
      employeeId,
      leaveMasterId,
      leaveYear,
      daysRequested: delta,
      daysApproved: delta,
      status: 'QUEUED_FOR_PAYROLL',
      remark: `${LAPSE_PAY_PREFIX}:${year}-${String(throughMonth).padStart(2, '0')}`,
    },
  });
}

/**
 * Credits leave for `year`. Yearly types get their full amount, Earned types
 * their days-worked figure; "Fixed amount" types set to Monthly or Quarterly
 * get (yearly total ÷ periods per year) × periods started through
 * `throughMonth`. The figure is recomputed from scratch each run, so re-running
 * (or running again next month) never double-credits. A monthly / quarterly
 * type without carry forward also has the unused days of each finished period
 * recorded as lapsed, so only the current period's leave stays available.
 */
/**
 * Credits one leave type for every company right now — called when a leave
 * type is created or edited, so employees see the balance straight away instead
 * of after the next nightly run. Failures are logged, never thrown at the caller.
 */
export async function creditLeaveTypeNow(leaveMasterId: number): Promise<void> {
  try {
    const ist = new Date(Date.now() + 330 * 60 * 1000);
    const year = ist.getUTCFullYear();
    const month = ist.getUTCMonth() + 1;
    const companies = await prisma.company.findMany({ where: { deletedAt: null }, select: { id: true } });
    for (const { id } of companies) {
      await runAnnualLeaveCredit(id, year, month, leaveMasterId);
    }
  } catch (err) {
    console.error(`[leave-credit] immediate credit for leave type ${leaveMasterId} failed`, err);
  }
}

export async function runAnnualLeaveCredit(
  companyId: number,
  year: number,
  throughMonth: number = defaultThroughMonth(year),
  onlyLeaveMasterId?: number,
  onlyEmployeeId?: number
): Promise<AccrualRunResult> {
  const [employees, leaveMasters] = await Promise.all([
    prisma.employee.findMany({
      where: { companyId, isActive: true, deletedAt: null, ...(onlyEmployeeId !== undefined ? { id: onlyEmployeeId } : {}) },
      select: { id: true, jobInfos: { where: { effectiveTo: null }, take: 1, select: { joinDate: true, probationEndDate: true } } },
    }),
    // MANUAL types (e.g. Compensatory Off) are credited by their own earning
    // event, not this yearly run — see src/app/api/workforce/attendance/ot/[id]/approve/route.ts.
    // NONE types (unpaid, e.g. Loss of Pay) have no balance to credit either.
    prisma.leaveMaster.findMany({
      where: {
        isActive: true,
        deletedAt: null,
        accrualType: { notIn: ['MANUAL', 'NONE'] },
        ...(onlyLeaveMasterId !== undefined ? { id: onlyLeaveMasterId } : {}),
      },
    }),
  ]);

  let balancesWritten = 0;

  for (const employee of employees) {
    for (const leaveMaster of leaveMasters) {
      const prior = await prisma.leaveBalance.findUnique({
        where: { employeeId_leaveMasterId_year: { employeeId: employee.id, leaveMasterId: leaveMaster.id, year: year - 1 } },
      });

      // Leave Policy page switch (src/lib/leave/policy.ts): off = the credit
      // rules exactly as before this page existed.
      const policyOn = leaveMaster.policyEffectiveFrom != null;

      const periodic =
        leaveMaster.accrualType === 'FIXED_ANNUAL' && (leaveMaster.accrualBasis === 'MONTHLY' || leaveMaster.accrualBasis === 'QUARTERLY')
          ? leaveMaster.accrualBasis
          : null;

      let carryForwardIn = 0;
      // Year end with the policy on: last year's unused days carry (up to the
      // limit), then are paid in salary (up to the pay limit), the rest lapse.
      let yearEndPayDays = 0;
      if (prior) {
        const split = yearEndSplit(Number(prior.closingBalance), {
          carryAllowed: leaveMaster.carryForwardAllowed,
          carryMax: leaveMaster.carryForwardMaxDays != null ? Number(leaveMaster.carryForwardMaxDays) : null,
          pay: policyOn && leaveMaster.yearEndPay && !periodic,
          payMax: leaveMaster.yearEndPayMaxDays != null ? Number(leaveMaster.yearEndPayMaxDays) : null,
        });
        carryForwardIn = split.carry;
        yearEndPayDays = split.pay;
      }

      // Re-running for a year that already has applied/approved leave must not
      // erase that — carry the existing availed/adjusted forward and only
      // recompute the opening/accrued/closing figures around them.
      const existing = await prisma.leaveBalance.findUnique({
        where: { employeeId_leaveMasterId_year: { employeeId: employee.id, leaveMasterId: leaveMaster.id, year } },
      });
      const availed = existing ? Number(existing.availed) : 0;
      const adjusted = existing ? Number(existing.adjusted) : 0;
      // Days the employee was paid cash for on request (src/lib/leaveEncashRequests.ts).
      const encashed = existing ? Number(existing.encashed) : 0;
      let lapsed = existing ? Number(existing.lapsed) : 0;
      // Lapsed days that are also paid out in salary (see queueLapsedLeavePay).
      let payableLapsedDays = 0;

      let accrued: number;
      if (leaveMaster.accrualType === 'EARNED_PER_DAYS_WORKED' && leaveMaster.daysWorkedPerAccrualUnit) {
        accrued = Math.floor((await daysWorkedInYear(employee.id, year)) / leaveMaster.daysWorkedPerAccrualUnit);
        if (policyOn && leaveMaster.annualCeilingDays != null) accrued = Math.min(accrued, Number(leaveMaster.annualCeilingDays));
      } else if (periodic) {
        const joinDate = employee.jobInfos[0]?.joinDate;
        const joinedThisYear = joinDate && joinDate.getUTCFullYear() === year;
        const joinedLater = joinDate && joinDate.getUTCFullYear() > year;
        const startMonth = joinedThisYear ? joinDate.getUTCMonth() + 1 : 1;
        const periods = joinedLater ? 0 : periodsCredited(periodic, throughMonth, startMonth);
        const perYear = periodic === 'MONTHLY' ? 12 : 4;
        const perPeriod = Number(leaveMaster.defaultAnnualDays) / perYear;
        accrued = Math.round(perPeriod * periods * 100) / 100;

        // No carry forward: whatever was not taken in a finished period is gone
        // at that period's end — 1 CL a month with none used does not become 2
        // next month. With carry forward the unused days simply stay in the
        // balance and add to the next period's credit.
        lapsed = 0;
        if (!leaveMaster.carryForwardAllowed && periods > 0) {
          const periodOf = (month: number) => (periodic === 'MONTHLY' ? month : Math.ceil(month / 3));
          const currentPeriod = periodOf(throughMonth);
          const firstPeriod = periodOf(startMonth);
          const taken = await prisma.leaveApplication.findMany({
            where: {
              employeeId: employee.id,
              leaveMasterId: leaveMaster.id,
              status: 'approved',
              fromDate: { gte: new Date(Date.UTC(year, 0, 1)), lt: new Date(Date.UTC(year + 1, 0, 1)) },
            },
            select: { fromDate: true, numberOfDays: true },
          });
          const usedIn = new Map<number, number>();
          for (const app of taken) {
            const p = periodOf(app.fromDate.getUTCMonth() + 1);
            usedIn.set(p, (usedIn.get(p) ?? 0) + Number(app.numberOfDays));
          }
          // A leave taken in a period can only have used that period's credit.
          const monthsPerPeriod = periodic === 'MONTHLY' ? 1 : 3;
          for (let p = firstPeriod; p < currentPeriod; p++) {
            const unused = Math.max(0, perPeriod - (usedIn.get(p) ?? 0));
            lapsed += unused;

            // Paid out in salary only for periods the employee was fully there:
            // not the period they joined in, and not while still on probation.
            if (leaveMaster.isEncashable) {
              const periodStartMonth = (p - 1) * monthsPerPeriod + 1;
              const periodEnd = new Date(Date.UTC(year, periodStartMonth - 1 + monthsPerPeriod, 0));
              const probationEnd = employee.jobInfos[0]?.probationEndDate;
              const inJoinPeriod = joinedThisYear && periodStartMonth <= joinDate.getUTCMonth() + 1;
              const onProbation = probationEnd != null && probationEnd > periodEnd;
              if (!inJoinPeriod && !onProbation) payableLapsedDays += unused;
            }
          }
          lapsed = Math.round(lapsed * 100) / 100;
          if (leaveMaster.maxEncashableDaysPerYear != null) {
            payableLapsedDays = Math.min(payableLapsedDays, Number(leaveMaster.maxEncashableDaysPerYear));
          }
          payableLapsedDays = Math.round(payableLapsedDays * 100) / 100;
        }
      } else if (policyOn) {
        // Joiners: pro-rata / nothing / full, by the Leave Policy joiner rule.
        accrued = joinYearCredit(
          Number(leaveMaster.defaultAnnualDays),
          employee.jobInfos[0]?.joinDate,
          year,
          leaveMaster.midPeriodJoinRule,
          leaveMaster.cutOffDay,
          leaveMaster.roundingRule
        );
      } else {
        accrued = Number(leaveMaster.defaultAnnualDays);
      }

      const openingBalance = carryForwardIn;
      // "Holds at most N days": the credit stops where the balance would pass N.
      if (policyOn && leaveMaster.maxBalanceDays != null) {
        const room = Number(leaveMaster.maxBalanceDays) - (openingBalance - availed + adjusted - lapsed - encashed);
        accrued = Math.max(0, Math.min(accrued, Math.round(room * 100) / 100));
      }
      const closingBalance = openingBalance + accrued - availed + adjusted - lapsed - encashed;

      await prisma.leaveBalance.upsert({
        where: { employeeId_leaveMasterId_year: { employeeId: employee.id, leaveMasterId: leaveMaster.id, year } },
        update: { openingBalance, accrued, carryForwardIn, lapsed, closingBalance },
        create: { employeeId: employee.id, leaveMasterId: leaveMaster.id, year, openingBalance, accrued, carryForwardIn, lapsed, closingBalance },
      });

      if (payableLapsedDays > 0) {
        await queueLapsedLeavePay(companyId, employee.id, leaveMaster.id, year, throughMonth, payableLapsedDays);
      }
      // Year-end pay for last year's days that did not carry: due in the first
      // payroll after December (the payout is keyed to last year, so re-runs add nothing).
      if (yearEndPayDays > 0) {
        await queueLapsedLeavePay(companyId, employee.id, leaveMaster.id, year - 1, 12, yearEndPayDays);
      }
      balancesWritten++;
    }
  }

  return { year, throughMonth, employeesProcessed: employees.length, leaveTypesProcessed: leaveMasters.length, balancesWritten };
}

/**
 * Redoes one employee's credit and lapse for one leave type, for the year of
 * `leaveDate`. A Monthly / Quarterly type without carry forward records each
 * finished period's unused days as lapsed when the credit runs. A leave for a
 * finished period that is approved, cancelled or cut to LOP afterwards must
 * redo that: otherwise the period's credit stays lapsed and the leave eats the
 * current period's credit instead (Suki, 4 Dec 2026: a November CL approved in
 * December took December's CL). Other leave types are left alone. Failures
 * are logged, never thrown — the leave action itself has already committed.
 */
export async function refreshLeaveLapse(employeeId: number, leaveMasterId: number, leaveDate: Date): Promise<void> {
  try {
    const lm = await prisma.leaveMaster.findUnique({
      where: { id: leaveMasterId },
      select: { isActive: true, deletedAt: true, accrualType: true, accrualBasis: true, carryForwardAllowed: true },
    });
    if (!lm || !lm.isActive || lm.deletedAt) return;
    if (lm.accrualType !== 'FIXED_ANNUAL' || (lm.accrualBasis !== 'MONTHLY' && lm.accrualBasis !== 'QUARTERLY')) return;
    if (lm.carryForwardAllowed) return;
    const employee = await prisma.employee.findUnique({ where: { id: employeeId }, select: { companyId: true } });
    if (!employee) return;
    const year = leaveDate.getUTCFullYear();
    await runAnnualLeaveCredit(employee.companyId, year, defaultThroughMonth(year), leaveMasterId, employeeId);
  } catch (err) {
    console.error(`[leave-lapse] refresh for employee ${employeeId}, leave type ${leaveMasterId} failed`, err);
  }
}
