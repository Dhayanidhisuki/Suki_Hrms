/**
 * OT <-> Comp-Off conversion.
 *
 * A weekly-off / holiday work day is settled one of two ways: paid overtime
 * (OT-eligible employees) or a Comp-Off day (everyone else). The employee may
 * ask HR to flip that settlement:
 *   - COMPOFF_TO_OT : employee NOT OT-eligible, day settled as COMP_OFF
 *   - OT_TO_COMPOFF : employee OT-eligible, day settled as OT
 * Only HR approves. Once payroll for the day's month is APPROVED / LOCKED /
 * POSTED, no request can be created or approved (same rule as attendance).
 *
 * Approving a request rewrites the day's settlement and moves the comp-off
 * balance (CompOffBalance + the COMPOFF LeaveBalance that leave applications
 * read). COMPOFF_TO_OT days are paid by payroll even though the employee is
 * not OT-eligible — see computeEmployeeOtForMonth.
 */

import { prisma } from './prisma';
import { upsertDailyAttendanceWithHistory } from './attendanceHistory';
import { creditCompOff, debitCompOff } from './compOffTransactions';
import { compOffDaysEarned } from './compOffCredits';
import { grantCompOff } from './leaveAccrual';
import { employeePayrollLock } from './attendanceFreeze';
import { cycleMonthOf } from './salaryCycle';
import { cycleRuleForCompany } from './salaryCycleDb';

export type ConversionDirection = 'COMPOFF_TO_OT' | 'OT_TO_COMPOFF';

export interface ConvertibleDay {
  date: string; // YYYY-MM-DD
  direction: ConversionDirection;
  currentSettlement: 'OT' | 'COMP_OFF';
  otMinutes: number;
}

type Fail = { error: string };

const iso = (d: Date) => d.toISOString().slice(0, 10);
export const parseWorkedDate = (s: string) => new Date(`${s}T00:00:00.000Z`);

async function isOtEligible(employeeId: number): Promise<boolean> {
  const job = await prisma.jobInfo.findFirst({ where: { employeeId, effectiveTo: null }, select: { overtimeAllowed: true } });
  return job?.overtimeAllowed ?? false;
}

export function directionFor(otEligible: boolean): ConversionDirection {
  return otEligible ? 'OT_TO_COMPOFF' : 'COMPOFF_TO_OT';
}

/** The attendance row a conversion would act on, or why it cannot. */
async function loadConvertibleRow(employeeId: number, workedDate: Date, direction: ConversionDirection) {
  const employee = await prisma.employee.findUnique({ where: { id: employeeId }, select: { companyId: true } });
  if (!employee) return { error: 'Employee not found' } as Fail;

  if (direction !== directionFor(await isOtEligible(employeeId))) {
    return {
      error:
        direction === 'COMPOFF_TO_OT'
          ? 'Only employees who are not OT-eligible can convert comp-off to OT'
          : 'Only OT-eligible employees can convert OT to comp-off',
    } as Fail;
  }

  // Per employee: an approved run still lets a held / not-yet-pushed employee convert.
  const salaryMonth = cycleMonthOf(workedDate, await cycleRuleForCompany(employee.companyId));
  const locked = await employeePayrollLock(employeeId, employee.companyId, salaryMonth.year, salaryMonth.month);
  if (locked) {
    const state = locked === 'PROCESSED' ? 'processed' : locked === 'OK' ? 'approved' : locked.toLowerCase();
    return { error: `Payroll for ${salaryMonth.year}-${String(salaryMonth.month).padStart(2, '0')} is already ${state} for this employee — conversion is no longer possible` } as Fail;
  }

  const row = await prisma.dailyAttendance.findUnique({ where: { employeeId_date: { employeeId, date: workedDate } } });
  if (!row || !(row.isWeeklyOffWorked || row.isHolidayWorked)) {
    return { error: 'That day was not worked on a weekly off or holiday' } as Fail;
  }
  const wantSettlement = direction === 'COMPOFF_TO_OT' ? 'COMP_OFF' : 'OT';
  if (row.otApprovalStatus !== 'approved' || row.otSettlementType !== wantSettlement) {
    return { error: `That day is not settled as ${wantSettlement === 'OT' ? 'OT' : 'comp-off'} yet (it must be approved first)` } as Fail;
  }
  if (direction === 'COMPOFF_TO_OT') {
    const claimed = await prisma.compOffRequest.findFirst({
      where: { employeeId, workedDate, status: { in: ['pending', 'approved'] } },
      select: { id: true },
    });
    if (claimed) return { error: 'A comp-off request already exists for that day' } as Fail;
  }
  return { row, companyId: employee.companyId };
}

/** Days this employee could ask to convert right now. */
export async function listConvertibleDays(employeeId: number): Promise<{ otEligible: boolean; days: ConvertibleDay[] }> {
  const otEligible = await isOtEligible(employeeId);
  const direction = directionFor(otEligible);
  const settlement = otEligible ? 'OT' : 'COMP_OFF';

  const [rows, requests] = await Promise.all([
    prisma.dailyAttendance.findMany({
      where: {
        employeeId,
        OR: [{ isWeeklyOffWorked: true }, { isHolidayWorked: true }],
        otApprovalStatus: 'approved',
        otSettlementType: settlement,
      },
      select: { date: true, otMinutesCalculated: true, otMinutesApproved: true },
      orderBy: { date: 'desc' },
      take: 120,
    }),
    prisma.otConversionRequest.findMany({ where: { employeeId, status: 'pending' }, select: { workedDate: true } }),
  ]);
  const pending = new Set(requests.map((r) => iso(r.workedDate)));

  const days: ConvertibleDay[] = [];
  for (const r of rows) {
    if (pending.has(iso(r.date))) continue;
    const check = await loadConvertibleRow(employeeId, r.date, direction);
    if ('error' in check) continue;
    days.push({ date: iso(r.date), direction, currentSettlement: settlement, otMinutes: r.otMinutesApproved ?? r.otMinutesCalculated });
  }
  return { otEligible, days };
}

