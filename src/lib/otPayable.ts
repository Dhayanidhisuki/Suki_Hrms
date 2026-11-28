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

export interface OtPayLimits {
  /** The computed OT Pay for the day (master threshold / slab / cap) — what the queue starts with. */
  payable: number;
  /**
   * Most that may be approved: the OT actually worked (any whole number of minutes up to it) — except
   * after a late check-out, where there is no real punch behind it and the plan's daily cap holds.
   */
  max: number;
}

export function otPayLimits(workedMinutes: number, plan: OtPlanLite | null, shiftEndTime?: string | null, outSourceRef?: string | null): OtPayLimits {
  const payable = otPayMinutes(workedMinutes, plan, shiftEndTime);
  // 'late-checkout:…' is set by the web check-out the next day (src/lib/lateCheckout.ts).
  const cap = outSourceRef?.startsWith('late-checkout') && plan?.maxOtHoursPerDay ? plan.maxOtHoursPerDay * 60 : null;
  return { payable, max: Math.max(payable, cap === null ? workedMinutes : Math.min(workedMinutes, cap)) };
}

/** An edited OT Pay is valid when it is a whole number of minutes from 0 up to the OT worked — no slab. */
export function isValidOtPayEdit(minutes: number, limits: OtPayLimits): boolean {
  return Number.isInteger(minutes) && minutes >= 0 && minutes <= limits.max;
}

/** OT Pay minutes for a day: `workedMinutes` is the raw OT, `shiftEndTime` the day's shift end ("HH:mm"). */
export function otPayMinutes(workedMinutes: number, plan: OtPlanLite | null, shiftEndTime?: string | null): number {
  return computeOtPayableMinutes(workedMinutes, plan, shiftEndTime ? parseShiftTime(shiftEndTime) : undefined);
}
