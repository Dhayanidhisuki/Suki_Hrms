/**
 * Monthly summary prices missing-punch days still open by the company's
 * Mis-Punch Policy (default: a full day each, as before).
 * No database — prisma and the helpers are mocked.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LEGACY_DEDUCT_RULE, type DeductRule } from '@/lib/mispunchRules';

const D = (day: number) => new Date(Date.UTC(2026, 9, day));
type Row = { date: Date; status: string; inTime: Date | null; outTime: Date | null; isWeeklyOffWorked: boolean; isHolidayWorked: boolean; leaveApplicationId: null; lateMinutes: number; earlyOutMinutes: number; otApprovalStatus: null };
const day = (d: number, status: string, extra: Partial<Row> = {}): Row => ({
  date: D(d), status, inTime: D(d), outTime: status === 'MissingPunch' ? null : D(d), isWeeklyOffWorked: false, isHolidayWorked: false,
  leaveApplicationId: null, lateMinutes: 0, earlyOutMinutes: 0, otApprovalStatus: null, ...extra,
});

const s = vi.hoisted(() => ({ rows: [] as unknown[], rule: null as unknown, upserted: null as null | Record<string, unknown> }));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    dailyAttendance: { findMany: async () => s.rows },
    permissionRequest: { findMany: async () => [] },
    leaveApplication: { findMany: async () => [] },
    employee: { findUnique: async () => ({ companyId: 1, jobInfos: [{ joinDate: D(1) }], exitInterview: null }) },
    monthlyAttendanceSummary: { upsert: async (a: { update: Record<string, unknown> }) => { s.upserted = a.update; return {}; } },
  },
}));
vi.mock('@/lib/salaryCycleDb', () => ({ cycleRuleForEmployee: async () => null }));
vi.mock('@/lib/attendanceFreeze', () => ({ getAttendanceLock: async () => null, checkMonthNotFrozen: async () => null }));
vi.mock('@/lib/permissionPolicy', () => ({ getFreeHoursPerMonthForEmployee: async () => 2 }));
vi.mock('@/lib/mispunchPolicy', () => ({ getMispunchPolicy: async () => ({ deduct: s.rule }) }));
vi.mock('@/lib/weeklyOff', () => ({
  isWeeklyOffForEmployee: async () => false,
  isHolidayOrYearlyLeave: async (_c: number, d: Date) => d.getUTCDate() === 2,
  buildWeeklyOffResolver: async () => ({ isWeeklyOff: (_e: number, d: Date) => d.getUTCDay() === 0 }),
}));
vi.mock('@/lib/attendanceHistory', () => ({ upsertDailyAttendanceWithHistory: async () => undefined, isProtectedFromDeviceOverwrite: () => false, recordLeaveConflict: async () => undefined }));
vi.mock('@/lib/ess/notifyRequest', () => ({ notifyLeaveConflict: async () => undefined }));
vi.mock('@/lib/attendanceMerge', () => ({ appMergeEnabled: () => false, recordSourceContribution: async () => undefined, reconcileAttendanceDay: async () => undefined }));

const { refreshMonthlySummary } = await import('@/lib/biometricConversion');

/** 31 days: 27 present + the given extra rows replacing days. */
function month(extra: Row[]): Row[] {
  const byDay = new Map(extra.map((r) => [r.date.getUTCDate(), r]));
  return Array.from({ length: 31 }, (_, i) => byDay.get(i + 1) ?? day(i + 1, 'Present'));
}

async function run(rule: DeductRule, extra: Row[]) {
  s.rule = rule;
  s.rows = month(extra);
  s.upserted = null;
  await refreshMonthlySummary(5, 2026, 10);
  return s.upserted as unknown as { payableDays: number; absentDays: number; mispunchDeductionDays: number };
}

// 13 Oct (Tue), 14 Oct (Wed), 15 Oct (Thu) open missing punches; 11 Oct is a Sunday.
const threeMp = [day(13, 'MissingPunch'), day(14, 'MissingPunch'), day(15, 'MissingPunch')];

describe('open missing punches in the monthly summary', () => {
  beforeEach(() => { s.upserted = null; });

  it('default rule keeps the old result: 3 MP = 3 unpaid days', async () => {
    const u = await run(LEGACY_DEDUCT_RULE, threeMp);
    expect(u).toMatchObject({ mispunchDeductionDays: 3, absentDays: 3, payableDays: 28 });
  });

  it('0.5 day each: 3 MP = 1.5 days', async () => {
    const u = await run({ ...LEGACY_DEDUCT_RULE, days: 0.5 }, threeMp);
    expect(u).toMatchObject({ mispunchDeductionDays: 1.5, payableDays: 29.5 });
  });

  it('every 3 MP = 0.5 day', async () => {
    const u = await run({ ...LEGACY_DEDUCT_RULE, mode: 'GROUP', days: 0.5, groupSize: 3 }, threeMp);
    expect(u).toMatchObject({ mispunchDeductionDays: 0.5, payableDays: 30.5 });
  });

  it('MP on a Sunday / holiday stays paid only when the policy says so', async () => {
    const offDays = [day(11, 'MissingPunch'), day(2, 'MissingPunch'), day(13, 'MissingPunch')];
    expect((await run(LEGACY_DEDUCT_RULE, offDays)).mispunchDeductionDays).toBe(3);
    expect(await run({ ...LEGACY_DEDUCT_RULE, offDayPaid: true }, offDays)).toMatchObject({ mispunchDeductionDays: 1, payableDays: 30 });
  });

  it('a real absent day still costs a full day next to the MP rule', async () => {
    const u = await run({ ...LEGACY_DEDUCT_RULE, days: 0.5 }, [...threeMp, day(20, 'Absent', { inTime: null, outTime: null })]);
    expect(u).toMatchObject({ mispunchDeductionDays: 1.5, absentDays: 2.5, payableDays: 28.5 });
  });
});
