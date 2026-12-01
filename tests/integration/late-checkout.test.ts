/**
 * Web late check-out against the real dev DB (src/lib/lateCheckout.ts): an open day is found,
 * blocked by a check-in today, and a "worked late" check-out the next morning lands on the open
 * day with OT calculated and queued for approval — never paid until approved.
 *
 * Own TEST-AUTO- employee, year 2093 (no other test uses it).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma } from '@/lib/prisma';
import { createTestEmployee, deleteTestEmployee, getAdminAuth } from './fixtures';
import { findOpenDay, lateCheckoutRef, resolveCheckoutOut } from '@/lib/lateCheckout';
import { reconcileAttendanceDay } from '@/lib/attendanceMerge';

const D = new Date(Date.UTC(2093, 2, 10)); // open day
const TODAY = new Date(Date.UTC(2093, 2, 11));
const wall = (iso: string) => new Date(`${iso}Z`);

let employeeId: number;
let companyId: number;
let jobInfoId: number | null = null;
let otBefore: boolean | null = null;

beforeAll(async () => {
  const auth = await getAdminAuth();
  employeeId = (await createTestEmployee(auth)).id;
  companyId = (await prisma.employee.findUniqueOrThrow({ where: { id: employeeId }, select: { companyId: true } })).companyId;
  const job = await prisma.jobInfo.findFirst({ where: { employeeId, effectiveTo: null }, select: { id: true, overtimeAllowed: true } });
  if (job) {
    jobInfoId = job.id;
    otBefore = job.overtimeAllowed;
    await prisma.jobInfo.update({ where: { id: job.id }, data: { overtimeAllowed: true } });
  }
});

afterAll(async () => {
  const range = { gte: new Date(Date.UTC(2093, 0, 1)), lt: new Date(Date.UTC(2094, 0, 1)) };
  await prisma.attendanceSourceDay.deleteMany({ where: { employeeId, date: range } });
  await prisma.dailyAttendanceHistory.deleteMany({ where: { employeeId, date: range } });
  await prisma.dailyAttendance.deleteMany({ where: { employeeId, date: range } });
  if (jobInfoId !== null && otBefore !== null) await prisma.jobInfo.update({ where: { id: jobInfoId }, data: { overtimeAllowed: otBefore } });
  await deleteTestEmployee(employeeId);
});

describe('web late check-out', () => {
  it('finds the open day, and still offers it after a device check-in today (closing at shift end)', async () => {
    await prisma.attendanceSourceDay.create({ data: { employeeId, date: D, source: 'hrms', inTime: wall('2093-03-10T06:00:00') } });
    await reconcileAttendanceDay(prisma, employeeId, D, { companyId, userId: null });

    const open = await findOpenDay(employeeId, TODAY);
    expect(open?.date.toISOString().slice(0, 10)).toBe('2093-03-10');
    expect(open?.inTime.toISOString()).toBe('2093-03-10T06:00:00.000Z');
    expect(open?.todayIn).toBeNull();

    // The device takes today's punch without asking about yesterday: the open day stays on offer,
    // and its Check Out is worth shift end only — "worked late" is not honoured.
    const todayIn = await prisma.attendanceSourceDay.create({ data: { employeeId, date: TODAY, source: 'biometric', inTime: wall('2093-03-11T06:05:00') } });
    const afterDeviceIn = await findOpenDay(employeeId, TODAY);
    expect(afterDeviceIn?.date.toISOString().slice(0, 10)).toBe('2093-03-10');
    expect(afterDeviceIn?.todayIn?.toISOString()).toBe('2093-03-11T06:05:00.000Z');
    expect(resolveCheckoutOut(afterDeviceIn!, wall('2093-03-11T09:00:00'), 'worked')).toEqual({
      outTime: afterDeviceIn!.shiftEnd,
      ref: lateCheckoutRef('shift_end'),
    });
    await prisma.attendanceSourceDay.delete({ where: { id: todayIn.id } });
  });

  it('worked late: OUT next morning on the open day, OT calculated and pending, day closed', async () => {
    expect(jobInfoId).not.toBeNull();
    const open = await findOpenDay(employeeId, TODAY);
    expect(open?.otEligible).toBe(true);
    const click = wall('2093-03-11T06:00:00');
    const resolved = resolveCheckoutOut(open!, click, 'worked');
    expect(resolved).toEqual({ outTime: click, ref: lateCheckoutRef('worked') });
    if ('error' in resolved) return;

    await prisma.attendanceSourceDay.updateMany({
      where: { employeeId, date: D, source: 'hrms' },
      data: { outTime: resolved.outTime, sourceRowId: resolved.ref, lastSeenAt: new Date() },
    });
    await reconcileAttendanceDay(prisma, employeeId, D, { companyId, userId: null });

    const day = await prisma.dailyAttendance.findUniqueOrThrow({ where: { employeeId_date: { employeeId, date: D } } });
    expect(day.outTime?.toISOString()).toBe('2093-03-11T06:00:00.000Z');
    expect(day.outSourceRef).toBe('late-checkout:worked');
    expect(day.otMinutesCalculated).toBeGreaterThan(0);
    expect(day.otApprovalStatus).toMatch(/^pending/);
    expect(day.otMinutesApproved).toBeNull();
    expect(await findOpenDay(employeeId, TODAY)).toBeNull();
  });
});
