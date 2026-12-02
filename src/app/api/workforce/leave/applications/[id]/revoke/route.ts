/**
 * POST /api/workforce/leave/applications/[id]/revoke  { reason }
 *   — Admin only (src/lib/approvalRevoke.ts): withdraws an APPROVED leave.
 *
 * The undo is the approved-leave cancel (src/lib/leave/cancel.ts) run with
 * `{ finalStatus: 'revoked', onlyApproved: true }`, so it reverses exactly
 * what the approval (src/lib/leave/finalizeApproval.ts commitLeaveApproval)
 * wrote:
 *   status 'approved' → 'revoked' (final); rejectionReason → "Revoked by
 *     Admin: <reason>"; cancelledAt / cancelledByUserId → now / the Admin
 *     (who withdrew it). approvedByUserId / approvedAt stay as they were.
 *   Every DailyAttendance day linked to the leave (Leave / LOP / HalfDay /
 *     sandwiched off day) → put back from the evidence (punches, weekly off,
 *     holiday, else Absent) with the link cleared — restoreLeaveDay.
 *   Paid types: LeaveBalance availed −= numberOfDays, closingBalance += the
 *     same (numberOfDays is what is still debited). Comp-off: the days are
 *     credited back to the comp-off ledger. Unpaid: no balance to refund.
 *   Off days of a neighbouring leave that counted only because this one sat
 *     on the other side go back to off days (releaseNeighbourSandwiches).
 *   Each touched calendar month's summary is refreshed.
 * A split leave (approved "split by day" or partly moved to LOP) is several
 * applications; each is revoked on its own.
 *
 * Refused: not approved; any date in a frozen / Ready-for-Payroll / paid
 * month; the Admin's own leave.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { notifyEssRequest, formatPeriod } from '@/lib/ess/notifyRequest';
import { cancelLeaveApplication } from '@/lib/leave/cancel';
import {
  REVOKED_STATUS,
  logRevoke,
  notApprovedError,
  refuseSelfRevoke,
  revokeGate,
  revokeLockError,
  revokeNote,
} from '@/lib/approvalRevoke';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await revokeGate(request);
  if (!gate.ok) return gate.response;
  const { userId, companyId, reason } = gate;

  const { id } = await params;
  const applicationId = Number(id);
  if (!Number.isInteger(applicationId) || applicationId <= 0) {
    return NextResponse.json({ error: 'Leave application not found' }, { status: 404 });
  }
  const application = await prisma.leaveApplication.findFirst({
    where: { id: applicationId, employee: { companyId, deletedAt: null } },
    include: { leaveMaster: { select: { code: true, isPaid: true } } },
  });
  if (!application) {
    return NextResponse.json({ error: 'Leave application not found' }, { status: 404 });
  }

  const selfErr = await refuseSelfRevoke(request, application.employeeId);
  if (selfErr) return selfErr;

  if (application.status !== 'approved') return notApprovedError(application.status);

  const lockErr = await revokeLockError(application.employeeId, application.fromDate, application.toDate);
  if (lockErr) return lockErr;

  // Status flip (guarded on 'approved'), day restore and balance refund are one
  // transaction inside cancelLeaveApplication; summaries, neighbour sandwiches
  // and the comp-off credit follow it, as for a cancel.
  const result = await cancelLeaveApplication(application, companyId, userId, {
    finalStatus: REVOKED_STATUS,
    onlyApproved: true,
    note: revokeNote(reason),
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });

  await logRevoke({
    companyId,
    entityType: 'LeaveApplication',
    entityId: applicationId,
    userId,
    reason,
    before: {
      status: application.status,
      employeeId: application.employeeId,
      leaveCode: application.leaveMaster.code,
      fromDate: application.fromDate,
      toDate: application.toDate,
      numberOfDays: Number(application.numberOfDays),
      approvedByUserId: application.approvedByUserId,
      approvedAt: application.approvedAt,
    },
    after: { status: REVOKED_STATUS, restoredDays: result.restoredDays, refundedDays: result.refundedDays },
  });

  // After the transaction commits, never inside it (see the cancel route).
  await notifyEssRequest({
    companyId,
    kind: 'LEAVE',
    action: 'REVOKED',
    employeeId: application.employeeId,
    requestId: applicationId,
    period: formatPeriod(application.fromDate, application.toDate),
    reason,
    linkPath: `/ess/leave?open=${applicationId}`,
  });

  return NextResponse.json({
    message: 'Leave approval revoked — attendance and balance put back.',
    id: applicationId,
    status: REVOKED_STATUS,
    ...result,
  });
}
