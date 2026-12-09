/**
 * Per-company On-Duty rules (Masters > Attendance Rules > On-Duty).
 * No row, or a database without the table yet = the behaviour before the policy:
 * nothing is checked, location is optional, Start OD needs the check-in.
 */
import { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import type { GeoMode } from './liveOdGeo';

export type OnDutyPolicyValues = {
  geoMode: GeoMode;
  requireLocation: boolean;
  toleranceM: number;
  maxAccuracyM: number;
  startCountsAsCheckIn: boolean;
};

export const DEFAULT_ON_DUTY_POLICY: OnDutyPolicyValues = {
  geoMode: 'OFF',
  requireLocation: false,
  toleranceM: 100,
  maxAccuracyM: 200,
  startCountsAsCheckIn: false,
};

export async function getOnDutyPolicy(companyId: number): Promise<OnDutyPolicyValues> {
  try {
    const row = await prisma.onDutyPolicy.findUnique({ where: { companyId } });
    if (!row || !row.isActive) return { ...DEFAULT_ON_DUTY_POLICY };
    return {
      geoMode: row.geoMode === 'BLOCK' ? 'BLOCK' : row.geoMode === 'FLAG' ? 'FLAG' : 'OFF',
      requireLocation: row.requireLocation,
      toleranceM: row.toleranceM,
      maxAccuracyM: row.maxAccuracyM,
      startCountsAsCheckIn: row.startCountsAsCheckIn,
    };
  } catch (err) {
    // Table not created on this database yet (P2021) — behave as before the policy.
    if (err instanceof Prisma.PrismaClientKnownRequestError && (err.code === 'P2021' || err.code === 'P2022')) return { ...DEFAULT_ON_DUTY_POLICY };
    throw err;
  }
}