export async function validateNewRequest(employeeId: number, workedDate: Date): Promise<Fail | { direction: ConversionDirection }> {
  const direction = directionFor(await isOtEligible(employeeId));
  const dup = await prisma.otConversionRequest.findFirst({ where: { employeeId, workedDate, status: 'pending' }, select: { id: true } });
  if (dup) return { error: 'A conversion request for that day is already pending' };
  const check = await loadConvertibleRow(employeeId, workedDate, direction);
  if ('error' in check) return { error: check.error };
  return { direction };
}

/** HR approval: re-validate (payroll may have been approved meanwhile), flip the settlement, move the balance. */
export async function approveConversion(requestId: number, userId: number): Promise<(Fail & { status: number }) | { ok: true }> {
  const req = await prisma.otConversionRequest.findUnique({ where: { id: requestId } });
  if (!req) return { error: 'Request not found', status: 404 };
  if (req.status !== 'pending') return { error: `Request is already ${req.status}`, status: 409 };
  const direction = req.direction as ConversionDirection;

  const check = await loadConvertibleRow(req.employeeId, req.workedDate, direction);
  if ('error' in check) return { error: check.error, status: 409 };
  const { row } = check;
  const actor = { userId, changedBySource: 'manual' };

  if (direction === 'OT_TO_COMPOFF') {
    const emp = await prisma.employee.findUnique({ where: { id: req.employeeId }, select: { companyId: true } });
    const coDays = emp ? await compOffDaysEarned(emp.companyId, req.employeeId, req.workedDate) : 1;
    await grantCompOff(req.employeeId, req.workedDate, coDays);
    await creditCompOff(req.employeeId, coDays, req.workedDate, 'OT_CONVERSION', req.id, `OT converted to comp-off for ${iso(req.workedDate)}`);
    await upsertDailyAttendanceWithHistory(
      prisma,
      req.employeeId,
      req.workedDate,
      { otSettlementType: 'COMP_OFF', otMinutesApproved: null, otHrActionByUserId: userId, otHrActionAt: new Date() },
      actor
    );
  } else {
    // The days this day earned (Leave Policy hour slabs; 1 without slabs).
    const emp = await prisma.employee.findUnique({ where: { id: req.employeeId }, select: { companyId: true } });
    const coDays = emp ? await compOffDaysEarned(emp.companyId, req.employeeId, req.workedDate) : 1;
    const debited = coDays > 0 ? await debitCompOff(req.employeeId, coDays, req.workedDate, 'OT_CONVERSION', req.id, `Comp-off converted to OT for ${iso(req.workedDate)}`) : 0;
    if (coDays > 0 && debited < coDays) return { error: 'The comp-off day has already been used, so it cannot be converted to OT', status: 409 };
    await revokeCompOffLeaveBalance(req.employeeId, req.workedDate, coDays);
    await upsertDailyAttendanceWithHistory(
      prisma,
      req.employeeId,
      req.workedDate,
      { otSettlementType: 'OT', otMinutesApproved: row.otMinutesCalculated, otHrActionByUserId: userId, otHrActionAt: new Date() },
      actor
    );
  }

  await prisma.otConversionRequest.update({
    where: { id: req.id },
    data: { status: 'approved', decidedByUserId: userId, decidedAt: new Date() },
  });
  return { ok: true };
}

export async function rejectConversion(requestId: number, userId: number, reason: string | undefined): Promise<(Fail & { status: number }) | { ok: true }> {
  const req = await prisma.otConversionRequest.findUnique({ where: { id: requestId } });
  if (!req) return { error: 'Request not found', status: 404 };
  if (req.status !== 'pending') return { error: `Request is already ${req.status}`, status: 409 };
  await prisma.otConversionRequest.update({
    where: { id: req.id },
    data: { status: 'rejected', decidedByUserId: userId, decidedAt: new Date(), rejectionReason: reason ?? null },
  });
  return { ok: true };
}

/** Reverse of grantCompOff: take one day off the COMPOFF leave balance that leave applications read. */
async function revokeCompOffLeaveBalance(employeeId: number, earnedOn: Date, days = 1): Promise<void> {
  const compOff = await prisma.leaveMaster.findUnique({ where: { code: 'COMPOFF' } });
  if (!compOff) return;
  const year = earnedOn.getUTCFullYear();
  const existing = await prisma.leaveBalance.findUnique({
    where: { employeeId_leaveMasterId_year: { employeeId, leaveMasterId: compOff.id, year } },
  });
  if (!existing) return;
  const accrued = Math.max(0, Number(existing.accrued) - days);
  const closingBalance = Number(existing.openingBalance) + accrued - Number(existing.availed) + Number(existing.adjusted);
  await prisma.leaveBalance.update({ where: { id: existing.id }, data: { accrued, closingBalance } });
}
