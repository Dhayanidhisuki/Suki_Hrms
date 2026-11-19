/**
 * The attendance-mail additions of 2026-11-19 (AttendanceMailExtra):
 *   - a second daily time for the employee mail and the HR summary;
 *   - rotational-shift employees mailed N minutes after punch in and out.
 *
 * Kept apart from AttendanceMailSchedule so a database without migration
 * 20261119120000_attendance_mail_extra still sends the existing mails:
 * a missing table reads as the defaults below (everything off).
 */

import { prisma } from '@/lib/prisma';

/** Prisma P2021: the table isn't in this database yet. */
const isTableMissing = (err: unknown) => (err as { code?: string })?.code === 'P2021';

export const EXTRA_DEFAULTS = {
  employeeDailyTime2: null as string | null,
  hrDailyTime2: null as string | null,
  rotationalPunchEnabled: false,
  rotationalPunchInMinutes: 15,
  rotationalPunchOutMinutes: 15,
};

export type MailExtra = typeof EXTRA_DEFAULTS & { tableMissing: boolean };

export async function loadExtra(companyId: number): Promise<MailExtra> {
  try {
    const row = await prisma.attendanceMailExtra.findUnique({ where: { companyId } });
    return {
      employeeDailyTime2: row?.employeeDailyTime2 ?? null,
      hrDailyTime2: row?.hrDailyTime2 ?? null,
      rotationalPunchEnabled: row?.rotationalPunchEnabled ?? false,
      rotationalPunchInMinutes: row?.rotationalPunchInMinutes ?? 15,
      rotationalPunchOutMinutes: row?.rotationalPunchOutMinutes ?? 15,
      tableMissing: false,
    };
  } catch (err) {
    if (isTableMissing(err)) return { ...EXTRA_DEFAULTS, tableMissing: true };
    throw err;
  }
}

/** Every company's additions, keyed by company; empty when the table is missing. */
export async function loadAllExtras(): Promise<Map<number, MailExtra>> {
  try {
    const rows = await prisma.attendanceMailExtra.findMany();
    return new Map(rows.map((r) => [r.companyId, {
      employeeDailyTime2: r.employeeDailyTime2,
      hrDailyTime2: r.hrDailyTime2,
      rotationalPunchEnabled: r.rotationalPunchEnabled,
      rotationalPunchInMinutes: r.rotationalPunchInMinutes,
      rotationalPunchOutMinutes: r.rotationalPunchOutMinutes,
      tableMissing: false,
    }]));
  } catch (err) {
    if (isTableMissing(err)) return new Map();
    throw err;
  }
}

/** Slot 2 of a daily mail is logged under "<date>#2" so it is claimed separately from slot 1. */
export const runKeyFor = (date: string, slot: 1 | 2) => (slot === 2 ? `${date}#2` : date);
