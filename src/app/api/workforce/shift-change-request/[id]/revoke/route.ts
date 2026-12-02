/**
 * POST /api/workforce/shift-change-request/[id]/revoke  { reason }
 *   — Admin only (src/lib/approvalRevoke.ts): withdraws an APPROVED shift
 *     change request.
 *
 * What approve wrote, and how it is undone:
 *   status 'approved'            → 'revoked' (final); rejectionReason holds
 *                                  "Revoked by Admin: <reason>"
 *   ShiftAssignmentOverride      → deleted when this approval created it, so
 *                                  the date goes back to the roster shift.
 *                                  Approve UPSERTS, so an override that was
 *                                  already on the date (Shift Plan / Bulk
 *                                  Upload) was overwritten and its old shift
 *                                  is unknown — that one, or one changed since,
 *                                  is left in place and the response says so
 *                                  (src/lib/shiftChangeRevoke.ts).
 *   ShiftChangeNotification      → a new one tells the employee the shift is
 *                                  back to the roster shift (only when the
 *                                  override was removed).
 * Approve itself recomputes no attendance, but the device sync measures the
 * day against the override. When the override is removed and the saved day
 * was measured against the requested shift, the day is re-derived from its
 * captured punches (restoreDayFromEvidence) against the roster shift; a day a
 * person set (leave, on-duty / WFH, manual entry) is left and flagged.
 *
 * Refused for a date in a frozen / Ready-for-Payroll / payroll-processed month.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { refreshSummaryForDate, resolveDailyShift } from '@/lib/biometricConversion';
import { upsertDailyAttendanceWithHistory } from '@/lib/attendanceHistory';
import { notifyEssRequest, formatPeriod } from '@/lib/ess/notifyRequest';
import {
  REVOKED_STATUS,
  REVOKE_CHANGED_BY,
  buildRestoreContext,
  logRevoke,
  notApprovedError,
  refuseSelfRevoke,
  restoreDayFromEvidence,
  revokeGate,
  revokeLockError,
  revokeNote,
} from '@/lib/approvalRevoke';
import { decideDayOnRevoke, decideOverrideOnRevoke, type OverrideKeepReason } from '@/lib/shiftChangeRevoke';

const KEEP_MESSAGE: Record<OverrideKeepReason, string> = {
  'changed-since': 'The shift on that date was changed after the approval (Shift Plan / Bulk Upload), so it was left as it is.',
  'other-request': 'Another approved shift change request for the same date still sets that shift, so it was left as it is.',
  'pre-existing':
    'That date already had a planned shift before the approval replaced it; the earlier shift is not recorded, so the date keeps the requested shift — set it in Shift Plan if needed.',
};

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await revokeGate(request);
  if (!gate.ok) return gate.response;
  const { userId, companyId, reason } = gate;

  const { id } = await params;
  const reqId = Number(id);
  if (!Number.isInteger(reqId) || reqId <= 0) {
    return NextResponse.json({ error: 'Request not found' }, { status: 404 });
  }
  const req = await prisma.shiftChangeRequest.findFirst({
    where: { id: reqId, employee: { companyId } },
  });
  if (!req) {
    return NextResponse.json({ error: 'Request not found' }, { status: 404 });
  }

  const selfErr = await refuseSelfRevoke(request, req.employeeId);
  if (selfErr) return selfErr;

  if (req.status !== 'approved') return notApprovedError(req.status);

  const date = req.requestedDate;
  const lockErr = await revokeLockError(req.employeeId, date);
  if (lockErr) return lockErr;

  const [override, otherApproved, day, ctx] = await Promise.all([
    prisma.shiftAssignmentOverride.findUnique({ where: { employeeId_date: { employeeId: req.employeeId, date } } }),
    prisma.shiftChangeRequest.count({ where: { employeeId: req.employeeId, requestedDate: date, status: 'approved', id: { not: reqId } } }),
    prisma.dailyAttendance.findFirst({
      where: { employeeId: req.employeeId, date },
      select: { shiftMasterId: true, leaveApplicationId: true, status: true, source: true, metricsManual: true },
    }),
    buildRestoreContext(companyId, req.employeeId, date, date, userId),
  ]);
  const overrideDecision = decideOverrideOnRevoke(override, req, otherApproved > 0);
  const rosterShiftId = resolveDailyShift(ctx.shiftConfig, date).shiftMasterId;

  // 1. Status, override and the employee's shift notice — one transaction.
  const flipped = await prisma.$transaction(async (tx) => {
    const res = await tx.shiftChangeRequest.updateMany({
      where: { id: reqId, status: 'approved' },
      data: { status: REVOKED_STATUS, rejectionReason: revokeNote(reason) },
    });
    if (res.count === 0) return false;

    if (override && overrideDecision.action === 'delete') {
      await tx.shiftAssignmentOverride.deleteMany({ where: { id: override.id, shiftMasterId: req.requestedShiftMasterId } });
      const backTo = rosterShiftId ?? req.currentShiftMasterId;
      if (backTo != null && backTo !== req.requestedShiftMasterId) {
        await tx.shiftChangeNotification.create({
          data: {
            employeeId: req.employeeId,
            date,
            oldShiftMasterId: req.requestedShiftMasterId,
            newShiftMasterId: backTo,
            reason: revokeNote(reason),
            createdByUserId: userId,
          },
        });
      }
    }

    await logRevoke(
      {
        companyId,
        entityType: 'ShiftChangeRequest',
        entityId: reqId,
        userId,
        reason,
        before: {
          status: req.status,
          approvedByUserId: req.approvedByUserId,
          approvedAt: req.approvedAt,
          requestedDate: date,
          requestedShiftMasterId: req.requestedShiftMasterId,
          override: override ? { id: override.id, shiftMasterId: override.shiftMasterId, reason: override.reason, createdAt: override.createdAt } : null,
        },
        after: {
          status: REVOKED_STATUS,
          override: overrideDecision.action === 'delete' ? 'deleted' : overrideDecision.action === 'keep' ? `kept (${overrideDecision.why})` : 'none',
        },
      },
      tx
    );
    return true;
  });
  if (!flipped) {
    return NextResponse.json({ error: 'This request was changed by someone else just now — reload and try again.' }, { status: 409 });
  }

  // 2. The attendance day — after the commit, because restoreDayFromEvidence
  //    resolves the shift through the global client, which must see the
  //    override gone (and would wait on the open transaction's lock).
  const notes: string[] = [];
  if (overrideDecision.action === 'keep') notes.push(KEEP_MESSAGE[overrideDecision.why]);
  let dayRederived = false;
  if (overrideDecision.action === 'delete') {
    const dayDecision = decideDayOnRevoke(day, req.requestedShiftMasterId, rosterShiftId);
    if (dayDecision.action === 'rederive') {
      try {
        await prisma.$transaction(async (tx) => {
          const remark = `Shift change revoked by Admin: ${reason}`.slice(0, 500);
          await restoreDayFromEvidence(tx, req.employeeId, date, ctx, remark);
          // A day without punches keeps its shift column in restoreDayFromEvidence; point it back at the roster shift.
          const after = await tx.dailyAttendance.findFirst({ where: { employeeId: req.employeeId, date }, select: { shiftMasterId: true } });
          if (after && after.shiftMasterId === req.requestedShiftMasterId) {
            await upsertDailyAttendanceWithHistory(tx, req.employeeId, date, { shiftMasterId: rosterShiftId }, { userId, changedBySource: REVOKE_CHANGED_BY });
          }
        });
        dayRederived = true;
      } catch (err) {
        console.error(`[shift-change revoke ${reqId}] attendance day not re-derived`, err);
        notes.push('The attendance day could not be recalculated against the roster shift — recalculate it in Daily Attendance.');
      }
    } else if (dayDecision.action === 'review') {
      notes.push('The attendance day was set by hand (leave, on-duty / WFH or a manual entry) against the requested shift; check it in Daily Attendance.');
    }
  }
  if (dayRederived) await refreshSummaryForDate(req.employeeId, date);

  await notifyEssRequest({
    companyId,
    kind: 'SHIFT_CHANGE',
    action: 'REVOKED',
    employeeId: req.employeeId,
    requestId: reqId,
    period: formatPeriod(date),
    reason,
    linkPath: '/ess/shift-change',
  });

  return NextResponse.json({
    message: ['Shift change approval revoked.', ...notes].join(' '),
    id: reqId,
    status: REVOKED_STATUS,
    override: overrideDecision.action === 'delete' ? 'deleted' : overrideDecision.action === 'keep' ? 'kept' : 'none',
    overrideKeptReason: overrideDecision.action === 'keep' ? overrideDecision.why : null,
    dayRederived,
  });
}
