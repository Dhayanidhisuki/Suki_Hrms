/**
 * Bulk attendance engine (2026-11-18): Daily / Monthly multi-select and the
 * Excel bulk upload. No database — every collaborator is mocked.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const existingRows = new Map<string, { status: string; inTime: Date | null; outTime: Date | null; remarks: string | null; leaveApplicationId: number | null }>();
let lockedEmployee: number | null = null;
let linkedEmployee: number | null = null;
let leaveOk = true;

vi.mock('@/lib/prisma', () => ({
  prisma: {
    employee: {
      findMany: vi.fn(async () => [
        { id: 1, employeeCode: '155', oldEmployeeCode: 'NHB155', firstName: 'Arun', lastName: 'K' },
        { id: 2, employeeCode: 'E075', oldEmployeeCode: null, firstName: 'Suresh', lastName: 'Kumar' },
      ]),
    },
    leaveMaster: {
      findMany: vi.fn(async () => [{ id: 7, code: 'CL', name: 'Casual Leave' }]),
      findUniqueOrThrow: vi.fn(async () => ({ countSandwichedNonWorking: false })),
    },
    dailyAttendance: {
      findUnique: vi.fn(async ({ where }: { where: { employeeId_date: { employeeId: number; date: Date } } }) =>
        existingRows.get(`${where.employeeId_date.employeeId}|${where.employeeId_date.date.toISOString().slice(0, 10)}`) ?? null),
    },
  },
}));
vi.mock('@/lib/attendanceFreeze', () => ({
  getAttendanceLock: vi.fn(async (employeeId: number) => (employeeId === lockedEmployee ? { message: 'Nov 2026 is frozen' } : null)),
}));
vi.mock('@/lib/leave/leaveDays', () => ({
  findLinkedLeaveDates: vi.fn(async (employeeId: number) => (employeeId === linkedEmployee ? [{ date: new Date(), leaveApplicationId: 9 }] : [])),
}));
vi.mock('@/lib/leave/submission', () => ({
  validateLeaveSubmission: vi.fn(async (i: { fromDate: Date; toDate: Date }) =>
    leaveOk
      ? { ok: true, plan: { count: 1, calendarDays: 1, nonWorkingCounted: 0 }, fromDate: i.fromDate, toDate: i.toDate, leaveMaster: { id: 7, code: 'CL', name: 'Casual Leave', isPaid: true, halfDayAllowed: true } }
      : { ok: false, status: 400, error: 'Not enough Casual Leave balance' }),
}));
const createApprovedLeave = vi.fn(async () => ({ ok: true, application: { id: 50 } }));
vi.mock('@/lib/leave/hrLeave', () => ({ createApprovedLeave: (...a: unknown[]) => createApprovedLeave(...(a as [])) }));
const refreshMonthlySummary = vi.fn(async () => {});
vi.mock('@/lib/biometricConversion', () => ({
  refreshMonthlySummary: (...a: unknown[]) => refreshMonthlySummary(...(a as [])),
  resolveEmployeeShiftConfig: vi.fn(async () => ({})),
  // General shift 09:30–18:30 (570–1110), 9 h.
  resolveDailyShiftWithOverride: vi.fn(async () => ({ shiftMasterId: 3, startMinutes: 570, endMinutes: 1110, standardMinutes: 540, graceMinutes: 10 })),
}));
const saveAttendanceDay = vi.fn(async () => ({ outcome: 'updated' }));
vi.mock('@/lib/attendanceSaveDay', () => ({ saveAttendanceDay: (...a: unknown[]) => saveAttendanceDay(...(a as [])) }));

import { normalizeStatus, parseDate, parseTime, processAttendanceBulk } from '@/lib/attendanceBulk';

beforeEach(() => {
  existingRows.clear();
  lockedEmployee = null;
  linkedEmployee = null;
  leaveOk = true;
  createApprovedLeave.mockClear();
  saveAttendanceDay.mockClear();
  refreshMonthlySummary.mockClear();
});

describe('parsing', () => {
  it('understands the usual ways of writing a status', () => {
    expect(normalizeStatus('Present')).toBe('Present');
    expect(normalizeStatus('half day')).toBe('HalfDay');
    expect(normalizeStatus('HALF_DAY')).toBe('HalfDay');
    expect(normalizeStatus('Loss of pay')).toBe('LOP');
    expect(normalizeStatus('On duty')).toBe('OnDuty');
    expect(normalizeStatus('Presnt')).toBeNull();
  });
  it('reads times and dates', () => {
    expect(parseTime('09:30')).toBe(570);
    expect(parseTime('9.30')).toBe(570);
    expect(parseTime('6:30 PM')).toBe(1110);
    expect(parseTime('')).toBeNull();
    expect(parseTime('25:00')).toBeNaN();
    expect(parseDate('17-11-2026')?.toISOString().slice(0, 10)).toBe('2026-11-17');
    expect(parseDate('2026-11-17')?.toISOString().slice(0, 10)).toBe('2026-11-17');
    expect(parseDate('31-02-2026')).toBeNull();
  });
});

describe('dry run (preview)', () => {
  it('Present with no times takes the shift timing; Half day the first half', async () => {
    const { results } = await processAttendanceBulk(1, 1, [
      { employeeCode: 'NHB155', date: '17-11-2026', status: 'Present' },
      { employeeCode: 'E075', date: '17-11-2026', status: 'Half day' },
    ], { dryRun: true, canLeave: true });
    expect(results[0]).toMatchObject({ result: 'change', inTime: '09:30', outTime: '18:30', name: 'Arun K' });
    expect(results[1]).toMatchObject({ result: 'change', inTime: '09:30', outTime: '14:00' });
    expect(saveAttendanceDay).not.toHaveBeenCalled();
  });

  it('an identical row is unchanged; errors are reported per row', async () => {
    existingRows.set('1|2026-11-17', { status: 'Absent', inTime: null, outTime: null, remarks: null, leaveApplicationId: null });
    lockedEmployee = 2;
    const { results, summary } = await processAttendanceBulk(1, 1, [
      { employeeCode: 'NHB155', date: '17-11-2026', status: 'Absent' },
      { employeeCode: 'E075', date: '17-11-2026', status: 'Present' },
      { employeeCode: 'NHB999', date: '17-11-2026', status: 'Present' },
      { employeeCode: 'NHB155', date: '18-11-2026', status: 'Presnt' },
      { employeeCode: 'NHB155', date: '17-11-2026', status: 'Present' },
    ], { dryRun: true, canLeave: true });
    expect(results.map((r) => r.result)).toEqual(['unchanged', 'error', 'error', 'error', 'error']);
    expect(results[1].message).toMatch(/frozen/);
    expect(results[2].message).toMatch(/not found/);
    expect(results[3].message).toMatch(/not understood/);
    expect(results[4].message).toMatch(/twice/);
    expect(summary).toMatchObject({ total: 5, unchanged: 1, errors: 4 });
  });

  it('a day with an approved leave is not overwritten', async () => {
    linkedEmployee = 1;
    const { results } = await processAttendanceBulk(1, 1, [{ employeeId: 1, date: '2026-11-17', status: 'Present' }], { dryRun: true, canLeave: true });
    expect(results[0].message).toMatch(/cancel that leave/);
  });

  it('Leave needs a leave type, the leave permission and enough balance', async () => {
    let r = await processAttendanceBulk(1, 1, [{ employeeId: 1, date: '2026-11-17', status: 'Leave' }], { dryRun: true, canLeave: true });
    expect(r.results[0].message).toBe('Pick a leave type');
    r = await processAttendanceBulk(1, 1, [{ employeeId: 1, date: '2026-11-17', status: 'Leave', leaveType: 'CL' }], { dryRun: true, canLeave: false });
    expect(r.results[0].message).toMatch(/leave edit permission/);
    leaveOk = false;
    r = await processAttendanceBulk(1, 1, [{ employeeId: 1, date: '2026-11-17', status: 'Leave', leaveType: 'Casual Leave' }], { dryRun: true, canLeave: true });
    expect(r.results[0].message).toMatch(/balance/);
  });
});

describe('apply', () => {
  it('saves the changing rows as manual and refreshes each employee-month once', async () => {
    const { summary } = await processAttendanceBulk(1, 5, [
      { employeeId: 1, date: '2026-11-17', status: 'Present' },
      { employeeId: 1, date: '2026-11-18', status: 'Present', inTime: '22:00', outTime: '06:00' },
    ], { dryRun: false, canLeave: true });
    expect(summary.saved).toBe(2);
    const first = saveAttendanceDay.mock.calls[0] as unknown as [number, number, { inTime: Date; outTime: Date; status: string }, { refreshSummary: boolean }];
    expect(first[2].status).toBe('Present');
    expect(first[2].inTime.toISOString()).toBe('2026-11-17T09:30:00.000Z');
    expect(first[3]).toEqual({ refreshSummary: false });
    // Overnight: out on the next day.
    const second = saveAttendanceDay.mock.calls[1] as unknown as [number, number, { outTime: Date }];
    expect(second[2].outTime.toISOString()).toBe('2026-11-19T06:00:00.000Z');
    expect(refreshMonthlySummary).toHaveBeenCalledTimes(1);
  });

  it('Leave on a Present day clears the day first, then enters the leave', async () => {
    existingRows.set('1|2026-11-17', { status: 'Present', inTime: new Date('2026-11-17T09:30:00Z'), outTime: new Date('2026-11-17T18:30:00Z'), remarks: null, leaveApplicationId: null });
    const { summary } = await processAttendanceBulk(1, 5, [{ employeeId: 1, date: '2026-11-17', status: 'Leave', leaveMasterId: 7, halfDay: false }], { dryRun: false, canLeave: true });
    expect(summary.saved).toBe(1);
    expect((saveAttendanceDay.mock.calls[0] as unknown as [number, number, { status: string }])[2].status).toBe('Absent');
    expect(createApprovedLeave).toHaveBeenCalledTimes(1);
  });
});
