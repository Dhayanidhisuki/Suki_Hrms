/**
 * Admin Revoke of an APPROVED workforce request (user decision 2026-12-02).
 *
 * Only a Company Admin / super admin may revoke (same rule as
 * src/lib/adminApproval.ts). A revoke:
 *   - needs a reason (3–500 characters);
 *   - is refused when any day it touches is in a frozen / Ready-for-Payroll /
 *     payroll-processed month (reopen the month first);
 *   - is refused on the admin's own request (same as self-approval);
 *   - puts everything the approval changed back (attendance days, balances,
 *     comp-off credits, allowances) — each type's route does its own undo;
 *   - sets the request's status to 'revoked' (final), writes an AuditLog row
 *     with the reason, and notifies the employee (<KIND>_REVOKED).
 *
 * Routes: POST /api/workforce/<type>/[id]/revoke  { reason }
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import type { DailyAttendance, Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { isAdminRequest } from './adminApproval';
import { getCompanyId } from './companyScope';
import { getAttendanceLockInRange, lockResponse } from './attendanceFreeze';
import { refuseSelfApproval } from './selfApproval';
import { audit } from './platform/audit/service';
import { buildRestoreContext, type RestoreContext } from './leave/leaveDays';
import { deriveStatusAndMinutes, resolveDailyShiftWithOverride } from './biometricConversion';
import { upsertDailyAttendanceWithHistory } from './attendanceHistory';
import { earliestIn, latestOut, istWallClock, utcMidnight } from './attendancePunch';

type Db = Prisma.TransactionClient | typeof prisma;

export const REVOKED_STATUS = 'revoked';

/** History actor for a day a revoke put back — a machine write, so later punches still supersede it. */
export const REVOKE_CHANGED_BY = 'system_revoke';

export const revokeBodySchema = z.object({
  reason: z.string().trim().min(3, 'Enter a reason of at least 3 characters.').max(500),
});

export type RevokeGate =
  | { ok: true; userId: number; companyId: number; reason: string }
  | { ok: false; response: NextResponse };

/** Auth + admin + company + reason. Call first in every revoke route. */
export async function revokeGate(request: NextRequest): Promise<RevokeGate> {
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) {
    return { ok: false, response: NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 }) };
  }
  if (!isAdminRequest(request)) {
    return { ok: false, response: NextResponse.json({ error: 'Only an Admin can revoke an approved request.' }, { status: 403 }) };
  }
  const scope = getCompanyId(request);
  if ('error' in scope) return { ok: false, response: scope.error };
  const parsed = revokeBodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    const msg = parsed.error.issues[0]?.message ?? 'A reason is required to revoke.';
    return { ok: false, response: NextResponse.json({ error: msg }, { status: 400 }) };
  }
  return { ok: true, userId, companyId: scope.companyId, reason: parsed.data.reason };
}

/** 403 when the admin is revoking their own request. */
export async function refuseSelfRevoke(request: NextRequest, subjectEmployeeId: number): Promise<NextResponse | null> {
  const res = await refuseSelfApproval(request, subjectEmployeeId);
  if (!res) return null;
  return NextResponse.json({ error: 'You cannot revoke your own request.' }, { status: 403 });
}

/** 409 when any salary month between `from` and `to` is frozen / handed to payroll / paid. */
export async function revokeLockError(employeeId: number, from: Date, to: Date = from): Promise<NextResponse | null> {
  const lock = await getAttendanceLockInRange(employeeId, from, to);
  return lock ? lockResponse(lock) : null;
}

/** 409 for anything not currently approved. */
export function notApprovedError(status: string): NextResponse {
  return NextResponse.json({ error: `Only an approved request can be revoked — this one is ${status}.` }, { status: 409 });
}

/** The revoke reason, in the text shown where a rejection reason normally appears. */
export function revokeNote(reason: string): string {
  return `Revoked by Admin: ${reason}`.slice(0, 500);
}

/** Append-only audit row for the revoke (never throws). */
export async function logRevoke(
  input: { companyId: number; entityType: string; entityId: number; userId: number; reason: string; before?: unknown; after?: unknown },
  db: Db = prisma
): Promise<void> {
  await audit(
    {
      companyId: input.companyId,
      entityType: input.entityType,
      entityId: input.entityId,
      action: 'REVOKE',
      actor: { userId: input.userId, source: 'user' },
      before: input.before,
      after: input.after,
      remark: input.reason,
    },
    db
  );
}

export { buildRestoreContext, type RestoreContext };

