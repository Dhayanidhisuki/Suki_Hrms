/**
 * Monthly total LOM approval.
 *
 * GET  ?year&month — one row per employee with LOM in that salary month:
 *      minutes calculated, approved and waiting, with the days behind them.
 * POST { year, month, items: [{ employeeId, approvedMinutes }] }
 *      — approves the employee's month at that total (it may be lowered, down
 *        to 0 = no deduction; never above what the days add up to). The total
 *        is shared over the days (lib/lomMonth.ts), which become 'approved'.
 *        A month already approved can be changed the same way until it is
 *        frozen / pushed to payroll. Rejected days stay rejected.
 *
 * Only approved minutes are deducted by payroll.
 * RBAC: workforce.ot.approve, or whoever Masters > Approval Chain names.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { decideChainApproval } from '@/lib/approvalChainEngine';
import { LOCKED_SUMMARY_STATUSES, getAttendanceLock, getPayrollMonthLock } from '@/lib/attendanceFreeze';
import { refreshSummaryForDate } from '@/lib/biometricConversion';
import { computeLomMinutes, earlyInCreditMinutes } from '@/lib/attendanceCalc';
import { getApprovedPermissionMinutes, excusedMinutesFor, permissionWindowsFor } from '@/lib/permissionExcuse';
import { loadLateAfterGrace } from '@/lib/lateGrace';
import { isCallersOwnEmployee, SELF_APPROVAL_MESSAGE } from '@/lib/selfApproval';
import { safeErrorMessage } from '@/lib/safeError';
import { salaryCycle, cycleLabel } from '@/lib/salaryCycle';
import { cycleRuleForCompany } from '@/lib/salaryCycleDb';
import { shareMinutes } from '@/lib/lomMonth';
import { audit } from '@/lib/platform/audit/service';

// 'revoked' (an Admin withdrew the approval) is final and costs nothing, like 'rejected'.
const DECIDED = ['approved', 'rejected', 'revoked'];
const WAIVED = ['rejected', 'revoked'];

/** The month's days that carry LOM, each with the figure a single approval would give it. */
async function loadLomDays(companyId: number, start: Date, endExclusive: Date, employeeIds?: number[]) {
  const rows = await prisma.dailyAttendance.findMany({
    where: {
      date: { gte: start, lt: endExclusive },
      employee: { companyId, isActive: true, deletedAt: null },
      ...(employeeIds ? { employeeId: { in: employeeIds } } : {}),
      OR: [{ lateMinutes: { gt: 0 } }, { earlyOutMinutes: { gt: 0 } }],
    },
    include: {
      shiftMaster: { select: { startTime: true, endTime: true, graceMinutes: true } },
      employee: { select: { id: true, employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true } },
    },
    orderBy: { date: 'asc' },
  });
  const [lomConfig, excused, lateShown] = await Promise.all([
    prisma.lomConfig.findUnique({ where: { companyId }, select: { graceMinutesExempt: true, dailyLomCap: true } }),
    getApprovedPermissionMinutes([...new Set(rows.map((r) => r.employeeId))], start, endExclusive),
    loadLateAfterGrace(companyId, rows),
  ]);
  return rows
    .map((r) => {
      const calculated = Math.max(
        0,
        computeLomMinutes(r.lateMinutes, r.earlyOutMinutes, r.shiftMaster, lomConfig, excusedMinutesFor(excused, r.employeeId, r.date), r.workingMinutes, permissionWindowsFor(excused, r.employeeId, r.date)) -
          earlyInCreditMinutes(r.inTime, r.earlyOutMinutes, r.shiftMaster),
      );
      const approved = r.lomApprovalStatus === 'approved' ? r.lomApprovedMinutes ?? 0 : 0;
      // A day approved by hand at more than the calculation keeps that figure as its limit.
      return { row: r, late: lateShown(r), calculated, approved, limit: Math.max(calculated, approved) };
    })
    // Nothing to decide on a day whose lateness is fully excused, unless it was already decided.
    .filter((d) => d.limit > 0 || DECIDED.includes(d.row.lomApprovalStatus ?? ''));
}

function readPeriod(year: number, month: number): string | null {
  return Number.isInteger(year) && year >= 2000 && year <= 2100 && Number.isInteger(month) && month >= 1 && month <= 12 ? null : 'year and month are required';
}

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'workforce.ot.approve');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const year = Number(request.nextUrl.searchParams.get('year'));
  const month = Number(request.nextUrl.searchParams.get('month'));
  const bad = readPeriod(year, month);
  if (bad) return NextResponse.json({ error: bad }, { status: 400 });

  const cycle = salaryCycle(year, month, await cycleRuleForCompany(scope.companyId));
  const days = await loadLomDays(scope.companyId, cycle.start, cycle.endExclusive);
  const ids = [...new Set(days.map((d) => d.row.employeeId))];
  const [summaries, payrollLock] = await Promise.all([
    prisma.monthlyAttendanceSummary.findMany({ where: { employeeId: { in: ids }, year, month, status: { in: [...LOCKED_SUMMARY_STATUSES] } }, select: { employeeId: true } }),
    getPayrollMonthLock(scope.companyId, year, month),
  ]);
  const frozen = new Set(summaries.map((s) => s.employeeId));

  const data = ids.map((employeeId) => {
    const own = days.filter((d) => d.row.employeeId === employeeId);
    const open = own.filter((d) => !WAIVED.includes(d.row.lomApprovalStatus ?? ''));
    const waiting = open.filter((d) => d.row.lomApprovalStatus !== 'approved');
    return {
      employeeId,
      employee: own[0].row.employee,
      lateMinutes: open.reduce((s, d) => s + d.late, 0),
      earlyOutMinutes: open.reduce((s, d) => s + d.row.earlyOutMinutes, 0),
      /** The most that can be approved. */
      limitMinutes: open.reduce((s, d) => s + d.limit, 0),
      approvedMinutes: open.reduce((s, d) => s + d.approved, 0),
      pendingMinutes: waiting.reduce((s, d) => s + d.calculated, 0),
      pendingDays: waiting.length,
      approvedDays: open.length - waiting.length,
      rejectedDays: own.length - open.length,
      locked: frozen.has(employeeId) || Boolean(payrollLock && (payrollLock.all || payrollLock.lines.has(employeeId))),
      days: own.map((d) => ({
        id: d.row.id,
        date: d.row.date,
        lateMinutes: d.late,
        earlyOutMinutes: d.row.earlyOutMinutes,
        calculatedMinutes: d.calculated,
        approvedMinutes: d.row.lomApprovalStatus === 'approved' ? d.approved : null,
        status: d.row.lomApprovalStatus ?? 'pending',
      })),
    };
  });
  data.sort((a, b) => b.pendingMinutes - a.pendingMinutes || a.employee.firstName.localeCompare(b.employee.firstName));
  return NextResponse.json({ data, period: cycleLabel(cycle) });
}

