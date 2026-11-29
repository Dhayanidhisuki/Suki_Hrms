/**
 * POST /api/workforce/attendance/lom/bulk-approve
 *   — bulk-approves LOM entries. Approved minutes per row come from the
 *     canonical computeLomMinutes (shift grace on late only, then the
 *     company's daily LOM cap), less the early-arrival credit
 *     (earlyInCreditMinutes) — same as the single approve.
 *     RBAC-gated on workforce.ot.approve (HR/Admin).
 * Body: { ids: number[] }
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { decideChainApproval } from '@/lib/approvalChainEngine';
import { checkMonthNotFrozen } from '@/lib/attendanceFreeze';
import { refreshSummaryForDate } from '@/lib/biometricConversion';
import { computeLomMinutes, earlyInCreditMinutes, type LomConfigLite } from '@/lib/attendanceCalc';
import { getApprovedPermissionMinutes, excusedMinutesFor, permissionWindowsFor } from '@/lib/permissionExcuse';
import { getCompanyId } from '@/lib/companyScope';
import { isCallersOwnEmployee, SELF_APPROVAL_MESSAGE } from '@/lib/selfApproval';
import { safeErrorMessage } from '@/lib/safeError';

const bodySchema = z.object({
  ids: z.array(z.number().int().positive()).min(1, 'At least one ID required'),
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

  const { ids } = parsed.data;

  // Security audit 2026-11-07 (A3): company-scoped lookup.
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const records = await prisma.dailyAttendance.findMany({
    where: { id: { in: ids }, lomApprovalStatus: 'pending', employee: { companyId: scope.companyId } },
    include: {
      shiftMaster: { select: { startTime: true, endTime: true, graceMinutes: true } },
      employee: { select: { companyId: true } },
    },
  });

  // One LomConfig fetch per company touched by the batch (normally one).
  const companyIds = Array.from(new Set(records.map((r) => r.employee.companyId)));
  const lomConfigs = await prisma.lomConfig.findMany({ where: { companyId: { in: companyIds } } });
  const lomConfigByCompany = new Map<number, LomConfigLite>(
    lomConfigs.map((c) => [c.companyId, { graceMinutesExempt: c.graceMinutesExempt, dailyLomCap: c.dailyLomCap }])
  );

  // Approved permission across every date in the batch, in one query.
  const batchDates = records.map((r) => r.date.getTime());
  const permissionExcused = batchDates.length
    ? await getApprovedPermissionMinutes(
        records.map((r) => r.employeeId),
        new Date(Math.min(...batchDates)),
        new Date(Math.max(...batchDates) + 24 * 60 * 60 * 1000)
      )
    : new Map<string, number>();

  const results: { id: number; status: 'ok' | 'skipped' | 'error'; message?: string }[] = [];
  let approved = 0;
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
      const step = await decideChainApproval(record.employee.companyId, 'LOM', { currentStage: record.lomApprovalStage, status: 'pending_hr' }, { request, userId, subjectEmployeeId: record.employeeId, hrPermission: 'workforce.ot.approve', managerLevel: 'l1' as const });
      if (step.kind === 'forbidden' || (step.kind === 'legacy' && permErr)) {
        results.push({ id: record.id, status: 'skipped', message: step.kind === 'forbidden' ? step.message : 'HR permission required' });
        skipped++;
        continue;
      }
      if (step.kind === 'advance') {
        await prisma.dailyAttendance.update({ where: { id: record.id }, data: { lomApprovalStage: step.stage } });
        results.push({ id: record.id, status: 'ok', message: `Forwarded to ${step.label}` });
        approved++;
        continue;
      }
      const approvedMinutes = Math.max(0, computeLomMinutes(
        record.lateMinutes,
        record.earlyOutMinutes,
        record.shiftMaster,
        lomConfigByCompany.get(record.employee.companyId) ?? null,
        excusedMinutesFor(permissionExcused, record.employeeId, record.date),
        record.workingMinutes,
        permissionWindowsFor(permissionExcused, record.employeeId, record.date)
      ) - earlyInCreditMinutes(record.inTime, record.earlyOutMinutes, record.shiftMaster));

      await prisma.dailyAttendance.update({
        where: { id: record.id },
        data: {
          lomApprovalStatus: 'approved',
          lomApprovedMinutes: approvedMinutes,
          lomActionByUserId: userId,
          lomActionAt: new Date(),
        },
      });
      await refreshSummaryForDate(record.employeeId, record.date);
      results.push({ id: record.id, status: 'ok' });
      approved++;
    } catch (err) {
      results.push({ id: record.id, status: 'error', message: safeErrorMessage(err, 'Unknown error') });
    }
  }

  // IDs that weren't pending are skipped too.
  skipped += ids.length - records.length;

  return NextResponse.json({ approved, skipped, total: ids.length, results });
}
