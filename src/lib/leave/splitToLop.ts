/**
 * HR converting SOME days of an already-approved leave to LOP (BRD: e.g. an
 * employee applies 4 days from ESS, HR decides 2 of those days should be
 * unpaid). The picked days can be any subset of the application's linked
 * attendance days, not just a contiguous block at one end.
 *
 * Shape of the result (per the 2026-10-08 decision): the original
 * application shrinks — numberOfDays drops by what moved, and fromDate/toDate
 * re-bound to whatever attendance days are still linked to it (same
 * "numberOfDays is the authoritative count, not the calendar span" precedent
 * commitLeaveApproval's conflict-resolve path already set) — and a second,
 * already-approved LeaveApplication is created against the company's LOP
 * leave type for exactly the converted days. Both rows stay visible in Leave
 * Records, so HR gets a trail of what changed, not a silently edited total.
 */

import { prisma } from '@/lib/prisma';
import { refreshLeaveLapse } from '@/lib/leaveAccrual';
import type { LeaveApplication } from '@prisma/client';
import { upsertDailyAttendanceWithHistory } from '@/lib/attendanceHistory';
import { refreshSummariesForCalendarMonth } from '@/lib/biometricConversion';
import { getAttendanceLockInRange } from '@/lib/attendanceFreeze';
import { LEAVE_TX_OPTS, utcMidnight } from '@/lib/leave/leaveDays';
import { audit } from '@/lib/platform/audit/service';
import { notifyEssRequest, formatPeriod } from '@/lib/ess/notifyRequest';
import { policyActive } from '@/lib/leave/policy';

export type SplitToLopResult =
  | { ok: true; original: LeaveApplication; lopApplication: LeaveApplication }
  | { ok: false; status: 400 | 404 | 409; error: string };

