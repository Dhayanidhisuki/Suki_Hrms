/**
 * POST /api/workforce/attendance/lom/[id]/reject  { rejectionReason }
 *   — rejects a single LOM entry. No deduction will apply.
 *     RBAC-gated on workforce.ot.approve (HR/Admin).
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { decideChainReject } from '@/lib/approvalChainEngine';
import { checkMonthNotFrozen } from '@/lib/attendanceFreeze';
import { refreshMonthlySummary } from '@/lib/biometricConversion';
import { getCompanyId } from '@/lib/companyScope';
import { refuseSelfApproval } from '@/lib/selfApproval';

const bodySchema = z.object({ rejectionReason: z.string().min(1).max(500) });

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  // Checked per record: Masters > Approval Chain may name someone else for LOM.
  const permErr = await checkSpecificPermission(request, 'workforce.ot.approve');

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

  if (record.lomApprovalStatus !== 'pending') {
    return NextResponse.json({ error: `LOM is already ${record.lomApprovalStatus ?? 'not pending'} — nothing to reject` }, { status: 409 });
  }

  // Security audit 2026-11-07 (A4): no self-approval.
  const selfErr = await refuseSelfApproval(request, record.employeeId);
  if (selfErr) return selfErr;

  // Masters > Approval Chain: whoever holds the current stage may reject.
  const rej = await decideChainReject(Number(request.headers.get('x-company-id')) || 0, 'LOM', { currentStage: record.lomApprovalStage, status: 'pending_hr' }, { request, userId, subjectEmployeeId: record.employeeId, hrPermission: 'workforce.ot.approve', managerLevel: 'l1' as const });
  if (rej.kind === 'forbidden') return NextResponse.json({ error: rej.message }, { status: 403 });
  if (rej.kind === 'legacy' && permErr) return permErr;

  // Payroll's LOM fallback deducts pending rows and skips rejected ones, so
  // a rejection after the lock would change what was paid.
  const freezeErr = await checkMonthNotFrozen(record.employeeId, record.date);
  if (freezeErr) return freezeErr;

  const updated = await prisma.dailyAttendance.update({
    where: { id: attendanceId },
    data: {
      lomApprovalStatus: 'rejected',
      lomRejectionReason: parsed.data.rejectionReason,
      lomActionByUserId: userId,
      lomActionAt: new Date(),
    },
  });

  await refreshMonthlySummary(record.employeeId, record.date.getUTCFullYear(), record.date.getUTCMonth() + 1);
  return NextResponse.json(updated);
}
