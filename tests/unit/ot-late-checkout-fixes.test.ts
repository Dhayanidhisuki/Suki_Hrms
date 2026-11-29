/**
 * Late check-out fixes and employee OT requests on the approval flow. No database: prisma is faked.
 *   - the daily cap holds for a late check-out (normal OT is unchanged);
 *   - a rejected / partly approved late check-out closes at shift end (+ approved minutes);
 *   - a shift that ended before the check-in is never offered for check-out;
 *   - OT requests follow Masters > Approval Chain and the last approver may approve fewer minutes.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const state = vi.hoisted(() => ({
  chain: [] as unknown[],
  claim: {} as Record<string, unknown>,
  claimWrites: [] as Record<string, unknown>[],
  dayWrites: [] as Record<string, unknown>[],
  sourceWrites: [] as unknown[],
  sourceRows: [] as unknown[],
}));

vi.mock('@/lib/prisma', () => {
  const prisma: Record<string, unknown> = {
    approvalChainConfig: { findMany: async () => state.chain },
    employee: { findUnique: async () => ({ reportingManagerId: 50, companyId: 1, userId: 900 }) },
    oTRequest: {
      findUnique: async () => state.claim,
      findFirst: async () => state.claim,
      findUniqueOrThrow: async () => state.claim,
      findMany: async () => [state.claim],
      updateMany: async ({ data }: { data: Record<string, unknown> }) => {
        Object.assign(state.claim, data);
        return { count: 1 };
      },
      update: async ({ data }: { data: Record<string, unknown> }) => {
        state.claimWrites.push(data);
        Object.assign(state.claim, data);
        return state.claim;
      },
    },
    jobInfo: { findFirst: async () => ({ overtimeAllowed: true }) },
    dailyAttendance: { findUnique: async () => null, findMany: async () => [] },
    attendanceSourceDay: {
      findMany: async () => state.sourceRows,
      updateMany: async (args: unknown) => {
        state.sourceWrites.push(args);
        return { count: 1 };
      },
    },
    mispunchCorrection: { findFirst: async () => null },
    // Approver changes (2026-11-29): no earlier proposals in these cases.
    approvalEdit: { findFirst: async () => null, findMany: async () => [], createMany: async () => ({ count: 0 }) },
  };
  prisma.$transaction = async (fn: (tx: unknown) => unknown) => fn(prisma);
  return { prisma };
});
vi.mock('@/lib/companyScope', () => ({ getCompanyId: () => ({ companyId: 1 }), findEmployeeInCompany: async () => ({ id: 11 }) }));
vi.mock('@/lib/selfApproval', () => ({ refuseSelfApproval: async () => null }));
vi.mock('@/lib/adminApproval', () => ({ isAdminRequest: () => false }));
vi.mock('@/lib/reportingManager', () => ({
  resolveOwnEmployeeId: async () => 50,
  isReportingManagerOf: async () => true,
  isManagerOfAnyLevel: async () => true,
}));
vi.mock('@/lib/rbac-employee', () => ({ checkSpecificPermission: async () => null }));
vi.mock('@/lib/attendanceFreeze', () => ({ checkMonthNotFrozen: async () => null }));
vi.mock('@/lib/weeklyOff', () => ({ isWeeklyOffForEmployee: async () => false, isHolidayOrYearlyLeave: async () => false }));
vi.mock('@/lib/attendanceHistory', () => ({
  upsertDailyAttendanceWithHistory: async (_db: unknown, _e: number, _d: Date, values: Record<string, unknown>) => {
    state.dayWrites.push(values);
  },
}));
// The employee's shift: 6:00 AM to 2:00 PM.
vi.mock('@/lib/biometricConversion', () => ({
  refreshSummaryForDate: async () => {},
  resolveEmployeeShiftConfig: async () => ({}),
  resolveDailyShiftWithOverride: async () => ({ startMinutes: 360, endMinutes: 840, standardMinutes: 480 }),
}));
vi.mock('@/lib/ess/notifyRequest', () => ({ notifyEssRequest: async () => {}, formatPeriod: () => '' }));

import { otPayLimits } from '@/lib/otPayable';
import { applyLateCheckoutDecision } from '@/lib/lateCheckoutDecision';
import { findOpenDay } from '@/lib/lateCheckout';
import { POST as approveClaim } from '@/app/api/workforce/ot-request/[id]/approve/route';

const wall = (iso: string) => new Date(`${iso}Z`);
const DATE = wall('2093-03-10T00:00:00');
const PLAN = { applicableAfterMinutes: 0, maxOtHoursPerDay: 4, roundingSlabMinutes: null };

beforeEach(() => {
  state.chain = [];
  state.claim = { id: 5, employeeId: 11, date: DATE, status: 'pending_manager', approvalStage: null, requestedMinutes: 120, reason: 'x' };
  state.claimWrites = [];
  state.dayWrites = [];
  state.sourceWrites = [];
  state.sourceRows = [];
});

describe('daily cap', () => {
  it('holds for a late check-out', () => {
    expect(otPayLimits(960, PLAN, '14:00', 'late-checkout:worked')).toEqual({ payable: 240, max: 240 });
  });

  it('leaves normal OT as before: up to the OT worked', () => {
    expect(otPayLimits(960, PLAN, '14:00', null)).toEqual({ payable: 240, max: 960 });
  });
});

describe('what the decision does to a "worked late" day', () => {
  // IN 6:00 AM, Check Out next day 6:00 AM: 24 h on the day, 16 h of it OT.
  const day = {
    employeeId: 11,
    date: DATE,
    inTime: wall('2093-03-10T06:00:00'),
    outTime: wall('2093-03-11T06:00:00'),
    workingMinutes: 1440,
    outSourceRef: 'late-checkout:worked',
  };

  it('rejected: closes at shift end', async () => {
    await applyLateCheckoutDecision(day, 0, 240, 5);
    expect(state.dayWrites).toEqual([{ outTime: wall('2093-03-10T14:00:00'), workingMinutes: 480, otMinutesCalculated: 0 }]);
    expect(state.sourceWrites).toHaveLength(1);
  });

  it('partly approved: shift end plus the approved minutes', async () => {
    await applyLateCheckoutDecision(day, 180, 240, 5);
    expect(state.dayWrites).toEqual([{ outTime: wall('2093-03-10T17:00:00'), workingMinutes: 660, otMinutesCalculated: 180 }]);
  });

  it('approved in full (the capped figure): the click time stays', async () => {
    await applyLateCheckoutDecision(day, 240, 240, 5);
    expect(state.dayWrites).toEqual([]);
  });

  it('a normal punch-out is never touched', async () => {
    await applyLateCheckoutDecision({ ...day, outSourceRef: null }, 0, 240, 5);
    expect(state.dayWrites).toEqual([]);
  });
});

describe('a check-in after the shift had ended', () => {
  const openSince = (inAt: string) => {
    state.sourceRows = [{ date: DATE, source: 'hrms', inTime: wall(inAt), outTime: null }];
    return findOpenDay(11, wall('2093-03-11T00:00:00'));
  };

  it('is not offered for check-out (the out would be before the in)', async () => {
    expect(await openSince('2093-03-10T15:00:00')).toBeNull();
  });

  it('a normal check-in still is', async () => {
    expect((await openSince('2093-03-10T06:00:00'))?.shiftEnd).toEqual(wall('2093-03-10T14:00:00'));
  });
});

describe('OT request raised by the employee', () => {
  const approve = (body?: Record<string, unknown>) =>
    approveClaim(
      new Request('http://x/api', { method: 'POST', headers: { 'x-user-id': '5' }, body: body ? JSON.stringify(body) : undefined }) as never,
      { params: Promise.resolve({ id: '5' }) }
    );
  const stage = (stageOrder: number, approverType: string) => ({ stageOrder, approverType, approverRoleId: null, approverUserId: null });

  it('no flow set: waits', async () => {
    const res = await approve();
    expect(res.status).toBe(409);
    expect(state.claimWrites).toEqual([]);
    expect(state.dayWrites).toEqual([]);
  });

  it('manager-only flow: the manager decides, and can approve fewer minutes', async () => {
    state.chain = [stage(1, 'REPORTING_MANAGER')];
    expect((await approve({ approvedMinutes: 60 })).status).toBe(200);
    expect(state.dayWrites[0]).toMatchObject({ otApprovalStatus: 'approved', otMinutesApproved: 60 });
    expect(state.claimWrites[0]).toMatchObject({ status: 'approved' });
  });

  it('never more than was requested', async () => {
    state.chain = [stage(1, 'REPORTING_MANAGER')];
    expect((await approve({ approvedMinutes: 200 })).status).toBe(400);
    expect(state.dayWrites).toEqual([]);
  });

  it('manager then HR: the manager only forwards', async () => {
    state.chain = [stage(1, 'REPORTING_MANAGER'), stage(2, 'HR')];
    await approve({ approvedMinutes: 60 });
    expect(state.claimWrites[0]).toMatchObject({ status: 'pending_hr', approvalStage: 2 });
    expect(state.dayWrites).toEqual([]);
  });
});
