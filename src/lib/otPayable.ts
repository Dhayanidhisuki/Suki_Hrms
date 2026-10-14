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
  /** The computed OT Pay for the day — what the queue starts with. */
  payable: number;
  /** The master's round-off slab (1 when the plan has none): edits move in steps of this. */
  step: number;
  /** Most that may be approved: worked time in whole slabs, within the daily cap (never below `payable`). */
  max: number;
}

export function otPayLimits(workedMinutes: number, plan: OtPlanLite | null, shiftEndTime?: string | null): OtPayLimits {
  const payable = otPayMinutes(workedMinutes, plan, shiftEndTime);
  const step = plan?.roundingSlabMinutes && plan.roundingSlabMinutes > 0 ? plan.roundingSlabMinutes : 1;
  const cap = plan?.maxOtHoursPerDay ? plan.maxOtHoursPerDay * 60 : Infinity;
  const max = Math.max(payable, Math.min(Math.floor(workedMinutes / step) * step, cap));
  return { payable, step, max };
}

/** An edited OT Pay is valid when it is a whole number of slabs (or the computed figure itself) within the limit. */
export function isValidOtPayEdit(minutes: number, limits: OtPayLimits): boolean {
  return Number.isInteger(minutes) && minutes >= 0 && minutes <= limits.max && (minutes % limits.step === 0 || minutes === limits.payable);
}

/** OT Pay minutes for a day: `workedMinutes` is the raw OT, `shiftEndTime` the day's shift end ("HH:mm"). */
export function otPayMinutes(workedMinutes: number, plan: OtPlanLite | null, shiftEndTime?: string | null): number {
  return computeOtPayableMinutes(workedMinutes, plan, shiftEndTime ? parseShiftTime(shiftEndTime) : undefined);
}
