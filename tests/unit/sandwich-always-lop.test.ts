import { describe, it, expect, vi, beforeEach } from 'vitest';

// Company sandwich rule ALWAYS_LOP (Suki, 2026-12-04): a weekly off / holiday
// with a full leave day on both sides is LOP, whatever the leave types; a worked
// off day stays paid. Database and side effects are an in-memory stub; the
// sandwich code under test is real.

type Row = {
  employeeId: number;
  date: Date;
  status: string;
  inTime: Date | null;
  outTime: Date | null;
  leaveApplicationId: number | null;
  leaveDayKind: string | null;
};
type Master = { id: number; code: string; isPaid: boolean; countSandwichedNonWorking: boolean; sandwichPaid: boolean; policyEffectiveFrom: Date | null };
type App = { id: number; employeeId: number; leaveMasterId: number; status: string; fromDate: Date; toDate: Date; numberOfDays: number; leaveMaster: Master };

const db = vi.hoisted(() => ({
  rows: [] as Row[],
  apps: new Map<number, App>(),
  holidays: new Set<string>(),
  rule: null as null | { acrossRequests: boolean; mixedTypes: string; holidays: string },
  appUpdates: [] as { id: number; data: Record<string, unknown> }[],
  balanceUpdates: [] as unknown[],
  compOff: [] as { kind: 'debit' | 'credit'; days: number }[],
}));

const ymdOf = (d: Date) => d.toISOString().slice(0, 10);

function matches(r: Row, where: Record<string, unknown>): boolean {
  for (const [k, v] of Object.entries(where)) {
    const val = (r as unknown as Record<string, unknown>)[k];
    if (v && typeof v === 'object' && !(v instanceof Date)) {
      const o = v as { in?: unknown[]; gte?: Date; lte?: Date; lt?: Date };
      if (o.in && !o.in.includes(val)) return false;
      if (o.gte && (val as Date) < o.gte) return false;
      if (o.lte && (val as Date) > o.lte) return false;
      if (o.lt && (val as Date) >= o.lt) return false;
    } else if (v instanceof Date) {
      if ((val as Date).getTime() !== v.getTime()) return false;
    } else if (val !== v) return false;
  }
  return true;
}

vi.mock('@/lib/prisma', () => {
  const appWhere = (a: App, where: Record<string, unknown>) => {
    if (where.id !== undefined) {
      const id = where.id as number | { in: number[] };
      if (typeof id === 'number' ? a.id !== id : !id.in.includes(a.id)) return false;
    }
    if (where.employeeId !== undefined && a.employeeId !== where.employeeId) return false;
    if (where.status !== undefined && a.status !== where.status) return false;
    return true;
  };
  const prisma = {
    leaveSandwichConfig: { findUnique: async () => db.rule },
    leaveApplication: {
      findMany: async ({ where }: { where: Record<string, unknown> }) => [...db.apps.values()].filter((a) => appWhere(a, where)),
      findFirst: async ({ where }: { where: Record<string, unknown> }) => [...db.apps.values()].find((a) => appWhere(a, where)) ?? null,
      findUnique: async ({ where }: { where: { id: number } }) => db.apps.get(where.id) ?? null,
      update: async ({ where, data }: { where: { id: number }; data: Record<string, unknown> }) => {
        db.appUpdates.push({ id: where.id, data });
        const a = db.apps.get(where.id)!;
        const n = data.numberOfDays as { increment?: number; decrement?: number } | undefined;
        if (n?.increment) a.numberOfDays += n.increment;
        if (n?.decrement) a.numberOfDays -= n.decrement;
        if (typeof data.status === 'string') a.status = data.status;
        return a;
      },
    },
    dailyAttendance: {
      findMany: async ({ where }: { where: Record<string, unknown> }) =>
        db.rows.filter((r) => matches(r, where)).sort((a, b) => a.date.getTime() - b.date.getTime()),
    },
    leaveBalance: { updateMany: async (args: unknown) => db.balanceUpdates.push(args) },
    $transaction: async (fn: (tx: unknown) => unknown) => fn(prisma),
  };
  return { prisma };
});
vi.mock('@/lib/weeklyOff', () => ({
  buildWeeklyOffResolver: async () => ({ isWeeklyOff: (_e: number, d: Date) => d.getUTCDay() === 0 }),
  buildHolidayLookup: async () => new Set(db.holidays),
}));
vi.mock('@/lib/attendanceHistory', () => ({
  upsertDailyAttendanceWithHistory: async (_tx: unknown, employeeId: number, date: Date, data: Partial<Row>) => {
    const row = db.rows.find((r) => r.employeeId === employeeId && r.date.getTime() === date.getTime());
    if (row) Object.assign(row, data);
    else db.rows.push({ employeeId, date, status: '', inTime: null, outTime: null, leaveApplicationId: null, leaveDayKind: null, ...data });
    return {};
  },
}));
vi.mock('@/lib/biometricConversion', () => ({ refreshSummariesForCalendarMonth: async () => {} }));
vi.mock('@/lib/attendanceFreeze', () => ({ getAttendanceLockInRange: async () => null }));
vi.mock('@/lib/compOffTransactions', () => ({
  debitCompOff: async (_e: number, days: number) => db.compOff.push({ kind: 'debit', days }),
  creditCompOff: async (_e: number, days: number) => db.compOff.push({ kind: 'credit', days }),
}));
vi.mock('@/lib/leave/leaveDays', async (orig) => ({
  ...(await orig<typeof import('@/lib/leave/leaveDays')>()),
  buildRestoreContext: async () => ({}),
  // The off day goes back to its weekly off / holiday.
  restoreLeaveDay: async (_db: unknown, row: Row) => {
    const r = db.rows.find((x) => x.employeeId === row.employeeId && x.date.getTime() === row.date.getTime())!;
    Object.assign(r, { status: db.holidays.has(ymdOf(r.date)) ? 'Holiday' : 'WeeklyOff', leaveApplicationId: null, leaveDayKind: null });
    return r.status;
  },
}));

