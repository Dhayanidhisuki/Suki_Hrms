/**
 * HR keying leave in, or changing it, on an employee's behalf (Leave Entry
 * page). Both land the record in `approved` straight away, running the same
 * approval chain every other path uses (finalizeApproval.ts): balance ledger,
 * one DailyAttendance row per working day, monthly summary refresh.
 *
 * Editing an approved leave is reverse-then-reapply: cancelLeaveApplication
 * puts attendance and balance back, the new values are validated against that
 * restored state, then the chain runs again. The two halves are separate
 * transactions, so if the new values are refused the original is re-applied
 * (restoreOriginal) — HR never ends up with the old leave silently gone.
 */

import { prisma } from '@/lib/prisma';
import type { LeaveApplication } from '@prisma/client';
import { getAttendanceLockInRange } from '@/lib/attendanceFreeze';
import { cancelLeaveApplication } from '@/lib/leave/cancel';
import {
  checkCanApprove,
  commitLeaveApproval,
  planFor,
  LeaveApprovalError,
  type LeaveApprovalBlock,
  type LeaveApprovalTarget,
} from '@/lib/leave/finalizeApproval';
import { validateLeaveSubmission } from '@/lib/leave/submission';
import { audit } from '@/lib/platform/audit/service';
import { notifyEssRequest, formatPeriod } from '@/lib/ess/notifyRequest';

type LeaveMasterLite = { code: string; isPaid: boolean; countSandwichedNonWorking: boolean };
type AppWithMaster = LeaveApplication & { leaveMaster: LeaveMasterLite };

export function targetFor(app: LeaveApplication, master: LeaveMasterLite, companyId: number): LeaveApprovalTarget {
  return {
    id: app.id,
    companyId,
    employeeId: app.employeeId,
    leaveMasterId: app.leaveMasterId,
    fromDate: app.fromDate,
    toDate: app.toDate,
    numberOfDays: Number(app.numberOfDays),
    isHalfDay: app.isHalfDay,
    leaveCode: master.code,
    isPaid: master.isPaid,
    countSandwichedNonWorking: master.countSandwichedNonWorking,
  };
}

/**
 * Runs the approval guards and commit for a row already sitting in
 * `pending_hr`. Returns the block when a guard refuses; the row is untouched
 * in that case and the caller decides whether to delete or revert it.
 */
export async function approveAsHr(target: LeaveApprovalTarget, userId: number | null): Promise<LeaveApprovalBlock | null> {
  const plan = await planFor(target);
  const blocked = await checkCanApprove(target, plan);
  if (blocked) return blocked;
  try {
    await commitLeaveApproval(target, plan, userId);
  } catch (err) {
    if (err instanceof LeaveApprovalError) return err.block;
    throw err;
  }
  return null;
}

export type HrLeaveResult =
  | { ok: true; application: LeaveApplication }
  | { ok: false; status: 400 | 404 | 409 | 500; error: string };

/** Creates an HR-entered leave and approves it in one go. */
export async function createApprovedLeave(input: {
  companyId: number;
  userId: number | null;
  employeeId: number;
  leaveMasterId: number;
  fromDate: Date;
  toDate: Date;
  isHalfDay: boolean;
  reason: string | null | undefined;
  plan: { count: number; calendarDays: number; nonWorkingCounted: number };
  leaveMaster: LeaveMasterLite;
}): Promise<HrLeaveResult> {
  const record = await prisma.leaveApplication.create({
    data: {
      employeeId: input.employeeId,
      leaveMasterId: input.leaveMasterId,
      companyId: input.companyId,
      fromDate: input.fromDate,
      toDate: input.toDate,
      numberOfDays: input.plan.count,
      calendarDays: input.plan.calendarDays,
      nonWorkingDaysCounted: input.plan.nonWorkingCounted,
      isHalfDay: input.isHalfDay,
      reason: input.reason ?? null,
      status: 'pending_hr',
      entryMode: 'HR_ENTRY',
      createdByUserId: input.userId,
    },
  });

  let blocked: LeaveApprovalBlock | null;
  try {
    blocked = await approveAsHr(targetFor(record, input.leaveMaster, input.companyId), input.userId);
  } catch (err) {
    await prisma.leaveApplication.delete({ where: { id: record.id } }).catch(() => {});
    throw err;
  }
  if (blocked) {
    // Nothing was written by the approval chain, so the half-made row goes.
    await prisma.leaveApplication.delete({ where: { id: record.id } });
    return { ok: false, status: 409, error: blocked.message };
  }

  const approved = await prisma.leaveApplication.findUniqueOrThrow({ where: { id: record.id } });
  await audit({
    companyId: input.companyId,
    entityType: 'LeaveApplication',
    entityId: approved.id,
    action: 'HR_ENTRY',
    actor: { userId: input.userId, source: 'user', onBehalfOfEmployeeId: input.employeeId },
    after: snapshot(approved),
    remark: input.reason ?? null,
  });
  await notifyEssRequest({
    companyId: input.companyId,
    kind: 'LEAVE',
    action: 'APPROVED',
    employeeId: input.employeeId,
    requestId: approved.id,
    period: formatPeriod(approved.fromDate, approved.toDate),
    reason: 'Entered by HR',
    linkPath: '/ess/leave',
  });
  return { ok: true, application: approved };
}

