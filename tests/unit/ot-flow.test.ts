/**
 * Overtime follows Masters > Approval Chain only (src/lib/otFlow.ts): no flow = OT waits,
 * and whoever is last in the flow may change the OT minutes. No database: prisma is faked.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

type Stage = { stageOrder: number; approverType: string; approverRoleId: number | null; approverUserId: number | null };
type Day = { id: number; employeeId: number; date: Date; otApprovalStatus: string; otApprovalStage: number | null; otMinutesCalculated: number };

const state = vi.hoisted(() => ({
  chain: [] as unknown[],
  days: [] as unknown[],
  writes: [] as Record<string, unknown>[],
}));
const days = () => state.days as Day[];

vi.mock('@/lib/prisma', () => {
  const matches = (d: Day, where: { id?: number | { in: number[] } }) =>
    (where.id === undefined || (typeof where.id === 'number' ? d.id === where.id : where.id.in.includes(d.id))) && d.otApprovalStatus.startsWith('pending');
  return {
    prisma: {
      approvalChainConfig: { findMany: async () => state.chain },
      employee: {
        findUnique: async () => ({ reportingManagerId: 50, companyId: 1, userId: 900 }),
      },
      dailyAttendance: {
        findFirst: async ({ where }: { where: { id: number } }) => (state.days as Day[]).find((d) => d.id === where.id) ?? null,
        findUnique: async ({ where }: { where: { id: number } }) => (state.days as Day[]).find((d) => d.id === where.id) ?? null,
        findUniqueOrThrow: async ({ where }: { where: { id: number } }) => (state.days as Day[]).find((d) => d.id === where.id)!,
        findMany: async ({ where }: { where: { id?: { in: number[] } } }) => (state.days as Day[]).filter((d) => matches(d, where)).map((d) => ({ ...d })),
        updateMany: async ({ where, data }: { where: { id: { in: number[] } }; data: Partial<Day> }) => {
          (state.days as Day[]).filter((d) => matches(d, where)).forEach((d) => Object.assign(d, data));
          return { count: 1 };
        },
      },
      oTPlan: { findFirst: async () => ({ applicableAfterMinutes: 0, maxOtHoursPerDay: 4, roundingSlabMinutes: null }) },
      jobInfo: { findFirst: async () => ({ overtimeAllowed: true }) },
    },
  };
});
vi.mock('@/lib/companyScope', () => ({ getCompanyId: () => ({ companyId: 1 }) }));
vi.mock('@/lib/selfApproval', () => ({ refuseSelfApproval: async () => null }));
vi.mock('@/lib/adminApproval', () => ({ isAdminRequest: () => false }));
vi.mock('@/lib/reportingManager', () => ({
  resolveOwnEmployeeId: async () => 50,
  isReportingManagerOf: async () => true,
  isManagerOfAnyLevel: async () => true,
}));
vi.mock('@/lib/rbac-employee', () => ({ checkSpecificPermission: async () => null }));
vi.mock('@/lib/attendanceFreeze', () => ({ checkMonthNotFrozen: async () => null }));
vi.mock('@/lib/leaveAccrual', () => ({ grantCompOff: vi.fn() }));
vi.mock('@/lib/compOffTransactions', () => ({ creditCompOff: vi.fn() }));
vi.mock('@/lib/weeklyOff', () => ({ isWeeklyOffForEmployee: async () => false, isHolidayOrYearlyLeave: async () => false }));
vi.mock('@/lib/attendanceHistory', () => ({
  upsertDailyAttendanceWithHistory: async (_db: unknown, _e: number, _d: Date, values: Record<string, unknown>) => {
    state.writes.push(values);
    Object.assign((state.days as Day[])[0], values);
  },
}));
vi.mock('@/lib/biometricConversion', () => ({ refreshSummaryForDate: async () => {} }));
vi.mock('@/lib/ess/notifyRequest', () => ({ notifyEssRequest: async () => {}, formatPeriod: () => '' }));

import { alignWaitingOt, isFinalStage } from '@/lib/otFlow';
import { POST as approve } from '@/app/api/workforce/attendance/ot/[id]/approve/route';

const stage = (stageOrder: number, approverType: string): Stage => ({ stageOrder, approverType, approverRoleId: null, approverUserId: null });
const MANAGER_ONLY = [stage(1, 'REPORTING_MANAGER')];
const MANAGER_HR = [stage(1, 'REPORTING_MANAGER'), stage(2, 'HR')];
const HR_MANAGER = [stage(1, 'HR'), stage(2, 'REPORTING_MANAGER')];

const day = (over: Partial<Day> = {}): Day => ({
  id: 7, employeeId: 11, date: new Date(Date.UTC(2093, 2, 10)), otApprovalStatus: 'pending_manager', otApprovalStage: null, otMinutesCalculated: 960, ...over,
});

const click = (body?: Record<string, unknown>) =>
  approve(
    new Request('http://x/api', { method: 'POST', headers: { 'x-user-id': '5' }, body: body ? JSON.stringify(body) : undefined }) as never,
    { params: Promise.resolve({ id: '7' }) }
  );

beforeEach(() => {
  state.chain = [];
  state.days = [day()];
  state.writes = [];
});

describe('who may change the OT minutes', () => {
  it('only the last approver of the flow', () => {
    expect(isFinalStage(MANAGER_ONLY, 1, true)).toBe(true);
    expect(isFinalStage(MANAGER_HR, 1, true)).toBe(false);
    expect(isFinalStage(MANAGER_HR, 2, true)).toBe(true);
    expect(isFinalStage(HR_MANAGER, 1, true)).toBe(false);
    expect(isFinalStage(HR_MANAGER, 2, true)).toBe(true);
  });

  it('a later manager step does not count for someone with no reporting manager', () => {
    expect(isFinalStage(HR_MANAGER, 1, false)).toBe(true);
  });
});

describe('waiting days follow the flow', () => {
  it('no flow set: nothing moves', async () => {
    expect(await alignWaitingOt(1)).toEqual([]);
    expect(days()[0]).toMatchObject({ otApprovalStage: null, otApprovalStatus: 'pending_manager' });
  });

  it('a day with no step starts at Approver 1, even if the old default had passed it to HR', async () => {
    state.chain = MANAGER_ONLY;
    state.days = [day({ otApprovalStatus: 'pending_hr' })];
    await alignWaitingOt(1);
    expect(days()[0]).toMatchObject({ otApprovalStage: 1, otApprovalStatus: 'pending_manager' });
  });

  it('a decided day is never reopened', async () => {
    state.chain = MANAGER_ONLY;
    state.days = [day({ otApprovalStatus: 'approved' })];
    await alignWaitingOt(1);
    expect(days()[0]).toMatchObject({ otApprovalStatus: 'approved', otApprovalStage: null });
  });
});

describe('POST approve', () => {
  it('no flow set: refused, nothing saved', async () => {
    const res = await click();
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/No approval flow is set for Overtime/);
    expect(state.writes).toEqual([]);
  });

  it('manager-only flow: the manager decides, and can approve part of it', async () => {
    state.chain = MANAGER_ONLY;
    const res = await click({ approvedMinutes: 180 });
    expect(res.status).toBe(200);
    expect(state.writes[0]).toMatchObject({ otApprovalStatus: 'approved', otMinutesApproved: 180 });
  });

  it('manager-only flow with no change: pays the capped OT (4 h of 16 h)', async () => {
    state.chain = MANAGER_ONLY;
    await click();
    expect(state.writes[0]).toMatchObject({ otApprovalStatus: 'approved', otMinutesApproved: 240 });
  });

  it('manager then HR: the manager only forwards', async () => {
    state.chain = MANAGER_HR;
    await click({ approvedMinutes: 180 });
    expect(state.writes[0]).toMatchObject({ otApprovalStatus: 'pending_hr', otApprovalStage: 2 });
    expect(state.writes[0]).not.toHaveProperty('otMinutesApproved');
  });

  it('an already decided day is refused', async () => {
    state.chain = MANAGER_ONLY;
    state.days = [day({ otApprovalStatus: 'rejected' })];
    expect((await click()).status).toBe(409);
    expect(state.writes).toEqual([]);
  });
});
