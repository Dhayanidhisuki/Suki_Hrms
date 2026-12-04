/**
 * refreshLeaveLapse — a leave for a finished month, approved later, uses that
 * month's credit instead of the current one (Suki, 4 Dec 2026: a 9 Nov CL
 * approved on 4 Dec left December's CL at 0 because November was already
 * recorded as lapsed). No database: prisma is faked.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const db = vi.hoisted(() => ({
  leaveMaster: null as Record<string, unknown> | null,
  apps: [] as { fromDate: Date; numberOfDays: number }[],
  balance: null as Record<string, unknown> | null,
  written: [] as Record<string, unknown>[],
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    leaveMaster: {
      findUnique: async () => db.leaveMaster,
      findMany: async () => (db.leaveMaster ? [db.leaveMaster] : []),
    },
    employee: {
      findUnique: async () => ({ companyId: 1 }),
      findMany: async () => [{ id: 7, jobInfos: [{ joinDate: new Date('2026-04-20T00:00:00Z'), probationEndDate: null }] }],
    },
    leaveBalance: {
      findUnique: async (args: { where: { employeeId_leaveMasterId_year: { year: number } } }) =>
        args.where.employeeId_leaveMasterId_year.year === 2026 ? db.balance : null,
      upsert: async (args: { update: Record<string, unknown> }) => {
        db.written.push(args.update);
        return args.update;
      },
    },
    leaveApplication: { findMany: async () => db.apps },
    leaveEncashmentRequest: { aggregate: async () => ({ _sum: { daysRequested: 0 } }), create: async () => ({}) },
  },
}));
vi.mock('./prisma', () => import('@/lib/prisma'));

import { refreshLeaveLapse } from '@/lib/leaveAccrual';

const CL = {
  id: 1096,
  isActive: true,
  deletedAt: null,
  accrualType: 'FIXED_ANNUAL',
  accrualBasis: 'MONTHLY',
  carryForwardAllowed: false,
  carryForwardMaxDays: null,
  defaultAnnualDays: 12,
  isEncashable: false,
  policyEffectiveFrom: null,
  maxBalanceDays: null,
  maxEncashableDaysPerYear: null,
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-04T10:00:00Z'));
  db.leaveMaster = { ...CL };
  db.written = [];
  // As the 1 Dec credit left it: Apr–Dec credited (9), Apr–Nov unused = 8 lapsed,
  // then the 9 Nov CL approved on 4 Dec took 1 → closing 0.
  db.balance = { openingBalance: 0, accrued: 9, availed: 1, adjusted: 0, encashed: 0, lapsed: 8, closingBalance: 0 };
  db.apps = [{ fromDate: new Date('2026-11-09T00:00:00Z'), numberOfDays: 1 }];
});
afterEach(() => vi.useRealTimers());

describe('refreshLeaveLapse', () => {
  it('a late-approved November CL un-lapses November and gives December back', async () => {
    await refreshLeaveLapse(7, 1096, new Date('2026-11-09T00:00:00Z'));
    expect(db.written).toHaveLength(1);
    expect(db.written[0]).toMatchObject({ accrued: 9, lapsed: 7, closingBalance: 1 });
  });

  it('leaves a type with carry forward alone', async () => {
    db.leaveMaster = { ...CL, carryForwardAllowed: true };
    await refreshLeaveLapse(7, 1096, new Date('2026-11-09T00:00:00Z'));
    expect(db.written).toHaveLength(0);
  });

  it('leaves a yearly (non-monthly) type alone', async () => {
    db.leaveMaster = { ...CL, accrualBasis: null };
    await refreshLeaveLapse(7, 1096, new Date('2026-11-09T00:00:00Z'));
    expect(db.written).toHaveLength(0);
  });

  it('a cancelled November CL lapses November again', async () => {
    db.balance = { openingBalance: 0, accrued: 9, availed: 0, adjusted: 0, encashed: 0, lapsed: 7, closingBalance: 2 };
    db.apps = [];
    await refreshLeaveLapse(7, 1096, new Date('2026-11-09T00:00:00Z'));
    expect(db.written[0]).toMatchObject({ lapsed: 8, closingBalance: 1 });
  });
});
