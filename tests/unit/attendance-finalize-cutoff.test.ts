/**
 * Finalise up to a cut-off date (2026-11-19): only days up to "Attendance up
 * to" are filled in, and the LOP / weekly-off rows an earlier mid-month
 * finalise filled in after it are cleared (kept in history). No database —
 * prisma and the helpers are mocked.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const D = (day: number) => new Date(Date.UTC(2026, 10, day));
type Row = { id: number; date: Date; status: string; source: string; inTime: Date | null; outTime: Date | null; leaveApplicationId: number | null; workingMinutes: number; lateMinutes: number; earlyOutMinutes: number; otMinutesCalculated: number };
const row = (id: number, day: number, status: string, over: Partial<Row> = {}): Row => ({
  id, date: D(day), status, source: 'SYSTEM_AUTO', inTime: null, outTime: null, leaveApplicationId: null,
  workingMinutes: 0, lateMinutes: 0, earlyOutMinutes: 0, otMinutesCalculated: 0, ...over,
});

let rows: Row[] = [];
const deleted: number[] = [];
const history: unknown[] = [];
const written: { day: number; status: string; iso?: string }[] = [];
let cutoff: number | null = null;

vi.mock('@/lib/prisma', () => ({
  prisma: {
    employee: { findMany: async () => [{ id: 7, jobInfos: [], exitInterview: null, dailyAttendances: rows }] },
    monthlyAttendanceSummary: { findMany: async () => [], update: async () => ({ employeeId: 7 }) },
    dailyAttendanceHistory: { createMany: ({ data }: { data: unknown[] }) => { history.push(...data); return data; } },
    dailyAttendance: { deleteMany: ({ where }: { where: { id: { in: number[] } } }) => { deleted.push(...where.id.in); return where; } },
    $transaction: async (ops: unknown[]) => ops,
    payrollWorkflowConfig: { findUnique: async () => ({ cutoffDayOfMonth: cutoff, cycleFrom: new Date('2025-01-26T00:00:00Z') }) },
    monthCloseDesk: { findMany: async () => [] },
  },
}));
vi.mock('@/lib/rbac-employee', () => ({ checkSpecificPermission: async () => null }));
vi.mock('@/lib/companyScope', () => ({ getCompanyId: () => ({ companyId: 1 }) }));
vi.mock('@/lib/attendanceFreeze', () => ({ checkMonthNotFrozen: async () => null, getPayrollMonthLock: async () => null, LOCKED_SUMMARY_STATUSES: ['FROZEN', 'READY_FOR_PAYROLL'] }));
vi.mock('@/lib/attendanceHistory', () => ({
  upsertDailyAttendanceWithHistory: async (_db: unknown, _emp: number, date: Date, v: { status: string }) => { written.push({ day: date.getUTCDate(), status: v.status, iso: date.toISOString().slice(0, 10) }); },
}));
vi.mock('@/lib/weeklyOff', () => ({
  buildWeeklyOffResolver: async () => ({ isWeeklyOff: (_e: number, d: Date) => d.getUTCDay() === 0 }),
  buildHolidayLookup: async () => new Set<string>(),
}));
vi.mock('@/lib/biometricConversion', () => ({ refreshMonthlySummary: async () => true }));

const { POST } = await import('@/app/api/workforce/attendance/monthly/finalize/route');
const call = (body: Record<string, unknown>) =>
  POST(new NextRequest('http://x/api/workforce/attendance/monthly/finalize', { method: 'POST', body: JSON.stringify(body), headers: { 'x-user-id': '1' } }));

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-19T06:00:00Z')); // 19 Nov, 11:30 IST
  cutoff = null;
  deleted.length = 0; history.length = 0; written.length = 0;
});

describe('finalise up to a date', () => {
  it('fills only days up to the cut-off and clears auto LOP after it', async () => {
    rows = [
      row(1, 3, 'Present', { source: 'biometric', inTime: D(3), outTime: D(3) }),
      row(2, 20, 'LOP'),                                   // stale auto LOP → removed
      row(3, 22, 'WeeklyOff'),                             // stale auto weekly off → removed
      row(4, 25, 'Leave', { source: 'manual', leaveApplicationId: 5 }), // approved leave → kept
    ];
    const res = await call({ year: 2026, month: 11, upTo: '2026-11-19' });
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(deleted.sort()).toEqual([2, 3]);
    expect(history).toHaveLength(2);
    expect(Math.max(...written.map((w) => w.day))).toBe(19);
    expect(written.find((w) => w.day === 3)).toBeUndefined(); // existing day untouched
    expect(written.find((w) => w.day === 15)?.status).toBe('WeeklyOff'); // a Sunday
    expect(written.find((w) => w.day === 18)?.status).toBe('LOP');
    expect(json.message).toMatch(/up to 19 Nov 2026/);
    expect(json.message).toMatch(/2 auto-filled day/);
  });

  it('defaults to today in the running month', async () => {
    rows = [];
    const json = await (await call({ year: 2026, month: 11 })).json();
    expect(json.upTo).toBe('2026-11-19');
    expect(Math.max(...written.map((w) => w.day))).toBe(19);
  });

  it('refuses a date after today or outside the month', async () => {
    rows = [];
    expect((await call({ year: 2026, month: 11, upTo: '2026-11-25' })).status).toBe(400);
    expect((await call({ year: 2026, month: 11, upTo: '2026-10-31' })).status).toBe(400);
  });

  it('a past month defaults to its last day', async () => {
    rows = [];
    const json = await (await call({ year: 2026, month: 10 })).json();
    expect(json.upTo).toBe('2026-10-31');
    expect(Math.max(...written.map((w) => w.day))).toBe(31);
  });
});

describe('finalise a 26-25 salary cycle', () => {
  beforeEach(() => { cutoff = 25; rows = []; });

  it('November fills 26 Oct up to the date given', async () => {
    const res = await call({ year: 2026, month: 11, upTo: '2026-11-19' });
    expect(res.status).toBe(200);
    expect([written[0].iso, written.at(-1)?.iso, written.length]).toEqual(['2026-10-26', '2026-11-19', 25]);
  });

  it('accepts only dates of the cycle', async () => {
    expect((await call({ year: 2026, month: 11, upTo: '2026-10-25' })).status).toBe(400);
    expect((await call({ year: 2026, month: 12 })).status).toBe(400); // starts 26 Nov, not yet
  });

  it('after the cycle has ended it stops at the 25th', async () => {
    vi.setSystemTime(new Date('2026-11-28T06:00:00Z'));
    const json = await (await call({ year: 2026, month: 11 })).json();
    expect(json.upTo).toBe('2026-11-25');
    expect((await call({ year: 2026, month: 12 })).status).toBe(200);
  });
});
