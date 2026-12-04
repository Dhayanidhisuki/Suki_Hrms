import { describe, it, expect, vi, beforeEach } from 'vitest';

// The final leave approval with the database and side effects stubbed: only
// which statuses may flip to approved is under test (2026-11-29 — a chain whose
// last step is the Reporting Manager leaves the leave at pending_manager).
const calls = vi.hoisted(() => ({
  where: [] as unknown[],
  flipCount: 1,
  written: [] as { date: Date; status?: string; leaveDayKind?: string }[],
  balance: [] as unknown[],
}));

vi.mock('@/lib/prisma', () => {
  const tx = {
    leaveApplication: {
      updateMany: async ({ where }: { where: unknown }) => {
        calls.where.push(where);
        return { count: calls.flipCount };
      },
    },
    leaveBalance: { upsert: async (args: unknown) => calls.balance.push(args) },
    dailyAttendance: { findUnique: async () => null },
  };
  return { prisma: { ...tx, $transaction: async (fn: (t: typeof tx) => unknown) => fn(tx) } };
});
vi.mock('@/lib/attendanceHistory', () => ({
  upsertDailyAttendanceWithHistory: async (_tx: unknown, _e: number, date: Date, data: { status?: string; leaveDayKind?: string }) => {
    calls.written.push({ date, status: data.status, leaveDayKind: data.leaveDayKind });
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
