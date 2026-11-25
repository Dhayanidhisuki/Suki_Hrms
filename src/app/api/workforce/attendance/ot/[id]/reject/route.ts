/**
 * POST /api/workforce/attendance/ot/[id]/reject  { rejectionReason }
 *
 * Same two-stage dispatch as approve/route.ts. Rejecting at either stage
 * ends it (otApprovalStatus='rejected') — otMinutesApproved stays null and
 * no Comp-Off is ever granted on a rejected day.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { resolveOwnEmployeeId, isReportingManagerOf } from '@/lib/reportingManager';
import { isAdminRequest } from '@/lib/adminApproval';
import { checkMonthNotFrozen } from '@/lib/attendanceFreeze';
import { notifyEssRequest, formatPeriod } from '@/lib/ess/notifyRequest';
import { decideChainReject } from '@/lib/approvalChainEngine';
import { getCompanyId } from '@/lib/companyScope';
import { refuseSelfApproval } from '@/lib/selfApproval';

const bodySchema = z.object({ rejectionReason: z.string().min(1).max(500) });

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
  }

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  const { id } = await params;
  const attendanceId = Number(id);
  // Security audit 2026-11-07 (A3): company-scoped lookup.
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const record = await prisma.dailyAttendance.findFirst({ where: { id: attendanceId, employee: { companyId: scope.companyId } } });
  if (!record) {
    return NextResponse.json({ error: 'Attendance record not found' }, { status: 404 });
  }

  // Security audit 2026-11-07 (A4): no self-approval.
  const selfErr = await refuseSelfApproval(request, record.employeeId);
  if (selfErr) return selfErr;

  // A rejection is still a decision on a pay input — locked month, no change.
  const freezeErr = await checkMonthNotFrozen(record.employeeId, record.date);
  if (freezeErr) return freezeErr;

  // Masters > Approval Chain: whoever holds the current stage may reject.
  const chainReject = await decideChainReject((await prisma.employee.findUnique({ where: { id: record.employeeId }, select: { companyId: true } }))?.companyId ?? 0, 'OT', { currentStage: record.otApprovalStage, status: record.otApprovalStatus }, { request, userId, subjectEmployeeId: record.employeeId, hrPermission: 'workforce.ot.approve', managerLevel: 'l1' as const });
  if (chainReject.kind === 'forbidden') return NextResponse.json({ error: chainReject.message }, { status: 403 });
  if (chainReject.kind === 'allowed') {
    const actor = chainReject.managerStage
      ? { otManagerActionByUserId: userId, otManagerActionAt: new Date() }
      : { otHrActionByUserId: userId, otHrActionAt: new Date() };
    const updated = await prisma.dailyAttendance.update({
      where: { id: attendanceId },
      data: { otApprovalStatus: 'rejected', otRejectionReason: parsed.data.rejectionReason, ...actor },
    });
    await notifyEssRequest({
      kind: 'OT',
      action: 'REJECTED',
      employeeId: record.employeeId,
      requestId: attendanceId,
      period: formatPeriod(record.date),
      reason: parsed.data.rejectionReason,
      linkPath: '/ess/ot-request',
    });
    return NextResponse.json(updated);
  }

  if (record.otApprovalStatus === 'pending_manager') {
    const ownEmployeeId = await resolveOwnEmployeeId(userId);
    if (!isAdminRequest(request) && (!ownEmployeeId || !(await isReportingManagerOf(ownEmployeeId, record.employeeId)))) {
      return NextResponse.json({ error: "Forbidden — only this employee's Reporting Manager can reject this stage" }, { status: 403 });
    }
    const updated = await prisma.dailyAttendance.update({
      where: { id: attendanceId },
      data: { otApprovalStatus: 'rejected', otManagerActionByUserId: userId, otManagerActionAt: new Date(), otRejectionReason: parsed.data.rejectionReason },
    });
    await notifyEssRequest({
      kind: 'OT',
      action: 'REJECTED',
      employeeId: record.employeeId,
      requestId: attendanceId,
      period: formatPeriod(record.date),
      reason: parsed.data.rejectionReason,
      linkPath: '/ess/ot-request',
    });

    return NextResponse.json(updated);
  }

  if (record.otApprovalStatus === 'pending_hr') {
    const permErr = await checkSpecificPermission(request, 'workforce.ot.approve');
    if (permErr) return permErr;
    const updated = await prisma.dailyAttendance.update({
      where: { id: attendanceId },
      data: { otApprovalStatus: 'rejected', otHrActionByUserId: userId, otHrActionAt: new Date(), otRejectionReason: parsed.data.rejectionReason },
    });
    await notifyEssRequest({
      kind: 'OT',
      action: 'REJECTED',
      employeeId: record.employeeId,
      requestId: attendanceId,
      period: formatPeriod(record.date),
      reason: parsed.data.rejectionReason,
      linkPath: '/ess/ot-request',
    });

    return NextResponse.json(updated);
  }

  return NextResponse.json({ error: `OT is already ${record.otApprovalStatus ?? 'not pending'} — nothing to reject` }, { status: 409 });
}