const bodySchema = z.object({
  year: z.number().int(),
  month: z.number().int(),
  items: z
    .array(z.object({ employeeId: z.number().int().positive(), approvedMinutes: z.number().int().min(0) }))
    .min(1, 'Select at least one employee')
    .max(2000),
});

export async function POST(request: NextRequest) {
  // Checked per day: Masters > Approval Chain may name someone else for LOM.
  const permErr = await checkSpecificPermission(request, 'workforce.ot.approve');
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  const { year, month, items } = parsed.data;
  const bad = readPeriod(year, month);
  if (bad) return NextResponse.json({ error: bad }, { status: 400 });

  const { companyId } = scope;
  const cycle = salaryCycle(year, month, await cycleRuleForCompany(companyId));
  const totals = new Map(items.map((i) => [i.employeeId, i.approvedMinutes]));
  const days = await loadLomDays(companyId, cycle.start, cycle.endExclusive, [...totals.keys()]);

  const results: { employeeId: number; status: 'approved' | 'forwarded' | 'skipped'; message?: string }[] = [];
  for (const [employeeId, total] of totals) {
    const skip = (message: string) => results.push({ employeeId, status: 'skipped', message });
    try {
      const open = days.filter((d) => d.row.employeeId === employeeId && !WAIVED.includes(d.row.lomApprovalStatus ?? ''));
      if (open.length === 0) { skip('No LOM to approve in this month'); continue; }
      const limit = open.reduce((s, d) => s + d.limit, 0);
      if (total > limit) { skip(`Approved hours cannot be more than the calculated ${Math.floor(limit / 60)}h ${limit % 60}m`); continue; }
      // Security audit 2026-11-07 (A4): no self-approval.
      if (await isCallersOwnEmployee(request, employeeId)) { skip(SELF_APPROVAL_MESSAGE); continue; }
      const lock = await getAttendanceLock(employeeId, open[0].row.date);
      if (lock) { skip(lock.message); continue; }

      // Every waiting day must be this caller's to decide; days at an earlier
      // approver move on, and the last approver's figure is the one that counts.
      const forward: { id: number; stage: number }[] = [];
      let refused: string | null = null;
      for (const d of open) {
        if (d.row.lomApprovalStatus === 'approved') {
          if (permErr) refused = 'HR permission required to change approved LOM';
          continue;
        }
        const step = await decideChainApproval(companyId, 'LOM', { currentStage: d.row.lomApprovalStage, status: 'pending_hr' }, { request, userId, subjectEmployeeId: employeeId, hrPermission: 'workforce.ot.approve', managerLevel: 'l1' as const });
        if (step.kind === 'forbidden') refused = step.message;
        else if (step.kind === 'legacy' && permErr) refused = 'HR permission required';
        else if (step.kind === 'advance') forward.push({ id: d.row.id, stage: step.stage });
        if (refused) break;
      }
      if (refused) { skip(refused); continue; }
      if (forward.length > 0) {
        await prisma.$transaction(forward.map((f) => prisma.dailyAttendance.update({ where: { id: f.id }, data: { lomApprovalStage: f.stage } })));
        results.push({ employeeId, status: 'forwarded', message: 'Sent to the next approver, who sets the final hours' });
        continue;
      }

      const shares = shareMinutes(total, open.map((d) => d.limit));
      const actedAt = new Date();
      await prisma.$transaction(
        open.map((d, i) =>
          prisma.dailyAttendance.update({
            where: { id: d.row.id },
            data: { lomApprovalStatus: 'approved', lomApprovedMinutes: shares[i], lomActionByUserId: userId, lomActionAt: actedAt },
          }),
        ),
      );
      await refreshSummaryForDate(employeeId, open[0].row.date);
      await audit({
        companyId,
        entityType: 'MonthlyLom',
        entityId: employeeId,
        entityRef: `${year}-${String(month).padStart(2, '0')}`,
        action: 'APPROVE',
        actor: { userId, source: 'user' },
        before: { approvedMinutes: open.reduce((s, d) => s + d.approved, 0) },
        after: { approvedMinutes: total, calculatedMinutes: limit, days: open.length },
        remark: total === limit ? null : `Changed from the calculated ${limit} min to ${total} min`,
      });
      results.push({ employeeId, status: 'approved' });
    } catch (err) {
      skip(safeErrorMessage(err, 'Could not approve'));
    }
  }

  return NextResponse.json({
    approved: results.filter((r) => r.status === 'approved').length,
    forwarded: results.filter((r) => r.status === 'forwarded').length,
    skipped: results.filter((r) => r.status === 'skipped').length,
    results,
  });
}
