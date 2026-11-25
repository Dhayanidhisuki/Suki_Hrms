/**
 * Freeze fills days with no record; payroll Lock refuses when any are left.
 * No database — prisma and the helpers are mocked.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

type Row = { date: Date; status: string; inTime: Date | null; outTime: Date | null };
const D = (day: number) => new Date(Date.UTC(2026, 9, day));
/** Days 1..last, all present. */
const worked = (last: number): Row[] => Array.from({ length: last }, (_, i) => ({ date: D(i + 1), status: 'Present', inTime: D(i + 1), outTime: D(i + 1) }));

const s = vi.hoisted(() => ({
  employees: [] as Record<string, unknown>[],
  summaries: [] as { employeeId: number; frozenAt?: Date | null; readyForPayrollAt?: Date | null }[],
  lines: [] as { employeeId: number; status: string; payStatus: string | null }[],
  lock: null as null | { all: boolean; lines: Map<number, string> },
  written: [] as string[],
  refreshed: [] as number[],
  frozen: 0,
  locked: 0,
}));
const emp = (id: number, rows: Row[], exit: Date | null = null) => ({
  id, employeeCode: `EMP${id}`, oldEmployeeCode: `E${id}`, firstName: 'Test', lastName: `${id}`,
  jobInfos: [{ joinDate: D(1) }], exitInterview: exit ? { exitDate: exit } : null, dailyAttendances: rows,
});

vi.mock('@/lib/prisma', () => ({
  prisma: {
    employee: { findMany: async () => s.employees },
    monthlyAttendanceSummary: {
      findMany: async () => s.summaries,
      updateMany: async () => { s.frozen++; return { count: s.summaries.length }; },
    },
    payrollRun: {
      findMany: async () => [],
      findFirst: async () => ({ id: 3, companyId: 1, year: 2026, month: 10, status: 'APPROVED' }),
      update: async () => { s.locked++; return { id: 3 }; },
    },
    payrollLine: { findMany: async () => s.lines },
    $transaction: async (ops: Promise<unknown>[]) => Promise.all(ops),
    payrollWorkflowConfig: { findUnique: async () => null },
  },
}));
vi.mock('@/lib/rbac-employee', () => ({ checkSpecificPermission: async () => null }));
vi.mock('@/lib/companyScope', () => ({ getCompanyId: () => ({ companyId: 1 }) }));
vi.mock('@/lib/monthClose/server', () => ({ checkDesk: async () => null }));
vi.mock('@/lib/payrollCalculation', () => ({ calculatePayrollRun: async () => undefined }));
vi.mock('@/lib/attendanceFreeze', () => ({ getPayrollMonthLock: async () => s.lock }));
vi.mock('@/lib/biometricConversion', () => ({ refreshMonthlySummary: async (id: number) => { s.refreshed.push(id); return true; } }));
vi.mock('@/lib/attendanceHistory', () => ({
  upsertDailyAttendanceWithHistory: async (_db: unknown, id: number, date: Date, v: { status: string }) => { s.written.push(`${id} ${date.toISOString().slice(0, 10)} ${v.status}`); },
}));
vi.mock('@/lib/weeklyOff', () => ({
  buildWeeklyOffResolver: async () => ({ isWeeklyOff: (_e: number, d: Date) => d.getUTCDay() === 0 }),
  buildHolidayLookup: async () => new Set(['2026-10-30']),
}));
vi.mock('@/lib/platform/document/actor', () => ({ resolveDocumentActor: async () => ({ actor: null }) }));
vi.mock('@/lib/payroll/payslip-pdf', () => ({ archiveRunPayslips: async () => ({ filed: 0, skipped: 0 }) }));
vi.mock('@/lib/payroll/payslip-facts', () => ({ capturePayslipFacts: async () => undefined }));
vi.mock('@/lib/lapsedLeavePay', () => ({ markLapsedLeavePayPaid: async () => 0 }));
vi.mock('@/lib/platform/notification/service', () => ({ notify: async () => undefined }));

const { POST: freeze } = await import('@/app/api/workforce/attendance/monthly/freeze/route');
const { POST: lock } = await import('@/app/api/payroll/runs/[id]/lock/route');
const callFreeze = async (body: object = {}) =>
  (await freeze(new NextRequest('http://x/f', { method: 'POST', body: JSON.stringify({ year: 2026, month: 10, ...body }), headers: { 'x-user-id': '1' } }))).json();
const callLock = () => lock(new NextRequest('http://x/l', { method: 'POST' }), { params: Promise.resolve({ id: '3' }) });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-05T06:00:00Z'));
  s.employees = [emp(99, worked(23))];
  s.summaries = [{ employeeId: 99 }];
  s.lines = [{ employeeId: 99, status: 'OK', payStatus: null }];
  s.lock = null;
  s.written.length = 0; s.refreshed.length = 0; s.frozen = 0; s.locked = 0;
});

describe('freeze', () => {
  it('marks blank working days LOP, keeps weekly off and holiday, then freezes', async () => {
    const json = await callFreeze();
    expect(s.written).toEqual([
      '99 2026-10-24 LOP', '99 2026-10-25 WeeklyOff', '99 2026-10-26 LOP', '99 2026-10-27 LOP',
      '99 2026-10-28 LOP', '99 2026-10-29 LOP', '99 2026-10-30 Holiday', '99 2026-10-31 LOP',
    ]);
    expect(s.refreshed).toEqual([99]);
    expect(s.frozen).toBe(1);
    expect(json.message).toMatch(/6 day\(s\) with no record marked LOP for 1 employee/);
  });

  it('preview lists the LOP days and changes nothing', async () => {
    const json = await callFreeze({ preview: true });
    expect(json).toMatchObject({ freezing: 1, lopDays: 6, employees: [{ empId: 'E99', name: 'Test 99' }] });
    expect(json.employees[0].dates).toHaveLength(6);
    expect([s.written.length, s.refreshed.length, s.frozen]).toEqual([0, 0, 0]);
  });

  it('writes nothing after the exit date', async () => {
    s.employees = [emp(99, worked(23), D(23))];
    await callFreeze();
    expect(s.written).toEqual([]);
    expect(s.refreshed).toEqual([99]);
  });

  it('frozen before month end: days still to come stay empty', async () => {
    vi.setSystemTime(new Date('2026-10-26T06:00:00Z'));
    await callFreeze();
    expect(s.written).toEqual(['99 2026-10-24 LOP', '99 2026-10-25 WeeklyOff']);
  });

  it('leaves an employee payroll has already approved', async () => {
    s.lock = { all: false, lines: new Map([[99, 'OK']]) };
    await callFreeze();
    expect([s.written.length, s.refreshed.length]).toEqual([0, 0]);
  });
});

describe('payroll lock', () => {
  it('is refused while an employee has blank working days', async () => {
    const res = await callLock();
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/E99 Test 99 \(6\)/);
    expect(s.locked).toBe(0);
  });

  it.each([
    ['held', { status: 'HOLD', payStatus: null }],
    ['credited', { status: 'PROCESSED', payStatus: 'CREDITED' }],
  ])('a %s employee does not block it', async (_n, line) => {
    s.lines = [{ employeeId: 99, ...line }];
    expect((await callLock()).status).toBe(200);
  });

  it('passes when the attendance was frozen before those days', async () => {
    s.summaries = [{ employeeId: 99, frozenAt: new Date('2026-10-24T06:00:00Z') }];
    expect((await callLock()).status).toBe(200);
  });

  it('passes when the employee had left', async () => {
    s.employees = [emp(99, worked(23), D(23))];
    expect((await callLock()).status).toBe(200);
  });
});
