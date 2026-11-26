/**
 * How far back a mis-punch (punch correction — biometric, app or HRMS) request
 * can be dated, how many an employee may file in a month (one shared count for
 * missing-punch and wrong-time requests), and what an open missing punch costs
 * at finalise.
 *
 * Same reasoning as permissionPolicy.ts: several call sites (the ESS submit
 * form, the API's own guard, the approval screens, the monthly summary) need
 * the same numbers, so they all read through here instead of carrying their
 * own defaults.
 */

import { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { LEGACY_DEDUCT_RULE, type DeductRule, type LimitRule } from './mispunchRules';

/** Used only when a company has no MispunchPolicy row of its own. */
export const DEFAULT_MAX_BACKDATE_DAYS = 60;
export const DEFAULT_MAX_REQUESTS_PER_MONTH = 15;

export interface MispunchPolicyValues extends LimitRule {
  maxBackdateDays: number;
  deduct: DeductRule;
}

const DEFAULT_LIMITS: LimitRule = {
  maxRequestsPerMonth: DEFAULT_MAX_REQUESTS_PER_MONTH,
  countMissingPunch: true,
  countWrongTime: true,
  countRejected: false,
};

export async function getMispunchPolicy(companyId: number): Promise<MispunchPolicyValues> {
  let policy: Awaited<ReturnType<typeof readFull>> | null = null;
  try {
    policy = await readFull(companyId);
  } catch (err) {
    // Database without the 2026-11-26 columns yet: old limit, old deduction rule.
    if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2022')) throw err;
    const old = await prisma.mispunchPolicy.findUnique({ where: { companyId }, select: { maxBackdateDays: true, maxRequestsPerMonth: true } });
    return {
      ...DEFAULT_LIMITS,
      maxBackdateDays: old?.maxBackdateDays ?? DEFAULT_MAX_BACKDATE_DAYS,
      maxRequestsPerMonth: old?.maxRequestsPerMonth ?? DEFAULT_MAX_REQUESTS_PER_MONTH,
      deduct: LEGACY_DEDUCT_RULE,
    };
  }
  if (!policy) return { ...DEFAULT_LIMITS, maxBackdateDays: DEFAULT_MAX_BACKDATE_DAYS, deduct: LEGACY_DEDUCT_RULE };
  return {
    maxBackdateDays: policy.maxBackdateDays,
    maxRequestsPerMonth: policy.maxRequestsPerMonth,
    countMissingPunch: policy.countMissingPunch,
    countWrongTime: policy.countWrongTime,
    countRejected: policy.countRejected,
    deduct: {
      mode: policy.mpDeductMode === 'GROUP' ? 'GROUP' : 'DAY',
      days: Number(policy.mpDeductDays),
      groupSize: Math.max(1, policy.mpGroupSize),
      freeDays: Math.max(0, policy.mpFreeDays),
      offDayPaid: policy.mpOffDayPaid,
    },
  };
}

function readFull(companyId: number) {
  return prisma.mispunchPolicy.findUnique({
    where: { companyId },
    select: {
      maxBackdateDays: true,
      maxRequestsPerMonth: true,
      countMissingPunch: true,
      countWrongTime: true,
      countRejected: true,
      mpDeductMode: true,
      mpDeductDays: true,
      mpGroupSize: true,
      mpFreeDays: true,
      mpOffDayPaid: true,
    },
  });
}