import { applyNeighbourSandwich, releaseNeighbourSandwiches } from '@/lib/leave/sandwich';
import { computeLeaveDays } from '@/lib/leave/leaveDays';

const EMP = 11;
const SAT = new Date('2026-12-05T00:00:00Z');
const SUN = new Date('2026-12-06T00:00:00Z'); // weekly off (Sunday)
const MON = new Date('2026-12-07T00:00:00Z');
const master = (id: number, code: string, isPaid: boolean): Master => ({ id, code, isPaid, countSandwichedNonWorking: !isPaid, sandwichPaid: false, policyEffectiveFrom: null });
const CL = master(1, 'LT-001', true);
const LOP = master(2, 'LOP', false);
const COMPOFF = master(3, 'COMPOFF', true);
const SUKI = { acrossRequests: true, mixedTypes: 'ALWAYS_LOP', holidays: 'LIKE_WEEKLY_OFF' };

/** One approved full-day leave on `date`, with its attendance row. */
function leave(id: number, m: Master, date: Date) {
  db.apps.set(id, { id, employeeId: EMP, leaveMasterId: m.id, status: 'approved', fromDate: date, toDate: date, numberOfDays: 1, leaveMaster: m });
  db.rows.push({ employeeId: EMP, date, status: m.isPaid ? 'Leave' : 'LOP', inTime: null, outTime: null, leaveApplicationId: id, leaveDayKind: 'LEAVE' });
}
const sunday = () => db.rows.find((r) => r.date.getTime() === SUN.getTime());

beforeEach(() => {
  db.rows = [];
  db.apps = new Map();
  db.holidays = new Set();
  db.rule = { ...SUKI };
  db.appUpdates = [];
  db.balanceUpdates = [];
  db.compOff = [];
});

describe('across two requests (Sat leave #1 approved now, Mon leave #2 already approved)', () => {
  const rows: [string, Master, Master, { on: 1 | 2; counted: boolean }][] = [
    ['1 CL | WO | LOP', CL, LOP, { on: 2, counted: true }],
    ['2 LOP | WO | CL', LOP, CL, { on: 1, counted: true }],
    ['3 COMPOFF | WO | LOP', COMPOFF, LOP, { on: 2, counted: true }],
    ['4 LOP | WO | COMPOFF', LOP, COMPOFF, { on: 1, counted: true }],
    ['5 LOP | WO | LOP', LOP, LOP, { on: 1, counted: true }],
    ['6 COMPOFF | WO | CL', COMPOFF, CL, { on: 1, counted: false }],
    ['7 CL | WO | COMPOFF', CL, COMPOFF, { on: 1, counted: false }],
    ['8 CL | WO | CL', CL, CL, { on: 1, counted: false }],
    ['9 COMPOFF | WO | COMPOFF', COMPOFF, COMPOFF, { on: 1, counted: false }],
  ];
  for (const [name, sat, mon, expected] of rows) {
    it(`row ${name}: Sunday becomes LOP`, async () => {
      leave(1, sat, SAT);
      leave(2, mon, MON);
      await applyNeighbourSandwich([1], 1, 5);

      expect(sunday()).toMatchObject({ status: 'LOP', leaveDayKind: 'SANDWICH', leaveApplicationId: expected.on });
      const owner = db.apps.get(expected.on)!;
      if (expected.counted) {
        // Joined the LOP leave: one more LOP day on it.
        expect(owner.numberOfDays).toBe(2);
      } else {
        // Paid on both sides: LOP, but no CL / comp-off used and the paid leave's count unchanged.
        expect(owner.numberOfDays).toBe(1);
        expect(db.balanceUpdates).toEqual([]);
        expect(db.compOff).toEqual([]);
      }
    });
  }

  it('a declared holiday in the middle is LOP the same way', async () => {
    db.holidays.add('2026-12-06');
    leave(1, CL, SAT);
    leave(2, COMPOFF, MON);
    await applyNeighbourSandwich([1], 1, 5);
    expect(sunday()).toMatchObject({ status: 'LOP', leaveDayKind: 'SANDWICH' });
  });

  it('rows 10–18: a worked Sunday stays paid (comp-off), never LOP', async () => {
    leave(1, CL, SAT);
    leave(2, CL, MON);
    db.rows.push({ employeeId: EMP, date: SUN, status: 'Present', inTime: new Date('2026-12-06T04:00:00Z'), outTime: new Date('2026-12-06T12:00:00Z'), leaveApplicationId: null, leaveDayKind: null });
    await applyNeighbourSandwich([1], 1, 5);
    expect(sunday()).toMatchObject({ status: 'Present', leaveApplicationId: null });
  });

  it('is off while the company has not saved the rule (Suki today)', async () => {
    db.rule = null;
    leave(1, CL, SAT);
    leave(2, LOP, MON);
    await applyNeighbourSandwich([1], 1, 5);
    expect(sunday()).toBeUndefined();
  });
});