export interface HrEditInput {
  leaveMasterId?: number;
  fromDate?: Date;
  toDate?: Date;
  isHalfDay?: boolean;
  reason?: string | null;
  status?: 'approved' | 'cancelled';
  remark?: string | null;
}

function snapshot(a: LeaveApplication) {
  return {
    leaveMasterId: a.leaveMasterId,
    fromDate: a.fromDate.toISOString().slice(0, 10),
    toDate: a.toDate.toISOString().slice(0, 10),
    numberOfDays: Number(a.numberOfDays),
    isHalfDay: a.isHalfDay,
    reason: a.reason,
    status: a.status,
  };
}

const LIVE = ['pending_manager', 'pending_hr', 'approved'];

/** Edits any leave record of the company; see the file header for how. */
export async function editLeaveApplication(
  applicationId: number,
  companyId: number,
  userId: number | null,
  input: HrEditInput
): Promise<HrLeaveResult> {
  const app: AppWithMaster | null = await prisma.leaveApplication.findFirst({
    where: { id: applicationId, employee: { companyId, deletedAt: null } },
    include: { leaveMaster: { select: { code: true, isPaid: true, countSandwichedNonWorking: true } } },
  });
  if (!app) return { ok: false, status: 404, error: 'Leave application not found' };

  const wantStatus = input.status ?? 'approved';
  // Admin Revoke (2026-12-02) is final: a revoked leave is never re-approved by an edit.
  if (app.status === 'revoked' && wantStatus === 'approved') {
    return { ok: false, status: 409, error: 'This leave was revoked by an Admin and cannot be approved again — enter a new leave instead.' };
  }
  const before = snapshot(app);
  const wasLive = LIVE.includes(app.status);

  // Only the reason changes on a record that stays cancelled/rejected.
  if (!wasLive && wantStatus === 'cancelled') {
    const updated = await prisma.leaveApplication.update({
      where: { id: app.id },
      data: { reason: input.reason !== undefined ? input.reason : app.reason, entryMode: 'HR_EDIT' },
    });
    await auditEdit(companyId, userId, app, before, updated, input.remark);
    return { ok: true, application: updated };
  }

  const isHalfDay = input.isHalfDay ?? app.isHalfDay;
  const fromDate = input.fromDate ?? app.fromDate;
  const toDate = isHalfDay ? fromDate : (input.toDate ?? app.toDate);
  const leaveMasterId = input.leaveMasterId ?? app.leaveMasterId;
  const reason = input.reason !== undefined ? input.reason : app.reason;

  if (wantStatus === 'approved') {
    // Refuse before reversing anything when the new dates sit in a locked month.
    const lock = await getAttendanceLockInRange(app.employeeId, fromDate, toDate);
    if (lock) return { ok: false, status: 409, error: lock.message };
  }

  if (wasLive) {
    const cancelled = await cancelLeaveApplication(app, companyId, userId);
    if (!cancelled.ok) return { ok: false, status: cancelled.status, error: cancelled.error };
  }

  if (wantStatus === 'cancelled') {
    const updated = await prisma.leaveApplication.update({
      where: { id: app.id },
      data: { reason, entryMode: 'HR_EDIT' },
    });
    await auditEdit(companyId, userId, app, before, updated, input.remark);
    return { ok: true, application: updated };
  }

  const checked = await validateLeaveSubmission({ companyId, employeeId: app.employeeId, leaveMasterId, fromDate, toDate, isHalfDay });
  if (!checked.ok) {
    const lost = await restoreOriginal(app, companyId, userId, wasLive);
    return { ok: false, status: lost ? 500 : checked.status, error: lost ?? checked.error };
  }

  const updated = await prisma.leaveApplication.update({
    where: { id: app.id },
    data: {
      leaveMasterId,
      fromDate: checked.fromDate,
      toDate: checked.toDate,
      isHalfDay,
      reason,
      numberOfDays: checked.plan.count,
      calendarDays: checked.plan.calendarDays,
      nonWorkingDaysCounted: checked.plan.nonWorkingCounted,
      status: 'pending_hr',
      entryMode: 'HR_EDIT',
      cancelledAt: null,
      cancelledByUserId: null,
      approvedAt: null,
      approvedByUserId: null,
      rejectionReason: null,
      daysReversed: 0,
      reversalNote: null,
    },
  });

  const newMaster = await prisma.leaveMaster.findUniqueOrThrow({
    where: { id: leaveMasterId },
    select: { code: true, isPaid: true, countSandwichedNonWorking: true },
  });
  const blocked = await approveAsHr(targetFor(updated, newMaster, companyId), userId);
  if (blocked) {
    const lost = await restoreOriginal(app, companyId, userId, wasLive);
    return { ok: false, status: lost ? 500 : 409, error: lost ?? blocked.message };
  }

  const final = await prisma.leaveApplication.findUniqueOrThrow({ where: { id: app.id } });
  await auditEdit(companyId, userId, app, before, final, input.remark);
  await notifyEssRequest({
    companyId,
    kind: 'LEAVE',
    action: 'APPROVED',
    employeeId: app.employeeId,
    requestId: app.id,
    period: formatPeriod(final.fromDate, final.toDate),
    reason: 'Updated by HR',
    linkPath: '/ess/leave',
  });
  return { ok: true, application: final };
}

