/**
 * LOM by late / early counts for one employee's salary cycle (Masters > LOM
 * Configuration, "Number of times late / early"). Like LOM by minutes, only
 * APPROVED days count (Approvals > LOM): each approved day is a late-in, an
 * early-out or both, and the company's rule (lomCounts.ts) turns the month's
 * counts into days of salary. Used by payroll and the payslip.
 */

import type { LomConfig } from '@prisma/client';
import { prisma } from './prisma';
import { earlyInCreditMinutes, lomDayParts } from './attendanceCalc';
import { countLomDays, lomDaysFromCounts, type LomCountMethod, type LomCountRule } from './lomCounts';
import { excusedMinutesFor, getApprovedPermissionMinutes, permissionWindowsFor } from './permissionExcuse';

export function lomCountRule(cfg: LomConfig): LomCountRule {
  return {
    countMethod: cfg.countMethod as LomCountMethod,
    countsPerStep: cfg.countsPerStep,
    earlyCountsPerStep: cfg.earlyCountsPerStep,
    daysPerStep: Number(cfg.daysPerStep),
    repeatSteps: cfg.repeatSteps,
    maxDaysPerMonth: cfg.maxDaysPerMonth == null ? null : Number(cfg.maxDaysPerMonth),
  };
}

/** Days of salary the cycle's approved late-ins / early-outs cost under the company's count rule. */
export async function lomDaysByCounts(
  employeeId: number,
  cycle: { start: Date; endExclusive: Date },
  cfg: LomConfig
): Promise<number> {
  const days = await prisma.dailyAttendance.findMany({
    where: {
      employeeId,
      date: { gte: cycle.start, lt: cycle.endExclusive },
      lomApprovalStatus: 'approved',
      lomApprovedMinutes: { gt: 0 },
    },
    select: {
      date: true,
      inTime: true,
      lateMinutes: true,
      earlyOutMinutes: true,
      workingMinutes: true,
      shiftMaster: { select: { startTime: true, endTime: true, graceMinutes: true } },
    },
  });
  if (days.length === 0) return 0;
  const permission = await getApprovedPermissionMinutes([employeeId], cycle.start, cycle.endExclusive);
  const lite = { graceMinutesExempt: cfg.graceMinutesExempt, dailyLomCap: cfg.dailyLomCap };
  const parts = days.map((d) => {
    const p = lomDayParts(
      Number(d.lateMinutes ?? 0),
      Number(d.earlyOutMinutes ?? 0),
      d.shiftMaster,
      lite,
      excusedMinutesFor(permission, employeeId, d.date),
      d.workingMinutes,
      permissionWindowsFor(permission, employeeId, d.date)
    );
    // Approving credits an early arrival against the early-out.
    const early = Math.max(0, p.early - earlyInCreditMinutes(d.inTime, Number(d.earlyOutMinutes ?? 0), d.shiftMaster));
    // Approved with minutes the approver set by hand: still one count.
    return p.late > 0 || early > 0 ? { late: p.late, early } : { late: 1, early: 0 };
  });
  return lomDaysFromCounts(countLomDays(parts), lomCountRule(cfg)).days;
}