/**
 * Re-derive one attendance day from what the employee actually did, for undoing
 * an approval that wrote the day (WFH, On-Duty, Mis-punch, ...):
 *   1. captured punches (AttendanceSourceDay: device / app / web) → derived status;
 *   2. weekly off / holiday → that status;
 *   3. otherwise Absent (finalize may later make it LOP, as for any absence);
 *      a FUTURE day (after today, IST) with no punches is removed instead and
 *      'Cleared' returned — it is blank again, as before the approval.
 * Leave-linked days are left alone (a leave owns them). Written through
 * upsertDailyAttendanceWithHistory, so the previous value stays in history.
 * Returns the new status, or null when the day was skipped.
 *
 * Written as a MACHINE result (history changedBySource 'system_revoke', a
 * no-punch day source 'SYSTEM_AUTO', like finalize's blank days), never
 * 'manual': the attendance merge and the device sync treat 'manual' as a human
 * decision and never overwrite it, so a revoked future WFH / On-Duty day
 * would otherwise stay Absent after the employee comes in and punches.
 *
 * The day's shift is resolved through the global client, not `db`: a caller
 * that changes the day's shift override inside the same transaction must
 * call this after commit (the shift-change revoke does).
 */
export async function restoreDayFromEvidence(
  db: Db,
  employeeId: number,
  date: Date,
  ctx: RestoreContext,
  remark: string,
  extra: Partial<Pick<DailyAttendance, 'otApprovalStatus' | 'otMinutesApproved' | 'otSettlementType'>> = {}
): Promise<string | null> {
  const row = await db.dailyAttendance.findFirst({ where: { employeeId, date }, select: { leaveApplicationId: true } });
  if (row?.leaveApplicationId) return null;

  const sources = await db.attendanceSourceDay.findMany({ where: { employeeId, date }, select: { source: true, inTime: true, outTime: true } });
  const first = earliestIn(sources);
  const last = latestOut(sources);
  const inTime = first?.inTime ?? null;
  const outTime = last?.outTime ?? null;
  const actor = { userId: ctx.userId, changedBySource: REVOKE_CHANGED_BY };
  const ymd = date.toISOString().slice(0, 10);

  if (inTime || outTime) {
    const shift = await resolveDailyShiftWithOverride(employeeId, date, ctx.shiftConfig);
    const derived = deriveStatusAndMinutes(null, inTime, outTime, shift, ctx.shiftConfig.otThresholdMinutes, ctx.shiftConfig.maxOtMinutesPerDay, ctx.shiftConfig.overtimeAllowed);
    const status = inTime && outTime ? derived.status : 'MissingPunch';
    const worked = status !== 'Absent';
    await upsertDailyAttendanceWithHistory(
      db,
      employeeId,
      date,
      {
        status,
        inTime,
        outTime,
        workingMinutes: derived.workingMinutes,
        lateMinutes: derived.lateMinutes,
        earlyOutMinutes: derived.earlyOutMinutes,
        otMinutesCalculated: derived.otMinutes,
        shiftMasterId: shift.shiftMasterId,
        isWeeklyOffWorked: worked && ctx.weeklyOff.isWeeklyOff(employeeId, date),
        isHolidayWorked: worked && ctx.holidays.has(ymd),
        source: (inTime ? first?.source : last?.source) ?? 'SYSTEM_AUTO',
        remarks: remark,
        ...extra,
      },
      actor
    );
    return status;
  }

  const future = ymd > utcMidnight(istWallClock(new Date())).toISOString().slice(0, 10);
  const status = ctx.weeklyOff.isWeeklyOff(employeeId, date) ? 'WeeklyOff' : ctx.holidays.has(ymd) ? 'Holiday' : 'Absent';
  await upsertDailyAttendanceWithHistory(
    db,
    employeeId,
    date,
    {
      status,
      inTime: null,
      outTime: null,
      workingMinutes: 0,
      lateMinutes: 0,
      earlyOutMinutes: 0,
      otMinutesCalculated: 0,
      source: 'SYSTEM_AUTO',
      remarks: remark,
      ...extra,
    },
    actor
  );
  if (future) {
    // A day that has not happened yet goes back to blank, like any other
    // future day — not "Absent". The write above put the approved values
    // (e.g. WFH Present) into DailyAttendanceHistory first, so the trail stays.
    await db.dailyAttendance.deleteMany({ where: { employeeId, date } });
    return 'Cleared';
  }
  return status;
}

/** Every UTC date from `from` to `to`, inclusive. */
export function eachDay(from: Date, to: Date): Date[] {
  const out: Date[] = [];
  const cursor = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()));
  const end = new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate()));
  while (cursor <= end) {
    out.push(new Date(cursor));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return out;
}
