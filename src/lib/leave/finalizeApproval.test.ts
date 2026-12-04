import { describe, it, expect, vi, beforeEach } from 'vitest';

// The final leave approval with the database and side effects stubbed: only
// which statuses may flip to approved is under test (2026-11-29 — a chain whose
// last step is the Reporting Manager leaves the leave at pending_manager).
const calls = vi.hoisted(() => ({
  where: [] as unknown[],
  flipCount: 1,
  written: [] as { date: Date; status?: string; leaveDayKind?: string; leaveApplicationId?: number; remarks?: string }[],
  balance: [] as unknown[],
  partner: null as null | { id: number; status: string; leaveMasterId: number; isHalfDay: boolean; fromDate: Date; toDate: Date; leaveMaster: { code: string; isPaid: boolean } },
  appUpdates: [] as { id: number; data: Record<string, unknown> }[],
}));

vi.mock('@/lib/prisma', () => {
  const tx = {
    leaveApplication: {
      updateMany: async ({ where }: { where: unknown }) => {
        calls.where.push(where);
        return { count: calls.flipCount };
      },
      findUnique: async ({ where }: { where: { id: number } }) => (calls.partner && where.id === calls.partner.id ? calls.partner : { reason: 'Fever' }),
      update: async ({ where, data }: { where: { id: number }; data: Record<string, unknown> }) => calls.appUpdates.push({ id: where.id, data }),
    },
    leaveBalance: { upsert: async (args: unknown) => calls.balance.push(args) },
    dailyAttendance: { findUnique: async () => null },
  };
  return { prisma: { ...tx, $transaction: async (fn: (t: typeof tx) => unknown) => fn(tx) } };
});
vi.mock('@/lib/attendanceHistory', () => ({
  upsertDailyAttendanceWithHistory: async (_tx: unknown, _e: number, date: Date, data: { status?: string; leaveDayKind?: string; leaveApplicationId?: number; remarks?: string }) => {
    calls.written.push({ date, status: data.status, leaveDayKind: data.leaveDayKind, leaveApplicationId: data.leaveApplicationId, remarks: data.remarks });
    return {};
  },
}));
vi.mock('@/lib/biometricConversion', () => ({ refreshSummariesForCalendarMonth: async () => {} }));
vi.mock('@/lib/compOffTransactions', () => ({ debitCompOff: async () => {} }));
vi.mock('@/lib/attendanceFreeze', () => ({ getAttendanceLockInRange: async () => null }));
vi.mock('@/lib/leave/splitToLop', () => ({ settleShortBalanceAsLop: async () => {} }));
vi.mock('@/lib/leave/sandwich', () => ({ applyNeighbourSandwich: async () => {} }));

import { commitLeaveApproval, LeaveApprovalError, type LeaveApprovalTarget } from './finalizeApproval';
import type { LeavePlan } from './leaveDays';

const day = new Date('2026-12-04T00:00:00Z');
const target: LeaveApprovalTarget = {
  id: 7, companyId: 1, employeeId: 11, leaveMasterId: 1, fromDate: day, toDate: day, numberOfDays: 1,
  isHalfDay: false, leaveCode: 'CL', isPaid: true, countSandwichedNonWorking: false,
};
const plan: LeavePlan = {
  dates: [{ date: day, kind: 'LEAVE' }], count: 1, calendarDays: 1, nonWorkingCounted: 0,
  skippedDates: [], punchedDates: [], workedFullDayDates: [], linkedDates: [],
};

describe('commitLeaveApproval — which pending leave may be approved', () => {
  beforeEach(() => {
    calls.where = [];
    calls.flipCount = 1;
  });

  it('approves a leave at either pending step (a chain may end at the Reporting Manager)', async () => {
    await commitLeaveApproval(target, plan, 5);
    expect(calls.where[0]).toEqual({ id: 7, status: { in: ['pending_manager', 'pending_hr'] } });
  });

  it('still refuses a leave that was already decided', async () => {
    calls.flipCount = 0;
    await expect(commitLeaveApproval(target, plan, 5)).rejects.toBeInstanceOf(LeaveApprovalError);
  });
});

