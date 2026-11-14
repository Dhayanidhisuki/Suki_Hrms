import { prisma } from '@/lib/prisma';

/**
 * The days on which payroll actually PAYS overtime — the same selection as
 * computeEmployeeOtForMonth (src/lib/payroll/otCalculation.ts):
 *  - status Present / HalfDay / OnDuty,
 *  - otMinutesApproved > 0, approved, settled as OT (not COMP_OFF / pending),
 *  - and, for an employee who is not OT-eligible (JobInfo.overtimeAllowed),
 *    only days HR approved converting from comp-off to OT.
 *
 * Reports that grid OT by day (OT Justification, OT Comparison) used every
 * approved minute regardless of these rules, so one month showed 17.5 h on
 * the grid against 3.5 h paid. Use this set so the grids count paid OT only.
 *
 * Returns keys `${employeeId}|YYYY-MM-DD`.
 */
export async function loadPaidOtDayKeys(
  employeeIds: number[],
  monthStart: Date,
  monthEndExclusive: Date,
): Promise<Set<string>> {
  if (employeeIds.length === 0) return new Set();
  const [jobs, conversions, days] = await Promise.all([
    prisma.jobInfo.findMany({
      where: { employeeId: { in: employeeIds }, effectiveTo: null },
      select: { employeeId: true, overtimeAllowed: true },
    }),
    prisma.otConversionRequest.findMany({
      where: {
        employeeId: { in: employeeIds },
        direction: 'COMPOFF_TO_OT',
        status: 'approved',
        workedDate: { gte: monthStart, lt: monthEndExclusive },
      },
      select: { employeeId: true, workedDate: true },
    }),
    prisma.dailyAttendance.findMany({
      where: {
        employeeId: { in: employeeIds },
        date: { gte: monthStart, lt: monthEndExclusive },
        status: { in: ['Present', 'HalfDay', 'OnDuty'] },
        otMinutesApproved: { gt: 0 },
        otApprovalStatus: 'approved',
        otSettlementType: 'OT',
      },
      select: { employeeId: true, date: true },
    }),
  ]);
  const eligible = new Set(jobs.filter((j) => j.overtimeAllowed).map((j) => j.employeeId));
  const converted = new Set(conversions.map((c) => `${c.employeeId}|${c.workedDate.toISOString().slice(0, 10)}`));
  const keys = new Set<string>();
  for (const d of days) {
    const key = `${d.employeeId}|${d.date.toISOString().slice(0, 10)}`;
    if (eligible.has(d.employeeId) || converted.has(key)) keys.add(key);
  }
  return keys;
}
