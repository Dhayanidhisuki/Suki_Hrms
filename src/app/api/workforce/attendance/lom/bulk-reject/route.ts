/**
 * POST /api/workforce/attendance/lom/bulk-reject
 *   — bulk-rejects LOM entries. No deduction will apply.
 *     RBAC-gated on workforce.ot.approve (HR/Admin).
 * Body: { ids: number[], rejectionReason: string }
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { decideChainReject } from '@/lib/approvalChainEngine';
import { checkMonthNotFrozen } from '@/lib/attendanceFreeze';
import { refreshMonthlySummary } from '@/lib/biometricConversion';
import { getCompanyId } from '@/lib/companyScope';
import { isCallersOwnEmployee, SELF_APPROVAL_MESSAGE } from '@/lib/selfApproval';
import { safeErrorMessage } from '@/lib/safeError';

const bodySchema = z.object({
  ids: z.array(z.number().int().positive()).min(1, 'At least one ID required'),
  rejectionReason: z.string().min(1, 'Rejection reason is required'),
});

export async function POST(request: NextRequest) {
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

  const { ids, rejectionReason } = parsed.data;

  // Security audit 2026-11-07 (A3): company-scoped lookup.
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const records = await prisma.dailyAttendance.findMany({
    where: { id: { in: ids }, lomApprovalStatus: 'pending', employee: { companyId: scope.companyId } },
  });

  const results: { id: number; status: 'ok' | 'skipped' | 'error'; message?: string }[] = [];
  let rejected = 0;
  let skipped = 0;

  for (const record of records) {
    try {
      if (await checkMonthNotFrozen(record.employeeId, record.date)) {
        results.push({ id: record.id, status: 'skipped', message: 'Month is locked' });
        skipped++;
        continue;
      }
      // Security audit 2026-11-07 (A4): no self-approval.
      if (await isCallersOwnEmployee(request, record.employeeId)) {
        results.push({ id: record.id, status: 'skipped', message: SELF_APPROVAL_MESSAGE });
        skipped++;
        continue;
      }
      // Masters > Approval Chain first; otherwise the built-in HR step.
      const rej = await decideChainReject(Number(request.headers.get('x-company-id')) || 0, 'LOM', { currentStage: record.lomApprovalStage, status: 'pending_hr' }, { request, userId, subjectEmployeeId: record.employeeId, hrPermission: 'workforce.ot.approve', managerLevel: 'l1' as const });
      if (rej.kind === 'forbidden' || (rej.kind === 'legacy' && permErr)) {
        results.push({ id: record.id, status: 'skipped', message: rej.kind === 'forbidden' ? rej.message : 'HR permission required' });
        skipped++;
        continue;
      }
      await prisma.dailyAttendance.update({
        where: { id: record.id },
        data: {
          lomApprovalStatus: 'rejected',
          lomRejectionReason: rejectionReason,
          lomActionByUserId: userId,
          lomActionAt: new Date(),
        },
      });
      await refreshMonthlySummary(record.employeeId, record.date.getUTCFullYear(), record.date.getUTCMonth() + 1);
      results.push({ id: record.id, status: 'ok' });
      rejected++;
    } catch (err) {
      results.push({ id: record.id, status: 'error', message: safeErrorMessage(err, 'Unknown error') });
    }
  }

  skipped += ids.length - records.length;

  return NextResponse.json({ rejected, skipped, total: ids.length, results });
}
