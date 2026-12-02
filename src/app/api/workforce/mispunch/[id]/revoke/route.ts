/**
 * POST /api/workforce/mispunch/[id]/revoke  { reason }
 *   — Admin only (src/lib/approvalRevoke.ts): withdraws an APPROVED mis-punch
 *     correction.
 *
 * What the HR-stage approve wrote, and how it is undone:
 *   MispunchCorrection.status 'approved' → 'revoked' (final); hrRejectionReason
 *     → "Revoked by Admin: <reason>". The approver fields stay as they were —
 *     the revoke itself is in the AuditLog.
 *   The day's DailyAttendance row (corrected in/out, derived status and
 *     minutes, source='manual', remark "Mispunch correction #id: …") → re-derived
 *     from the punches actually captured (AttendanceSourceDay), else weekly off /
 *     holiday / Absent — restoreDayFromEvidence. The OT / LOM queues follow the
 *     restored minutes exactly as they followed the corrected ones.
 *   Only a day still stamped by this correction is put back; one rewritten since
 *     (e.g. a later HR edit) is left alone.
 * The approve wrote nothing else: no AttendanceSourceDay row, no quota counter
 * (the monthly mis-punch limit is counted from request rows, and a revoked row
 * is not counted — src/lib/mispunchRules.ts usageOf).
 *
 * Refused: a frozen / Ready-for-Payroll / paid month; the Admin's own request;
 * a day whose OT was approved after the correction (that approval may have
 * credited comp-off from the corrected times — withdraw it first).
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { refreshSummaryForDate } from '@/lib/biometricConversion';
import { notifyEssRequest, formatPeriod } from '@/lib/ess/notifyRequest';
import {
  REVOKED_STATUS,
  buildRestoreContext,
  logRevoke,
  notApprovedError,
  refuseSelfRevoke,
  restoreDayFromEvidence,
  revokeGate,
  revokeLockError,
  revokeNote,
} from '@/lib/approvalRevoke';
import { dayOwnedBy, revokedDayRemark } from '@/lib/revokeDayOwnership';

const TX_OPTS = { maxWait: 10_000, timeout: 60_000 };

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await revokeGate(request);
  if (!gate.ok) return gate.response;
  const { userId, companyId, reason } = gate;

  const { id } = await params;
  const mispunchId = Number(id);
  if (!Number.isInteger(mispunchId) || mispunchId <= 0) {
    return NextResponse.json({ error: 'Mispunch correction request not found' }, { status: 404 });
  }
  const record = await prisma.mispunchCorrection.findFirst({ where: { id: mispunchId, employee: { companyId } } });
  if (!record) {
    return NextResponse.json({ error: 'Mispunch correction request not found' }, { status: 404 });
  }

  const selfErr = await refuseSelfRevoke(request, record.employeeId);
  if (selfErr) return selfErr;

  if (record.status !== 'approved') return notApprovedError(record.status);

  const lockErr = await revokeLockError(record.employeeId, record.date);
  if (lockErr) return lockErr;

  const dayKey = { employeeId_date: { employeeId: record.employeeId, date: record.date } };
  const before = await prisma.dailyAttendance.findUnique({
    where: dayKey,
    select: { status: true, inTime: true, outTime: true, workingMinutes: true, otMinutesCalculated: true, otApprovalStatus: true, remarks: true },
  });
  const owned = dayOwnedBy(before, 'mispunch', mispunchId);
  if (owned && before?.otApprovalStatus === 'approved') {
    return NextResponse.json(
      {
        error:
          'Overtime on this day was approved after the correction (it may have credited comp-off from the corrected times). Withdraw that OT decision first, then revoke the correction.',
      },
      { status: 409 }
    );
  }
  const ctx = owned ? await buildRestoreContext(companyId, record.employeeId, record.date, record.date, userId) : null;

  const result = await prisma.$transaction(async (tx) => {
    const flipped = await tx.mispunchCorrection.updateMany({
      where: { id: mispunchId, status: 'approved' },
      data: { status: REVOKED_STATUS, hrRejectionReason: revokeNote(reason) },
    });
    if (flipped.count === 0) return null;

    let dayStatus: string | null = null;
    if (ctx) {
      // Re-read inside the transaction: only a day still stamped by this correction is put back.
      const current = await tx.dailyAttendance.findUnique({ where: dayKey, select: { remarks: true } });
      if (dayOwnedBy(current, 'mispunch', mispunchId)) {
        dayStatus = await restoreDayFromEvidence(tx, record.employeeId, record.date, ctx, revokedDayRemark('Mispunch correction', mispunchId, reason));
      }
    }

    await logRevoke(
      {
        companyId,
        entityType: 'MispunchCorrection',
        entityId: mispunchId,
        userId,
        reason,
        before: { status: record.status, hrRejectionReason: record.hrRejectionReason, employeeId: record.employeeId, date: record.date, day: before },
        after: { status: REVOKED_STATUS, dayRestoredTo: dayStatus },
      },
      tx
    );
    return { dayStatus };
  }, TX_OPTS);

  if (!result) {
    return NextResponse.json({ error: 'This request was changed by someone else just now — reload and try again.' }, { status: 409 });
  }

  await refreshSummaryForDate(record.employeeId, record.date);

  await notifyEssRequest({
    companyId,
    kind: 'MISPUNCH',
    action: 'REVOKED',
    employeeId: record.employeeId,
    requestId: mispunchId,
    period: formatPeriod(record.date),
    reason,
    linkPath: `/ess/mis-punch?open=${mispunchId}`,
  });

  return NextResponse.json({
    message: result.dayStatus
      ? `Correction revoked — the day is back to what the punches show (${result.dayStatus}).`
      : 'Correction revoked. The day had been changed since the approval, so it was left as it is.',
    id: mispunchId,
    status: REVOKED_STATUS,
    dayStatus: result.dayStatus,
  });
}
