/**
 * Bulk attendance engine (2026-11-18): Daily / Monthly multi-select and the
 * Excel bulk upload. No database — every collaborator is mocked.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const existingRows = new Map<string, { status: string; inTime: Date | null; outTime: Date | null; remarks: string | null; leaveApplicationId: number | null; shiftMasterId?: number | null; [k: string]: unknown }>();
let pendingLom: { employeeId: number; date: Date }[] = [];
let otAllowed = true;
let lomApprovers = false;
let permission = new Map<string, number>();
const updateDay = vi.fn(async () => ({}));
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
      findMany: vi.fn(async ({ where }: { where: { lomApprovalStatus?: string } }) =>
        where.lomApprovalStatus
          ? pendingLom
          : [...existingRows].map(([k, v]) => ({
              employeeId: Number(k.split('|')[0]), date: new Date(`${k.split('|')[1]}T00:00:00.000Z`), shiftMasterId: null,
              workingMinutes: 0, lateMinutes: 0, earlyOutMinutes: 0, otMinutesCalculated: 0, permissionOverrideMinutes: null, lomApprovalStatus: null, lomApprovedMinutes: null,
              ...v,
            }))),
      update: (...a: unknown[]) => updateDay(...(a as [])),
      // The LOM write is an updateMany that skips a day whose LOM the Admin revoked.
      updateMany: (...a: unknown[]) => updateDay(...(a as [])),
    },
    jobInfo: { findFirst: vi.fn(async () => ({ overtimeAllowed: otAllowed })) },
    lomConfig: { findUnique: vi.fn(async () => null) },
    shiftMaster: {
      findMany: vi.fn(async () => [
        { id: 3, code: 'GEN', name: 'General', startTime: '09:30', endTime: '18:30', graceMinutes: 10 },
        { id: 4, code: 'NIGHT', name: 'Night Shift', startTime: '22:00', endTime: '06:00', graceMinutes: 10 },
      ]),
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
  refreshSummariesForCalendarMonth: (...a: unknown[]) => refreshMonthlySummary(...(a as [])),
  resolveEmployeeShiftConfig: vi.fn(async () => ({})),
  // General shift 09:30–18:30 (570–1110), 9 h.
  resolveDailyShiftWithOverride: vi.fn(async () => ({ shiftMasterId: 3, startMinutes: 570, endMinutes: 1110, standardMinutes: 540, graceMinutes: 10 })),
}));
const saveAttendanceDay = vi.fn(async () => ({ outcome: 'updated' }));
vi.mock('@/lib/attendanceSaveDay', () => ({ saveAttendanceDay: (...a: unknown[]) => saveAttendanceDay(...(a as [])) }));

vi.mock('@/lib/approvalChainEngine', () => ({ chainStart: vi.fn(async () => (lomApprovers ? { stage: 1, status: 'pending_hr' } : null)) }));
vi.mock('@/lib/permissionExcuse', () => ({
  getApprovedPermissionMinutes: vi.fn(async () => permission),
  excusedMinutesFor: (m: Map<string, number>, id: number, d: Date) => m.get(`${id}|${d.toISOString().slice(0, 10)}`) ?? 0,
  permissionWindowsFor: () => [],
}));

import { normalizeStatus, parseDate, parseMinutes, parseTime, processAttendanceBulk } from '@/lib/attendanceBulk';

beforeEach(() => {
  existingRows.clear();
  lockedEmployee = null;
  linkedEmployee = null;
  leaveOk = true;
  pendingLom = [];
  otAllowed = true;
  lomApprovers = false;
  permission = new Map();
  updateDay.mockClear();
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

describe('shift column and muster cells (2026-11-20)', () => {
  it('a named shift sets the timing and is saved on the day; an unknown one is an error', async () => {
    const { results } = await processAttendanceBulk(1, 5, [
      { employeeId: 1, date: '2026-11-17', status: 'Present', shift: 'Night Shift' },
      { employeeId: 1, date: '2026-11-18', status: 'HD', shift: 'night' },
      { employeeId: 2, date: '2026-11-17', status: 'Present', shift: 'Evening' },
    ], { dryRun: false, canLeave: true });
    expect(results[0]).toMatchObject({ result: 'saved', inTime: '22:00', outTime: '06:00' });
    expect(results[1]).toMatchObject({ result: 'saved', inTime: '22:00', outTime: '02:00' });
    expect(results[2]).toMatchObject({ result: 'error' });
    expect(results[2].message).toMatch(/Shift "Evening" not found/);
    const saved = saveAttendanceDay.mock.calls[0] as unknown as [number, number, { shiftMasterId?: number; outTime: Date }];
    expect(saved[2].shiftMasterId).toBe(4);
    expect(saved[2].outTime.toISOString()).toBe('2026-11-18T06:00:00.000Z');
  });

  it('only a different shift makes an otherwise identical day change', async () => {
    existingRows.set('1|2026-11-17', { status: 'Absent', inTime: null, outTime: null, remarks: null, leaveApplicationId: null, shiftMasterId: 3 });
    const same = await processAttendanceBulk(1, 1, [{ employeeId: 1, date: '2026-11-17', status: 'Absent', shift: 'GEN' }], { dryRun: true, canLeave: true });
    expect(same.results[0].result).toBe('unchanged');
    const other = await processAttendanceBulk(1, 1, [{ employeeId: 1, date: '2026-11-17', status: 'Absent', shift: 'NIGHT' }], { dryRun: true, canLeave: true });
    expect(other.results[0].result).toBe('change');
  });

  it('keepIfSame leaves a matching day exactly as it is — punches and entered leave included', async () => {
    existingRows.set('1|2026-11-17', { status: 'Present', inTime: new Date('2026-11-17T09:41:00Z'), outTime: new Date('2026-11-17T19:02:00Z'), remarks: null, leaveApplicationId: null });
    existingRows.set('1|2026-11-18', { status: 'Leave', inTime: null, outTime: null, remarks: null, leaveApplicationId: 9 });
    linkedEmployee = 1;
    const { results, summary } = await processAttendanceBulk(1, 1, [
      { employeeId: 1, date: '2026-11-17', status: 'P', keepIfSame: true, shift: 'Night Shift' },
      { employeeId: 1, date: '2026-11-18', status: 'L', keepIfSame: true },
    ], { dryRun: false, canLeave: true });
    expect(results.map((r) => r.result)).toEqual(['unchanged', 'unchanged']);
    expect(results[0]).toMatchObject({ inTime: '09:41', outTime: '19:02' });
    expect(summary.saved).toBe(0);
    expect(saveAttendanceDay).not.toHaveBeenCalled();
  });

  it('keepIfSame still changes a day whose status differs', async () => {
    existingRows.set('2|2026-11-17', { status: 'Absent', inTime: null, outTime: null, remarks: null, leaveApplicationId: null });
    const { results } = await processAttendanceBulk(1, 1, [{ employeeId: 2, date: '2026-11-17', status: 'HO', keepIfSame: true }], { dryRun: true, canLeave: true });
    expect(results[0]).toMatchObject({ result: 'change', status: 'Holiday' });
  });
});

describe('OT, Permission and LOM columns (2026-11-25)', () => {
  const day = (over: Record<string, unknown> = {}) => ({
    status: 'Present', inTime: new Date('2026-11-17T09:50:12Z'), outTime: new Date('2026-11-17T19:30:00Z'), remarks: null, leaveApplicationId: null, shiftMasterId: 3,
    workingMinutes: 580, lateMinutes: 20, earlyOutMinutes: 0, otMinutesCalculated: 60, ...over,
  });
  const row = (over: Record<string, unknown> = {}) => ({ row: 2, employeeId: 1, date: '17-11-2026', status: 'Present', inTime: '09:50', outTime: '19:30', ...over });
  const run = (items: Parameters<typeof processAttendanceBulk>[2], opts = {}) => processAttendanceBulk(1, 5, items, { dryRun: false, canLeave: true, canLom: true, selfEmployeeId: null, ...opts });
  type SaveCall = [number, number, { inTime: Date; lateMinutes: number; otMinutesCalculated: number; workingMinutes: number; permissionOverrideMinutes?: number }, { refreshSummary: boolean; manualOtMinutes?: number }];
  const call = (i = 0) => saveAttendanceDay.mock.calls[i] as unknown as SaveCall;

  it('reads whole minutes and h:mm, and refuses anything else', () => {
    expect(parseMinutes('90')).toBe(90);
    expect(parseMinutes('1:30')).toBe(90);
    expect(parseMinutes('0')).toBe(0);
    expect(parseMinutes('')).toBeNull();
    for (const bad of ['1.5', '0.0625', 'abc', '-5', '1500']) expect(parseMinutes(bad)).toBeNaN();
  });

  it('a pre-filled sheet uploaded as it is changes nothing', async () => {
    existingRows.set('1|2026-11-17', day({ lomApprovalStatus: 'approved', lomApprovedMinutes: 25 }));
    permission.set('1|2026-11-17', 30);
    const { results } = await run([row({ ot: '60', permission: '30', lom: '25' })]);
    expect(results[0]).toMatchObject({ result: 'unchanged', otMinutes: null, permissionMinutes: null, lomMinutes: null });
    expect(saveAttendanceDay).not.toHaveBeenCalled();
  });

  it('typed OT replaces only the OT; punches (to the second) and the other minutes stay', async () => {
    existingRows.set('1|2026-11-17', day());
    const { results } = await run([row({ ot: '120' })]);
    expect(results[0]).toMatchObject({ result: 'saved', otMinutes: 120 });
    expect(call()[2].inTime.toISOString()).toBe('2026-11-17T09:50:12.000Z');
    expect(call()[2]).toMatchObject({ workingMinutes: 580, lateMinutes: 20 });
    expect(call()[3]).toEqual({ refreshSummary: false, manualOtMinutes: 120 });
  });

  it('OT 0 removes it; a new Out with the old OT left in is calculated again', async () => {
    existingRows.set('1|2026-11-17', day());
    await run([row({ ot: '0' })]);
    expect(call()[3].manualOtMinutes).toBe(0);
    saveAttendanceDay.mockClear();
    await run([row({ outTime: '18:30', ot: '60' })]);
    expect(call()[3].manualOtMinutes).toBeUndefined();
    expect(call()[2].otMinutesCalculated).toBe(0); // recalculated by the save
  });

  it('a change of remarks alone keeps the day’s minutes', async () => {
    existingRows.set('1|2026-11-17', day());
    await run([row({ remarks: 'checked' })]);
    expect(call()[2]).toMatchObject({ workingMinutes: 580, lateMinutes: 20, otMinutesCalculated: 60 });
  });

  it('OT is refused without eligibility, on an absent day, or not in whole minutes', async () => {
    existingRows.set('1|2026-11-17', day());
    otAllowed = false;
    expect((await run([row({ ot: '120' })])).results[0].message).toMatch(/not allowed/);
    otAllowed = true;
    expect((await run([row({ status: 'Absent', ot: '120' })])).results[0].message).toMatch(/OT needs Present/);
    expect((await run([row({ ot: '1.5' })])).results[0].message).toMatch(/whole minutes/);
    expect((await run([row({ ot: '2' })])).results[0].note).toMatch(/2 = 2 minutes/);
  });

  it('permission is saved as the day’s total', async () => {
    existingRows.set('1|2026-11-17', day());
    await run([row({ permission: '60' })]);
    expect(call()[2].permissionOverrideMinutes).toBe(60);
  });

  it('LOM is HR’s decision: minutes = approved, 0 = not deducted', async () => {
    existingRows.set('1|2026-11-17', day());
    pendingLom = [{ employeeId: 1, date: new Date('2026-11-20T00:00:00Z') }];
    const { results } = await run([row({ lom: '45' })]);
    expect(results[0].note).toMatch(/1 other day of this month still has LOM waiting/);
    expect((updateDay.mock.calls[0] as unknown as [{ data: unknown }])[0].data).toMatchObject({ lomApprovalStatus: 'approved', lomApprovedMinutes: 45, lomActionByUserId: 5 });
    updateDay.mockClear();
    // Left 30 minutes early: 30 LOM calculated, HR types 0.
    existingRows.set('1|2026-11-17', day({ earlyOutMinutes: 30 }));
    await run([row({ lom: '0' })]);
    expect((updateDay.mock.calls[0] as unknown as [{ data: unknown }])[0].data).toMatchObject({ lomApprovalStatus: 'rejected', lomApprovedMinutes: null });
  });

  it('a monthly LOM total decides a day even when its figure is the calculated one, once', async () => {
    // 20 late less 10 grace, plus 30 early = 40.
    existingRows.set('1|2026-11-17', day({ earlyOutMinutes: 30, lomApprovalStatus: 'pending' }));
    const keepPending = await run([row({ lom: '40' })]);
    expect(keepPending.results[0].result).toBe('unchanged');
    await run([row({ lom: '40', decideLom: true })]);
    expect((updateDay.mock.calls[0] as unknown as [{ data: unknown }])[0].data).toMatchObject({ lomApprovalStatus: 'approved', lomApprovedMinutes: 40 });
    existingRows.set('1|2026-11-17', day({ earlyOutMinutes: 30, lomApprovalStatus: 'approved', lomApprovedMinutes: 40 }));
    expect((await run([row({ lom: '40', decideLom: true })])).results[0].result).toBe('unchanged');
  });

  it('LOM needs the permission, not one’s own day, and no approvers', async () => {
    existingRows.set('1|2026-11-17', day());
    expect((await run([row({ lom: '45' })], { canLom: false })).results[0].message).toMatch(/cannot set LOM/);
    expect((await run([row({ lom: '45' })], { selfEmployeeId: 1 })).results[0].message).toMatch(/own LOM/);
    lomApprovers = true;
    expect((await run([row({ lom: '45' })])).results[0].message).toMatch(/has approvers/);
    expect(updateDay).not.toHaveBeenCalled();
  });

  it('a muster cell that already matches still takes its OT, and a row may carry only OT', async () => {
    existingRows.set('1|2026-11-17', day());
    existingRows.set('1|2026-11-18', day({ status: 'HalfDay' }));
    const { results } = await run([
      { row: 2, employeeId: 1, date: '17-11-2026', status: 'P', keepIfSame: true, ot: '90' },
      { row: 2, employeeId: 1, date: '18-11-2026', status: '', ot: '30' },
      { row: 2, employeeId: 1, date: '19-11-2026', status: '', ot: '30' },
    ]);
    expect(results.map((r) => r.result)).toEqual(['saved', 'saved', 'error']);
    expect(results[0]).toMatchObject({ status: 'Present', inTime: '09:50', outTime: '19:30' });
    expect(results[1].status).toBe('HalfDay');
    expect(results[2].message).toMatch(/give a status/);
  });

  it('a Leave day left as it is stays; OT on it is refused', async () => {
    existingRows.set('1|2026-11-17', day({ status: 'Leave', inTime: null, outTime: null }));
    linkedEmployee = 1;
    expect((await run([row({ status: 'Leave', inTime: null, outTime: null })])).results[0].result).toBe('unchanged');
    expect((await run([row({ status: 'Leave', inTime: null, outTime: null, permission: '60' })])).results[0].message).toMatch(/leave day/);
  });
});