export async function splitLeaveDaysToLop(
  applicationId: number,
  companyId: number,
  userId: number | null,
  requestedDates: Date[],
  reason: string | null | undefined
): Promise<SplitToLopResult> {
  const app = await prisma.leaveApplication.findFirst({
    where: { id: applicationId, employee: { companyId, deletedAt: null } },
    include: { leaveMaster: { select: { id: true, code: true, name: true, isPaid: true } } },
  });
  if (!app) return { ok: false, status: 404, error: 'Leave application not found' };
  if (app.status !== 'approved') return { ok: false, status: 400, error: 'Only an approved leave can be partly converted to LOP' };
  if (!app.leaveMaster.isPaid) return { ok: false, status: 400, error: `${app.leaveMaster.name} is already unpaid` };
  if (app.leaveMaster.code === 'COMPOFF') return { ok: false, status: 400, error: 'Comp-off cannot be converted to LOP — cancel it instead' };

  const lop = await prisma.leaveMaster.findFirst({ where: { code: 'LOP', isActive: true, deletedAt: null } });
  if (!lop) return { ok: false, status: 400, error: 'No active "LOP" leave type is configured — add one in Leave Masters first' };

  const wanted = new Set(requestedDates.map((d) => utcMidnight(d).getTime()));
  if (wanted.size === 0) return { ok: false, status: 400, error: 'Pick at least one date to convert' };

  const linkedRows = await prisma.dailyAttendance.findMany({
    where: { leaveApplicationId: applicationId, employeeId: app.employeeId },
    orderBy: { date: 'asc' },
  });
  const selected = linkedRows.filter((r) => wanted.has(r.date.getTime()));
  if (selected.length !== wanted.size) {
    return { ok: false, status: 400, error: 'One or more selected dates are not part of this leave application' };
  }
  const notConvertible = selected.find((r) => !['Leave', 'HalfDay'].includes(r.status));
  if (notConvertible) {
    return { ok: false, status: 400, error: `${notConvertible.date.toISOString().slice(0, 10)} is not a leave day on this application (status ${notConvertible.status})` };
  }

  const remaining = linkedRows.filter((r) => !wanted.has(r.date.getTime()));
  if (remaining.length === 0) {
    return { ok: false, status: 400, error: 'Every day on this application was selected — use Edit to change the whole leave to LOP instead' };
  }

  const dayUnits = selected.reduce((sum, r) => sum + (r.status === 'HalfDay' ? 0.5 : 1), 0);
  const allDates = [...wanted].map((t) => new Date(t));
  const lockFrom = allDates.reduce((a, b) => (b < a ? b : a));
  const lockTo = allDates.reduce((a, b) => (b > a ? b : a));
  const lock = await getAttendanceLockInRange(app.employeeId, lockFrom, lockTo);
  if (lock) return { ok: false, status: 409, error: lock.message };

  const year = app.fromDate.getUTCFullYear();
  const touchedMonths = new Set<string>();
  const beforeSnapshot = { numberOfDays: Number(app.numberOfDays), fromDate: app.fromDate.toISOString().slice(0, 10), toDate: app.toDate.toISOString().slice(0, 10) };

  const result = await prisma.$transaction(async (tx) => {
    // Refund the paid-leave balance for exactly the converted days.
    await tx.leaveBalance.updateMany({
      where: { employeeId: app.employeeId, leaveMasterId: app.leaveMasterId, year },
      data: { availed: { decrement: dayUnits }, closingBalance: { increment: dayUnits } },
    });

    const newRemaining = remaining.map((r) => r.date).sort((a, b) => a.getTime() - b.getTime());
    const newFrom = newRemaining[0];
    const newTo = newRemaining[newRemaining.length - 1];
    const updatedOriginal = await tx.leaveApplication.update({
      where: { id: app.id },
      data: {
        numberOfDays: Number(app.numberOfDays) - dayUnits,
        fromDate: newFrom,
        toDate: newTo,
        isHalfDay: newRemaining.length === 1 && remaining[0].status === 'HalfDay',
      },
    });

    const lopApp = await tx.leaveApplication.create({
      data: {
        employeeId: app.employeeId,
        leaveMasterId: lop.id,
        companyId,
        fromDate: lockFrom,
        toDate: lockTo,
        numberOfDays: dayUnits,
        isHalfDay: selected.length === 1 && selected[0].status === 'HalfDay',
        reason: reason ?? `Converted from leave #${app.id} (${app.leaveMaster.name}) by HR`,
        status: 'approved',
        approvedByUserId: userId,
        approvedAt: new Date(),
        entryMode: 'HR_EDIT',
        createdByUserId: userId,
      },
    });

    for (const row of selected) {
      await upsertDailyAttendanceWithHistory(
        tx,
        app.employeeId,
        row.date,
        {
          leaveApplicationId: lopApp.id,
          leaveDayKind: row.leaveDayKind ?? 'FULL',
          status: 'LOP',
          source: 'manual',
          remarks: `Converted to LOP from leave #${app.id} by HR`,
        },
        { userId, changedBySource: 'manual' }
      );
      touchedMonths.add(`${row.date.getUTCFullYear()}-${row.date.getUTCMonth() + 1}`);
    }

    return { updatedOriginal, lopApp };
  }, LEAVE_TX_OPTS);

  for (const key of touchedMonths) {
    const [y, m] = key.split('-').map(Number);
    await refreshSummariesForCalendarMonth(app.employeeId, y, m);
  }
  await refreshLeaveLapse(app.employeeId, app.leaveMasterId, app.fromDate);

  await audit({
    companyId,
    entityType: 'LeaveApplication',
    entityId: app.id,
    action: 'HR_SPLIT_TO_LOP',
    actor: { userId, source: 'user', onBehalfOfEmployeeId: app.employeeId },
    before: beforeSnapshot,
    after: { numberOfDays: Number(result.updatedOriginal.numberOfDays), fromDate: result.updatedOriginal.fromDate.toISOString().slice(0, 10), toDate: result.updatedOriginal.toDate.toISOString().slice(0, 10) },
    remark: reason ?? null,
  });
  await audit({
    companyId,
    entityType: 'LeaveApplication',
    entityId: result.lopApp.id,
    action: 'HR_SPLIT_FROM_APPLICATION',
    actor: { userId, source: 'user', onBehalfOfEmployeeId: app.employeeId },
    after: { fromApplicationId: app.id, numberOfDays: dayUnits },
    remark: reason ?? null,
  });

  await notifyEssRequest({
    companyId,
    kind: 'LEAVE',
    action: 'APPROVED',
    employeeId: app.employeeId,
    requestId: result.lopApp.id,
    period: formatPeriod(result.lopApp.fromDate, result.lopApp.toDate),
    reason: `${dayUnits} day(s) of your ${app.leaveMaster.name} were changed to Loss of Pay by HR`,
    linkPath: '/ess/leave',
  });

  return { ok: true, original: result.updatedOriginal, lopApplication: result.lopApp };
}

/**
 * Leave Policy "extra days become LOP" (LeaveMaster.negativeMode = LOP): run
 * right after an approval commits. When the approval left this year's balance
 * below zero, the last whole days of the leave move to LOP until it is back to
 * zero or above — through splitLeaveDaysToLop, so the trail is the same as an
 * HR split. When every day is short, the whole leave becomes LOP.
 * Does nothing unless the type's policy is on for the leave's start date.
 */
