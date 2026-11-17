/**
 * Daily Attendance Sources filter (2026-11-17): where each employee is
 * EXPECTED to punch, and where today's punch actually came from.
 *
 * This line has no per-device site lists, so the expected source comes from
 * the employee's own recent attendance: anyone whose days were written by
 * the biometric feed in the last 30 days counts as a device user; everyone
 * else is expected on the HRMS app / web. Grouping by the expected source —
 * not only by the punches that arrived — is what shows whose data is
 * missing: an employee with no punch today still belongs to a group.
 */

import { prisma } from '@/lib/prisma';

export type SourceGroup = 'Matrix' | 'eSSL' | 'Biometric' | 'App/Web';
export type SourceTag = 'Biometric' | 'App' | 'Web' | 'Manual';

const LOOKBACK_DAYS = 30;

/** DailyAttendance.source ('biometric', 'app', 'hrms', 'manual' or a '+' mix) → display tags. */
export function sourceTags(source: string | null | undefined): SourceTag[] {
  const tags = (source || 'biometric')
    .toLowerCase()
    .split('+')
    .map((part): SourceTag => {
      switch (part.trim()) {
        case 'biometric':
          return 'Biometric';
        case 'app':
          return 'App';
        case 'hrms':
        case 'web':
          return 'Web';
        default:
          return 'Manual';
      }
    });
  return [...new Set(tags)];
}

/** Pure: a device user if any recent day came from the biometric feed. */
export function sourceGroupFor(usedDeviceRecently: boolean): SourceGroup {
  return usedDeviceRecently ? 'Biometric' : 'App/Web';
}

export interface SourceResolver {
  /** Where the employee is expected to punch. */
  groupOf(employeeId: number): SourceGroup;
}

/** One query: who had a biometric-fed day in the 30 days up to `date`. */
export async function sourceResolver(companyId: number, date: Date): Promise<SourceResolver> {
  const from = new Date(date.getTime() - LOOKBACK_DAYS * 24 * 60 * 60 * 1000);
  const rows = await prisma.dailyAttendance.findMany({
    where: { employee: { companyId }, date: { gte: from, lte: date }, source: { contains: 'biometric' } },
    select: { employeeId: true },
    distinct: ['employeeId'],
  });
  const deviceUsers = new Set(rows.map((r) => r.employeeId));
  return { groupOf: (id) => sourceGroupFor(deviceUsers.has(id)) };
}