describe('cancelling one side gives the Sunday back', () => {
  it('paid on both sides: Sunday back to weekly off, nothing to refund', async () => {
    leave(1, CL, SAT);
    leave(2, COMPOFF, MON);
    await applyNeighbourSandwich([1], 1, 5);
    // Mon comp-off cancelled: its row is restored by the cancel itself.
    db.apps.get(2)!.status = 'cancelled';
    db.rows = db.rows.filter((r) => r.leaveApplicationId !== 2);
    const freed = await releaseNeighbourSandwiches(EMP, 1, MON, MON, 5);

    expect(freed).toBe(1);
    expect(sunday()).toMatchObject({ status: 'WeeklyOff', leaveApplicationId: null });
    expect(db.apps.get(1)!.numberOfDays).toBe(1);
    expect(db.apps.get(1)!.status).toBe('approved');
    expect(db.balanceUpdates).toEqual([]);
    expect(db.compOff).toEqual([]);
  });

  it('LOP side: the LOP leave gives the day back', async () => {
    leave(1, CL, SAT);
    leave(2, LOP, MON);
    await applyNeighbourSandwich([1], 1, 5);
    expect(db.apps.get(2)!.numberOfDays).toBe(2);
    db.apps.get(1)!.status = 'cancelled';
    db.rows = db.rows.filter((r) => r.leaveApplicationId !== 1);
    await releaseNeighbourSandwiches(EMP, 1, SAT, SAT, 5);

    expect(sunday()).toMatchObject({ status: 'WeeklyOff' });
    expect(db.apps.get(2)!.numberOfDays).toBe(1);
  });
});

describe('inside one request (Sat–Mon)', () => {
  const plan = (m: Master) =>
    computeLeaveDays({
      companyId: 1,
      employeeId: EMP,
      leaveMaster: { isPaid: m.isPaid, countSandwichedNonWorking: m.countSandwichedNonWorking, sandwichPaid: false },
      from: SAT,
      to: MON,
      isHalfDay: false,
    });

  it('CL Sat–Mon: CL 2, Sunday LOP (not CL)', async () => {
    const p = await plan(CL);
    expect(p.dates.map((d) => d.kind)).toEqual(['LEAVE', 'SANDWICH', 'LEAVE']);
    expect(p.sandwichAsLop).toBe(true);
    expect(p.count).toBe(2);
  });

  it('comp-off Sat–Mon: comp-off 2, Sunday LOP', async () => {
    const p = await plan(COMPOFF);
    expect(p.sandwichAsLop).toBe(true);
    expect(p.count).toBe(2);
  });

  it('LOP Sat–Mon: LOP 3', async () => {
    const p = await plan(LOP);
    expect(p.sandwichAsLop).toBe(false);
    expect(p.count).toBe(3);
  });

  it('a worked Sunday is left out — the leave can still be approved', async () => {
    db.rows.push({ employeeId: EMP, date: SUN, status: 'Present', inTime: new Date('2026-12-06T04:00:00Z'), outTime: null, leaveApplicationId: null, leaveDayKind: null });
    const p = await plan(CL);
    expect(p.dates.map((d) => d.kind)).toEqual(['LEAVE', 'LEAVE']);
    expect(p.punchedDates).toEqual([]);
    expect(p.count).toBe(2);
  });

  it('without the rule, CL Sat–Mon skips Sunday as before', async () => {
    db.rule = null;
    const p = await plan(CL);
    expect(p.dates.map((d) => d.kind)).toEqual(['LEAVE', 'LEAVE']);
    expect(p.count).toBe(2);
  });
});