export async function settleShortBalanceAsLop(applicationId: number, companyId: number, userId: number | null): Promise<void> {
  const app = await prisma.leaveApplication.findUnique({
    where: { id: applicationId },
    include: { leaveMaster: { select: { code: true, name: true, isPaid: true, negativeMode: true, policyEffectiveFrom: true } } },
  });
  if (!app || app.status !== 'approved' || !app.leaveMaster.isPaid || app.leaveMaster.code === 'COMPOFF') return;
  if (app.leaveMaster.negativeMode !== 'LOP' || !policyActive(app.leaveMaster, app.fromDate)) return;
  const balance = await prisma.leaveBalance.findUnique({
    where: { employeeId_leaveMasterId_year: { employeeId: app.employeeId, leaveMasterId: app.leaveMasterId, year: app.fromDate.getUTCFullYear() } },
  });
  const closing = balance ? Number(balance.closingBalance) : 0;
  if (closing >= 0) return;

  const rows = await prisma.dailyAttendance.findMany({
    where: { leaveApplicationId: app.id, employeeId: app.employeeId, status: { in: ['Leave', 'HalfDay'] } },
    orderBy: { date: 'desc' },
    select: { date: true, status: true },
  });
  const reason = `Balance short — extra days are LOP (Leave Policy, leave #${app.id})`;
  let need = -closing;
  const pick: Date[] = [];
  for (const r of rows) {
    if (need <= 0) break;
    pick.push(r.date);
    need -= r.status === 'HalfDay' ? 0.5 : 1;
  }
  if (pick.length === 0) return;
  if (pick.length < rows.length) {
    const res = await splitLeaveDaysToLop(app.id, companyId, userId, pick, reason);
    if (!res.ok) console.error(`[leave-policy] LOP split for leave #${app.id} failed: ${res.error}`);
    return;
  }
  await convertWholeLeaveToLop(app.id, companyId, userId, reason);
}

/** Every day of an approved paid leave becomes LOP: balance refunded, the application moves to the LOP type. */
async function convertWholeLeaveToLop(applicationId: number, companyId: number, userId: number | null, reason: string): Promise<void> {
  const app = await prisma.leaveApplication.findUnique({ where: { id: applicationId }, include: { leaveMaster: { select: { name: true } } } });
  const lop = await prisma.leaveMaster.findFirst({ where: { code: 'LOP', isActive: true, deletedAt: null } });
  if (!app || !lop) {
    console.error(`[leave-policy] leave #${applicationId}: no active LOP leave type — balance left negative`);
    return;
  }
  const days = Number(app.numberOfDays);
  const year = app.fromDate.getUTCFullYear();
  const rows = await prisma.dailyAttendance.findMany({ where: { leaveApplicationId: app.id, employeeId: app.employeeId } });
  const touchedMonths = new Set<string>();
  await prisma.$transaction(async (tx) => {
    await tx.leaveBalance.updateMany({
      where: { employeeId: app.employeeId, leaveMasterId: app.leaveMasterId, year },
      data: { availed: { decrement: days }, closingBalance: { increment: days } },
    });
    await tx.leaveApplication.update({ where: { id: app.id }, data: { leaveMasterId: lop.id, reversalNote: reason.slice(0, 500) } });
    for (const row of rows) {
      if (!['Leave', 'HalfDay'].includes(row.status)) continue;
      await upsertDailyAttendanceWithHistory(
        tx,
        app.employeeId,
        row.date,
        { status: 'LOP', source: 'manual', remarks: `LOP — ${app.leaveMaster.name} balance short (leave #${app.id})` },
        { userId, changedBySource: 'manual' }
      );
      touchedMonths.add(`${row.date.getUTCFullYear()}-${row.date.getUTCMonth() + 1}`);
    }
  }, LEAVE_TX_OPTS);
  for (const key of touchedMonths) {
    const [y, m] = key.split('-').map(Number);
    await refreshSummariesForCalendarMonth(app.employeeId, y, m);
  }
  await refreshLeaveLapse(app.employeeId, app.leaveMasterId, app.fromDate);
  await audit({
    companyId,
    entityType: 'LeaveApplication',
    entityId: app.id,
    action: 'POLICY_SHORT_BALANCE_LOP',
    actor: { userId, source: 'user', onBehalfOfEmployeeId: app.employeeId },
    before: { leaveMasterId: app.leaveMasterId, numberOfDays: days },
    after: { leaveMasterId: lop.id },
    remark: reason,
  });
}
