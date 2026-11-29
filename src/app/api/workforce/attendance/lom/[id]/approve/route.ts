/**
 * POST /api/workforce/attendance/lom/[id]/approve
 *   — approves a single LOM entry. The approved minutes default to the
 *     canonical LOM figure from computeLomMinutes: shift grace applied to
 *     late minutes only (never to early-out), then the company's daily LOM
 *     cap, less the early-arrival credit (earlyInCreditMinutes: minutes
 *     punched in before the shift start cover an early exit). Body may
 *     override with { approvedMinutes: number }.
 *     RBAC-gated on workforce.ot.approve (HR/Admin).
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { decideChainApproval } from '@/lib/approvalChainEngine';
import { checkMonthNotFrozen } from '@/lib/attendanceFreeze';
import { refreshSummaryForDate } from '@/lib/biometricConversion';
import { computeLomMinutes, earlyInCreditMinutes } from '@/lib/attendanceCalc';
import { getApprovedPermissionMinutes, excusedMinutesFor, permissionWindowsFor } from '@/lib/permissionExcuse';
import { getCompanyId } from '@/lib/companyScope';
import { refuseSelfApproval } from '@/lib/selfApproval';

const bodySchema = z.object({
  approvedMinutes: z.number().int().min(0).optional(),
});

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  // Checked per record: Masters > Approval Chain may name someone else for LOM.
  const permErr = await checkSpecificPermission(request, 'workforce.ot.approve');

  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
  }

  const { id } = await params;
  const attendanceId = Number(id);
  // Security audit 2026-11-07 (A3): company-scoped lookup.
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const record = await prisma.dailyAttendance.findFirst({
    where: { id: attendanceId, employee: { companyId: scope.companyId } },
    include: {
      shiftMaster: { select: { startTime: true, endTime: true, graceMinutes: true } },
      employee: { select: { companyId: true } },
    },
  });
  if (!record) {
    return NextResponse.json({ error: 'Attendance record not found' }, { status: 404 });
  }

  if (record.lomApprovalStatus !== 'pending') {
    return NextResponse.json({ error: `LOM is already ${record.lomApprovalStatus ?? 'not pending'} — nothing to approve` }, { status: 409 });
  }

  // Security audit 2026-11-07 (A4): no self-approval.
  const selfErr = await refuseSelfApproval(request, record.employeeId);
  if (selfErr) return selfErr;

  // Masters > Approval Chain: LOM queued under configured approvers follows them.
  const step = await decideChainApproval(record.employee.companyId, 'LOM', { currentStage: record.lomApprovalStage, status: 'pending_hr' }, { request, userId, subjectEmployeeId: record.employeeId, hrPermission: 'workforce.ot.approve', managerLevel: 'l1' as const });
  if (step.kind === 'forbidden') return NextResponse.json({ error: step.message }, { status: 403 });
  if (step.kind === 'legacy' && permErr) return permErr;
  if (step.kind === 'advance') {
    const updated = await prisma.dailyAttendance.update({ where: { id: attendanceId }, data: { lomApprovalStage: step.stage } });
    return NextResponse.json({ message: `Approved, forwarded to ${step.label}`, data: updated });
  }

  const freezeErr = await checkMonthNotFrozen(record.employeeId, record.date);
  if (freezeErr) return freezeErr;

  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  // Default approved minutes = canonical LOM (grace on late only, daily cap).
  const lomConfig = await prisma.lomConfig.findUnique({ where: { companyId: record.employee.companyId } });
  // Approved permission on this date has already excused that much of the
  // late/early time, so it must not be offered up for approval again.
  const permissionExcused = await getApprovedPermissionMinutes(
    [record.employeeId],
    record.date,
    new Date(record.date.getTime() + 24 * 60 * 60 * 1000)
  );
  const defaultApproved = computeLomMinutes(
    record.lateMinutes,
    record.earlyOutMinutes,
    record.shiftMaster,
    lomConfig ? { graceMinutesExempt: lomConfig.graceMinutesExempt, dailyLomCap: lomConfig.dailyLomCap } : null,
    excusedMinutesFor(permissionExcused, record.employeeId, record.date),
    record.workingMinutes,
    permissionWindowsFor(permissionExcused, record.employeeId, record.date)
  ) - earlyInCreditMinutes(record.inTime, record.earlyOutMinutes, record.shiftMaster);
  // Came in before the shift start: approving credits those minutes against the early-out.
  const approvedMinutes = parsed.data.approvedMinutes ?? Math.max(0, defaultApproved);

  const updated = await prisma.dailyAttendance.update({
    where: { id: attendanceId },
    data: {
      lomApprovalStatus: 'approved',
      lomApprovedMinutes: approvedMinutes,
      lomActionByUserId: userId,
      lomActionAt: new Date(),
    },
  });

  await refreshSummaryForDate(record.employeeId, record.date);
  return NextResponse.json(updated);
}
