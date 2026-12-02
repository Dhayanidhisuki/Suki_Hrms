/**
 * POST /api/workforce/attendance/lom/[id]/revoke  { reason }
 *   — Admin only (src/lib/approvalRevoke.ts): withdraws an APPROVED LOM day.
 *     [id] is the DailyAttendance row.
 *
 * What approve wrote, and how it is undone:
 *   lomApprovalStatus 'approved'  → 'revoked' (final; payroll, the payslip,
 *                                   the attendance mail and every LOM screen
 *                                   count a revoked day as 0, like rejected —
 *                                   src/lib/lomStatus.ts — and no writer
 *                                   re-queues it, src/lib/attendanceHistory.ts)
 *   lomApprovedMinutes            → null (as before approval)
 *   lomActionByUserId / At        → the revoking Admin / now
 *   lomRejectionReason            → "Revoked by Admin: <reason>"
 * The approval also changed nothing else on the day. The salary month's
 * summary is refreshed as the approve route does.
 *
 * Refused for a day in a frozen / Ready-for-Payroll / payroll-processed month.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { refreshSummaryForDate } from '@/lib/biometricConversion';
import { notifyEssRequest, formatPeriod } from '@/lib/ess/notifyRequest';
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
  const attendanceId = Number(id);
  if (!Number.isInteger(attendanceId) || attendanceId <= 0) {
    return NextResponse.json({ error: 'Attendance record not found' }, { status: 404 });
  }
  const record = await prisma.dailyAttendance.findFirst({
    where: { id: attendanceId, employee: { companyId } },
    select: { id: true, employeeId: true, date: true, lomApprovalStatus: true, lomApprovedMinutes: true, lomActionByUserId: true, lomActionAt: true },
  });
  if (!record) {
    return NextResponse.json({ error: 'Attendance record not found' }, { status: 404 });
  }

  const selfErr = await refuseSelfRevoke(request, record.employeeId);
  if (selfErr) return selfErr;

  if (record.lomApprovalStatus !== 'approved') return notApprovedError(record.lomApprovalStatus ?? 'not queued for LOM');

  const lockErr = await revokeLockError(record.employeeId, record.date);
  if (lockErr) return lockErr;

  const flipped = await prisma.$transaction(async (tx) => {
    const res = await tx.dailyAttendance.updateMany({
      where: { id: attendanceId, lomApprovalStatus: 'approved' },
      data: {
        lomApprovalStatus: REVOKED_STATUS,
        lomApprovedMinutes: null,
        lomActionByUserId: userId,
        lomActionAt: new Date(),
        lomRejectionReason: revokeNote(reason),
      },
    });
    if (res.count === 0) return false;
    await logRevoke(
      {
        companyId,
        entityType: 'LomApproval',
        entityId: attendanceId,
        userId,
        reason,
        before: {
          lomApprovalStatus: record.lomApprovalStatus,
          lomApprovedMinutes: record.lomApprovedMinutes,
          lomActionByUserId: record.lomActionByUserId,
          lomActionAt: record.lomActionAt,
          employeeId: record.employeeId,
          date: record.date,
        },
        after: { lomApprovalStatus: REVOKED_STATUS, lomApprovedMinutes: null },
      },
      tx
    );
    return true;
  });
  if (!flipped) {
    return NextResponse.json({ error: 'This LOM was changed by someone else just now — reload and try again.' }, { status: 409 });
  }

  await refreshSummaryForDate(record.employeeId, record.date);

  // LOM_REVOKED (scripts/seed-ess-notification-events.mjs) — tells the employee
  // and their manager that the deduction no longer stands.
  await notifyEssRequest({
    companyId,
    kind: 'LOM',
    action: 'REVOKED',
    employeeId: record.employeeId,
    requestId: attendanceId,
    period: formatPeriod(record.date),
    reason,
    linkPath: '/ess/attendance',
  });

  return NextResponse.json({
    message: 'LOM approval revoked — no deduction will apply for this day.',
    id: attendanceId,
    status: REVOKED_STATUS,
    revokedMinutes: record.lomApprovedMinutes ?? 0,
  });
}
