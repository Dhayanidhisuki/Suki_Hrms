/**
 * OT Pay minutes — the minutes of a day's overtime that are actually payable
 * after the OT plan's threshold, rounding slab and daily cap. The attendance
 * screens call this OT Pay (min); OT Raw (min) is the unrounded worked time.
 *
 * Only OT Pay goes to the OT approval queue and, once approved, into the
 * monthly attendance totals and payroll. One implementation, shared by the
 * daily screen, the OT approval API and the monthly summary.
 */

import { prisma } from './prisma';
import { computeOtPayableMinutes, parseShiftTime } from './attendanceCalc';

export interface OtPlanLite {
  applicableAfterMinutes: number;
  maxOtHoursPerDay: number | null;
  roundingSlabMinutes: number | null;
}

/** The active OT plan, in the shape computeOtPayableMinutes takes (null = no plan). */
export async function loadOtPlanLite(): Promise<OtPlanLite | null> {
  const plan = await prisma.oTPlan.findFirst({ where: { isActive: true, deletedAt: null } });
  return plan
    ? {
        applicableAfterMinutes: plan.applicableAfterMinutes,
        maxOtHoursPerDay: plan.maxOtHoursPerDay,
        roundingSlabMinutes: plan.roundingSlabMinutes,
      }
    : null;
}

/** OT Pay minutes for a day: `workedMinutes` is the raw OT, `shiftEndTime` the day's shift end ("HH:mm"). */
export function otPayMinutes(workedMinutes: number, plan: OtPlanLite | null, shiftEndTime?: string | null): number {
  return computeOtPayableMinutes(workedMinutes, plan, shiftEndTime ? parseShiftTime(shiftEndTime) : undefined);
}