/**
 * Puts the record back to what it was before a refused edit: original values,
 * original status, and — if it had been approved — attendance and balance
 * re-applied. Returns an error message only when even that fails.
 */
async function restoreOriginal(app: AppWithMaster, companyId: number, userId: number | null, wasLive: boolean): Promise<string | null> {
  const reapply = app.status === 'approved';
  const reverted = await prisma.leaveApplication.update({
    where: { id: app.id },
    data: {
      leaveMasterId: app.leaveMasterId,
      fromDate: app.fromDate,
      toDate: app.toDate,
      isHalfDay: app.isHalfDay,
      reason: app.reason,
      numberOfDays: app.numberOfDays,
      calendarDays: app.calendarDays,
      nonWorkingDaysCounted: app.nonWorkingDaysCounted,
      status: wasLive ? (reapply ? 'pending_hr' : app.status) : app.status,
      cancelledAt: app.cancelledAt,
      cancelledByUserId: app.cancelledByUserId,
      approvedAt: app.approvedAt,
      approvedByUserId: app.approvedByUserId,
      rejectionReason: app.rejectionReason,
      daysReversed: app.daysReversed,
      reversalNote: app.reversalNote,
      entryMode: app.entryMode,
    },
  });
  if (!wasLive || !reapply) return null;
  const blocked = await approveAsHr(targetFor(reverted, app.leaveMaster, companyId), userId);
  return blocked
    ? `The change was refused and the original leave could not be re-applied either (${blocked.message}). Application #${app.id} is left pending HR approval — approve it from Leave Approval.`
    : null;
}

async function auditEdit(
  companyId: number,
  userId: number | null,
  app: LeaveApplication,
  before: ReturnType<typeof snapshot>,
  after: LeaveApplication,
  remark: string | null | undefined
) {
  await audit({
    companyId,
    entityType: 'LeaveApplication',
    entityId: app.id,
    action: 'HR_EDIT',
    actor: { userId, source: 'user', onBehalfOfEmployeeId: app.employeeId },
    before,
    after: snapshot(after),
    remark: remark ?? null,
  });
}
