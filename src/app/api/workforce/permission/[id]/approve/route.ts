/**
 * POST /api/workforce/permission/[id]/approve
 *
 * Two-stage approval (Manager → HR):
 *   Stage 1 (pending_manager): only the employee's own Reporting Manager
 *     (Level 1 or Level 2) may act. Advances to pending_hr.
 *   Stage 2 (pending_hr): requires workforce.permission.approve. Sums this
 *     employee's other already-approved permission hours in the same
 *     calendar month, adds this request's hours, and compares the total
 *     against the company's PermissionPolicy.freeHoursPerMonth (defaulting
 *     to 2h if the company has never set one). If the total exceeds the
 *     allowance, the request is flagged (exceedsAllowance/excessHours) for
 *     HR to action as a manual LOP correction.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { decideChainApproval } from '@/lib/approvalChainEngine';
import { getCompanyId, findEmployeeInCompany } from '@/lib/companyScope';
import { notifyEssRequest, formatPeriod } from '@/lib/ess/notifyRequest';
import { resolveOwnEmployeeId, isManagerOfAnyLevel } from '@/lib/reportingManager';
import { isAdminRequest } from '@/lib/adminApproval';
import { getFreeHoursPerMonth, getPermissionHeadroom, overAllowanceMessage } from '@/lib/permissionPolicy';
import { effectivePermissionHours, settlePermissionUsage } from '@/lib/permissionUsage';
import { checkMonthNotFrozen } from '@/lib/attendanceFreeze';
import { recheckCompOffQueue } from '@/lib/attendanceHistory';
import { refuseSelfApproval } from '@/lib/selfApproval';
import { changeSentence, clockValue, parseClock, recordApprovalEdits, stageLabelFor, trailTime12, wallClockOn } from '@/lib/approvalEdits';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { id } = await params;
  const requestId = Number(id);
  const userId = Number(request.headers.get('x-user-id'));

  const found = await prisma.permissionRequest.findUnique({ where: { id: requestId } });
  if (!found) {
    return NextResponse.json({ error: 'Permission request not found' }, { status: 404 });
  }
  if (!(await findEmployeeInCompany(found.employeeId, scope.companyId))) {
    return NextResponse.json({ error: 'Permission request not found' }, { status: 404 });
  }
  let record = found;

  // Security audit 2026-11-07 (A4): no self-approval.
  const selfErr = await refuseSelfApproval(request, record.employeeId);
  if (selfErr) return selfErr;

  // Approver changes (2026-11-29): { fromTime?, toTime? } as "HH:mm" on the
  // request's day. Written on the request (hours worked out again) once the
  // caller's step is checked; the trail keeps what it was.
  const body = (await request.json().catch(() => null)) as { fromTime?: unknown; toTime?: unknown } | null;
  const wantsEdit = !!body && (body.fromTime !== undefined || body.toTime !== undefined);
  const stageLabel = stageLabelFor(request, record.status, record.approvalStage);
  const applyEdit = async (): Promise<NextResponse | null> => {
    if (!wantsEdit || !body) return null;
    const pick = (value: unknown, now: Date) => {
      if (value === undefined) return now;
      const m = parseClock(value);
      return m == null ? null : wallClockOn(record.date, m);
    };
    const fromTime = pick(body.fromTime, record.fromTime);
    const toTime = pick(body.toTime, record.toTime);
    if (!fromTime || !toTime) return NextResponse.json({ error: 'From and To must be times like 09:30' }, { status: 400 });
    if (toTime.getTime() <= fromTime.getTime()) return NextResponse.json({ error: 'To must be after From.' }, { status: 400 });
    const hours = Math.round(((toTime.getTime() - fromTime.getTime()) / 3_600_000) * 100) / 100;
    if (hours > 12) return NextResponse.json({ error: 'A permission cannot be longer than 12 hours.' }, { status: 400 });
    // The monthly allowance is a hard cap (2026-12-04): an approver who
    // lengthens the request cannot take the month past it either.
    if (hours > Number(record.hours)) {
      const headroom = await getPermissionHeadroom(record.employeeId, record.date, record.id);
      if (hours > headroom.remainingHours) {
        return NextResponse.json(
          { error: overAllowanceMessage(headroom, hours, record.date), ...headroom, requestedHours: hours },
          { status: 400 }
        );
      }
    }
    const saved = await recordApprovalEdits(prisma, {
      companyId: scope.companyId,
      flow: 'PERMISSION',
      requestId,
      userId,
      stageLabel,
      changes: [
        { field: 'fromTime', from: clockValue(record.fromTime), to: clockValue(fromTime) },
        { field: 'toTime', from: clockValue(record.toTime), to: clockValue(toTime) },
      ],
    });
    if (saved > 0) {
      record = await prisma.permissionRequest.update({ where: { id: requestId }, data: { fromTime, toTime, hours } });
    }
    return null;
  };

  // ── Stage 1: Manager approval ──────────────────────────────────────────
  // ── Masters > Approval Chain ───────────────────────────────────────────
  // A request that started under configured approvers follows them; others
  // use the built-in Manager → HR stages below.
  const chainStep = await decideChainApproval((await prisma.employee.findUnique({ where: { id: record.employeeId }, select: { companyId: true } }))?.companyId ?? 0, 'PERMISSION', { currentStage: record.approvalStage, status: record.status }, { request, userId, subjectEmployeeId: record.employeeId, hrPermission: 'workforce.permission.approve', managerLevel: 'any' as const });
  if (chainStep.kind === 'forbidden') return NextResponse.json({ error: chainStep.message }, { status: 403 });
  if (chainStep.kind === 'advance') {
    const bad = await applyEdit();
    if (bad) return bad;
    const updated = await prisma.permissionRequest.update({
      where: { id: requestId },
      data: { status: chainStep.status, approvalStage: chainStep.stage, managerActionByUserId: userId, managerActionAt: new Date() },
    });
    return NextResponse.json({ message: `Approved, forwarded to ${chainStep.label}`, data: updated });
  }
  const chainFinal = chainStep.kind === 'final';

  if (!chainFinal && record.status === 'pending_manager') {
    const ownEmployeeId = await resolveOwnEmployeeId(userId);
    if (!isAdminRequest(request) && (!ownEmployeeId || !(await isManagerOfAnyLevel(ownEmployeeId, record.employeeId)))) {
      return NextResponse.json(
        { error: "Forbidden — only the employee's Reporting Manager can approve this stage" },
        { status: 403 }
      );
    }
    const bad = await applyEdit();
    if (bad) return bad;
    const updated = await prisma.permissionRequest.update({
      where: { id: requestId },
      data: {
        status: 'pending_hr',
        managerActionByUserId: userId,
        managerActionAt: new Date(),
      },
    });
    return NextResponse.json({ message: 'Approved by manager, forwarded to HR', data: updated });
  }

  // ── Stage 2: HR approval ───────────────────────────────────────────────
  if (chainFinal || record.status === 'pending_hr') {
    if (!chainFinal) {
      const permErr = await checkSpecificPermission(request, 'workforce.permission.approve');
      if (permErr) return permErr;
    }

    // Approved permission excuses LOM minutes and its excess becomes LOP —
    // both are pay inputs, so a locked month cannot take a new approval.
    const freezeErr = await checkMonthNotFrozen(record.employeeId, record.date);
    if (freezeErr) return freezeErr;

    const bad = await applyEdit();
    if (bad) return bad;

    const monthStart = new Date(Date.UTC(record.date.getUTCFullYear(), record.date.getUTCMonth(), 1));
    const monthEnd = new Date(Date.UTC(record.date.getUTCFullYear(), record.date.getUTCMonth() + 1, 1));

    const otherApprovedThisMonth = await prisma.permissionRequest.findMany({
      where: { employeeId: record.employeeId, status: 'approved', date: { gte: monthStart, lt: monthEnd } },
      select: { hours: true, usedHours: true },
    });
    // Settled requests count only the hours actually used (permissionUsage.ts).
    const priorHours = otherApprovedThisMonth.reduce((sum, r) => sum + effectivePermissionHours(r), 0);
    const totalHours = priorHours + Number(record.hours);

    const freeHoursPerMonth = await getFreeHoursPerMonth(scope.companyId);

    const exceedsAllowance = totalHours > freeHoursPerMonth;
    const excessHours = exceedsAllowance ? Math.round((totalHours - freeHoursPerMonth) * 100) / 100 : 0;

    const updated = await prisma.permissionRequest.update({
      where: { id: requestId },
      data: { status: 'approved', approvedByUserId: userId, approvedAt: new Date(), exceedsAllowance, excessHours },
    });
    // If the day's punches are already in, give back what wasn't needed straight away.
    await settlePermissionUsage(prisma, record.employeeId, record.date);
    // Approved permission counts toward comp-off hours on a weekly off / holiday,
    // so a short day may now qualify — re-check its comp-off queue.
    await recheckCompOffQueue(prisma, record.employeeId, record.date, { userId, changedBySource: 'manual' });

    // Fire-and-forget: a notification must never fail the decision.
    await notifyEssRequest({
      companyId: scope.companyId,
      kind: 'PERMISSION',
      action: 'APPROVED',
      employeeId: record.employeeId,
      requestId: record.id,
      period: formatPeriod(record.date),
      reason: (await changeSentence('PERMISSION', record.id, { fromTime: { label: 'From', format: trailTime12 }, toTime: { label: 'To', format: trailTime12 } })) ?? undefined,
      linkPath: `/ess/permission?open=${record.id}`,
    });

    return NextResponse.json(updated);
  }

  return NextResponse.json(
    { error: `Request is already ${record.status} — nothing to approve` },
    { status: 409 }
  );
}