describe('commitLeaveApproval — company sandwich rule ALWAYS_LOP', () => {
  beforeEach(() => {
    calls.flipCount = 1;
    calls.written = [];
    calls.balance = [];
  });

  it('CL Sat–Mon: Sat and Mon are CL, the Sunday between is written as LOP; CL uses 2 days', async () => {
    const sat = new Date('2026-12-05T00:00:00Z');
    const sun = new Date('2026-12-06T00:00:00Z');
    const mon = new Date('2026-12-07T00:00:00Z');
    const clPlan: LeavePlan = {
      dates: [{ date: sat, kind: 'LEAVE' }, { date: sun, kind: 'SANDWICH' }, { date: mon, kind: 'LEAVE' }],
      count: 2, sandwichAsLop: true, calendarDays: 3, nonWorkingCounted: 1,
      skippedDates: [], punchedDates: [], workedFullDayDates: [], linkedDates: [],
    };
    await commitLeaveApproval({ ...target, fromDate: sat, toDate: mon, numberOfDays: 2 }, clPlan, 5);
    expect(calls.written.map((w) => [w.leaveDayKind, w.status])).toEqual([
      ['LEAVE', 'Leave'],
      ['SANDWICH', 'LOP'],
      ['LEAVE', 'Leave'],
    ]);
    expect(calls.balance[0]).toMatchObject({ update: { availed: { increment: 2 }, closingBalance: { decrement: 2 } } });
  });
});

describe('commitLeaveApproval — approver half day and the remaining half (2026-12-04)', () => {
  beforeEach(() => {
    calls.flipCount = 1;
    calls.written = [];
    calls.balance = [];
    calls.appUpdates = [];
    calls.partner = null;
  });

  const halfPlan = (extra: Partial<LeavePlan> = {}): LeavePlan => ({
    dates: [{ date: day, kind: 'HALF', half: 'FIRST' }], count: 0.5, calendarDays: 1, nonWorkingCounted: 0,
    skippedDates: [], punchedDates: [], workedFullDayDates: [], linkedDates: [], ...extra,
  });

  it('a halved day is written as HalfDay and names the half', async () => {
    await commitLeaveApproval({ ...target, isHalfDay: true, numberOfDays: 0.5 }, halfPlan(), 5);
    expect(calls.written).toEqual([expect.objectContaining({ status: 'HalfDay', leaveDayKind: 'HALF', remarks: 'Half-day Leave #7 (CL) (1st half)' })]);
    expect(calls.balance[0]).toMatchObject({ update: { availed: { increment: 0.5 } } });
  });

  it('claiming the other half: the day becomes a full leave of the first leave, which grows to 1 day', async () => {
    calls.partner = { id: 3, status: 'approved', leaveMasterId: 1, isHalfDay: true, fromDate: day, toDate: day, leaveMaster: { code: 'CL', isPaid: true } };
    const plan = halfPlan({ dates: [{ date: day, kind: 'HALF' }], halfPartner: { date: day, leaveApplicationId: 3 } });
    await commitLeaveApproval({ ...target, isHalfDay: true, numberOfDays: 0.5 }, plan, 5);
    expect(calls.written).toEqual([expect.objectContaining({ status: 'Leave', leaveDayKind: 'LEAVE', leaveApplicationId: 3 })]);
    expect(calls.appUpdates).toEqual([
      { id: 3, data: { numberOfDays: { increment: 0.5 }, isHalfDay: false } },
      { id: 7, data: { numberOfDays: 0, reason: 'Other half of leave #3 — added to it · Fever' } },
    ]);
    // The ledger still moves by the half claimed now.
    expect(calls.balance[0]).toMatchObject({ update: { availed: { increment: 0.5 } } });
  });

  it('the remaining half must be the same type', async () => {
    calls.partner = { id: 3, status: 'approved', leaveMasterId: 99, isHalfDay: true, fromDate: day, toDate: day, leaveMaster: { code: 'EL', isPaid: true } };
    const plan = halfPlan({ dates: [{ date: day, kind: 'HALF' }], halfPartner: { date: day, leaveApplicationId: 3 } });
    await expect(commitLeaveApproval({ ...target, isHalfDay: true, numberOfDays: 0.5 }, plan, 5)).rejects.toThrow(/must be the same type/);
  });
});

describe('checkPlan — claiming the other half', () => {
  it('refuses when the day has punches (the other half was worked)', async () => {
    const { checkPlan } = await import('./finalizeApproval');
    const block = checkPlan({ ...target, isHalfDay: true }, {
      ...plan, dates: [{ date: day, kind: 'HALF' }], count: 0.5, punchedDates: [day], halfPartner: { date: day, leaveApplicationId: 3 },
    });
    expect(block?.reason).toBe('WORKED_DAY');
  });
});
