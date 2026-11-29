/**
 * POST /api/workforce/leave/applications/bulk-approve
 *
 * Bulk-approves leave applications. Two-stage dispatch per row, matching the
 * single-row approve route exactly:
 *   - pending_manager: caller must be the employee's Reporting Manager
 *     (Level 1 or 2). Advances to pending_hr. No ledger or attendance write.
 *   - pending_hr: caller must hold workforce.leave.approve. Runs the same
 *     guards and commit as the single route via commitLeaveApproval —
 *     balance ledger, DailyAttendance, monthly summary, comp-off ledger.
 *
 * Body: { ids: number[] }
 * Returns per-row results so the UI can show partial failures — a frozen
 * month or an overdrawn balance skips that row and leaves the rest alone,
 * the same way the OT bulk-approve behaves.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { resolveOwnEmployeeId, isManagerOfAnyLevel } from '@/lib/reportingManager';
import { isAdminRequest } from '@/lib/adminApproval';
import { decideChainApproval } from '@/lib/approvalChainEngine';
import { isCallersOwnEmployee, SELF_APPROVAL_MESSAGE } from '@/lib/selfApproval';
import { safeErrorMessage } from '@/lib/safeError';
import {
  checkCanApprove,
  commitLeaveApproval,
  planFor,
  type LeaveApprovalTarget,
  type BulkLeaveResult,
} from '@/lib/leave/finalizeApproval';
import { empId } from '@/lib/employeeId';
import { commitSplit, finalDayTypes } from '@/lib/leave/dayTypes';
import { notifyEssRequest, formatPeriod } from '@/lib/ess/notifyRequest';

const bodySchema = z.object({
  ids: z.array(z.number().int().positive()).min(1, 'At least one ID required'),
});

export async function POST(request: NextRequest) {
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
  }
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }
  const { ids } = parsed.data;

  const records = await prisma.leaveApplication.findMany({
    where: { id: { in: ids }, employee: { companyId: scope.companyId, deletedAt: null } },
    include: {
      leaveMaster: { select: { code: true, isPaid: true, countSandwichedNonWorking: true } },
      employee: { select: { employeeCode: true, oldEmployeeCode: true } },
    },
  });
  if (records.length === 0) {
    return NextResponse.json({ error: 'No matching leave applications found' }, { status: 404 });
  }

  // Resolve the caller's capabilities once rather than per row.
  let hasHrPermission = false;
  try {
    hasHrPermission = !(await checkSpecificPermission(request, 'workforce.leave.approve'));
  } catch {
    hasHrPermission = false;
  }
  const ownEmployeeId = await resolveOwnEmployeeId(userId);

  const results: BulkLeaveResult[] = [];
  let approved = 0;
  let skipped = 0;

  // Sequential on purpose: approving moves a shared balance, so two rows for
  // the same employee must be evaluated in order or both could pass a check
  // the pair then overdraws.
  for (const record of records) {
    const base = { id: record.id, employeeCode: empId(record.employee) };
    try {
      // Security audit 2026-11-07 (A4): no self-approval.
      if (await isCallersOwnEmployee(request, record.employeeId)) {
        results.push({ ...base, status: 'skipped', message: SELF_APPROVAL_MESSAGE });
        skipped++;
        continue;
      }
      // Masters > Approval Chain first; legacy Manager → HR below.
      const step = await decideChainApproval(scope.companyId, 'LEAVE', { currentStage: record.approvalStage, status: record.status }, { request, userId, subjectEmployeeId: record.employeeId, hrPermission: 'workforce.leave.approve', managerLevel: 'any' });
      if (step.kind === 'forbidden') {
        results.push({ ...base, status: 'skipped', message: step.message });
        skipped++;
        continue;
      }
      if (step.kind === 'advance') {
        await prisma.leaveApplication.update({
          where: { id: record.id },
          data: { status: step.status, approvalStage: step.stage, managerActionByUserId: userId, managerActionAt: new Date() },
        });
        results.push({ ...base, status: 'ok', message: `Forwarded to ${step.label}` });
        approved++;
        continue;
      }
      const chainFinal = step.kind === 'final';
      if (!chainFinal && record.status === 'pending_manager') {
        if (!isAdminRequest(request) && (!ownEmployeeId || !(await isManagerOfAnyLevel(ownEmployeeId, record.employeeId)))) {
          results.push({ ...base, status: 'skipped', stage: 'manager', message: 'Not the reporting manager' });
          skipped++;
          continue;
        }
        await prisma.leaveApplication.update({
          where: { id: record.id },
          data: { status: 'pending_hr', managerActionByUserId: userId, managerActionAt: new Date() },
        });
        results.push({ ...base, status: 'ok', stage: 'manager', message: 'Forwarded to HR' });
        approved++;
      } else if (chainFinal || record.status === 'pending_hr') {
        if (!chainFinal && !hasHrPermission) {
          results.push({ ...base, status: 'skipped', stage: 'hr', message: 'HR permission required' });
          skipped++;
          continue;
        }
        // An earlier approver split the days by type: approve it that way.
        const dayTypes = await finalDayTypes(record, scope.companyId, null);
        if (dayTypes.kind === 'error') {
          results.push({ ...base, status: 'skipped', stage: 'hr', message: dayTypes.message });
          skipped++;
          continue;
        }
        if (dayTypes.kind === 'split') {
          const res = await commitSplit(record, scope.companyId, dayTypes.plan, userId);
          if (!res.ok) {
            results.push({ ...base, status: 'skipped', stage: 'hr', message: res.block.message });
            skipped++;
            continue;
          }
          await notifyEssRequest({
            companyId: scope.companyId,
            kind: 'LEAVE',
            action: 'APPROVED',
            employeeId: record.employeeId,
            requestId: record.id,
            period: formatPeriod(record.fromDate, record.toDate),
            reason: `Approved as ${res.summary}`,
            linkPath: `/ess/leave?open=${record.id}`,
          });
          results.push({ ...base, status: 'ok', stage: 'hr', message: `Approved as ${res.summary}` });
          approved++;
          continue;
        }
        const target: LeaveApprovalTarget = {
          id: record.id,
          companyId: scope.companyId,
          employeeId: record.employeeId,
          leaveMasterId: record.leaveMasterId,
          fromDate: record.fromDate,
          toDate: record.toDate,
          numberOfDays: Number(record.numberOfDays),
          isHalfDay: record.isHalfDay,
          leaveCode: record.leaveMaster.code,
          isPaid: record.leaveMaster.isPaid,
          countSandwichedNonWorking: record.leaveMaster.countSandwichedNonWorking,
        };
        const plan = await planFor(target);
        const blocked = await checkCanApprove(target, plan);
        if (blocked) {
          results.push({ ...base, status: 'skipped', stage: 'hr', message: blocked.message });
          skipped++;
          continue;
        }
        await commitLeaveApproval(target, plan, userId);
        results.push({ ...base, status: 'ok', stage: 'hr', message: 'Approved' });
        approved++;
      } else {
        results.push({ ...base, status: 'skipped', message: `Already ${record.status}` });
        skipped++;
      }
    } catch (err) {
      results.push({ ...base, status: 'error', message: safeErrorMessage(err, 'Unknown error') });
    }
  }

  return NextResponse.json({ approved, skipped, total: ids.length, results });
}
