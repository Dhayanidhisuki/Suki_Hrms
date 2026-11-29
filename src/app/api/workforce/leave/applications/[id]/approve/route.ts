/**
 * POST /api/workforce/leave/applications/[id]/approve
 *
 * Two-stage approval (Manager → HR), per BRD §11:
 *   Stage 1 (pending_manager): only the employee's own Reporting Manager
 *     (Level 1 or Level 2) may act. Advances to pending_hr. No balance
 *     deduction or attendance write yet.
 *   Stage 2 (pending_hr): requires workforce.leave.approve. Deducts from
 *     the balance ledger, marks every date in [fromDate, toDate] as a
 *     "Leave" day in DailyAttendance, and flips the application to
 *     approved.
 *
 * Body (optional, 2026-11-29): { dayTypes: [{ date, kind, leaveMasterId }] } —
 * the approver's leave type for each day ("Split by day", src/lib/leave/dayTypes.ts).
 * Any approver may send it. Before the last step it is kept as a proposal the
 * next approver starts from; at the last step (or from the latest proposal when
 * nothing is sent) the leave is approved split into one leave per type.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { resolveOwnEmployeeId, isManagerOfAnyLevel } from '@/lib/reportingManager';
import { isAdminRequest } from '@/lib/adminApproval';
import { checkCanApprove, commitLeaveApproval, planFor, LeaveApprovalError, type LeaveApprovalTarget } from '@/lib/leave/finalizeApproval';
import { commitSplit, finalDayTypes, parseDayTypes, planSplit } from '@/lib/leave/dayTypes';
import type { PlannedDay } from '@/lib/leave/sandwichRules';
import { latestProposal, recordApprovalEdits, stageLabelFor } from '@/lib/approvalEdits';
import { notifyEssRequest, formatPeriod } from '@/lib/ess/notifyRequest';
import { decideChainApproval } from '@/lib/approvalChainEngine';
import { refuseSelfApproval } from '@/lib/selfApproval';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { id } = await params;
  const applicationId = parseInt(id);
  const userId = Number(request.headers.get('x-user-id'));

  const application = await prisma.leaveApplication.findFirst({
    where: { id: applicationId, employee: { companyId: scope.companyId, deletedAt: null } },
    include: { leaveMaster: { select: { code: true, isPaid: true, countSandwichedNonWorking: true } } },
  });
  if (!application) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  // Security audit 2026-11-07 (A4): no self-approval.
  const selfErr = await refuseSelfApproval(request, application.employeeId);
  if (selfErr) return selfErr;

  const body = (await request.json().catch(() => null)) as { dayTypes?: unknown } | null;
  let sentDayTypes: PlannedDay[] | null = null;
  if (body?.dayTypes !== undefined && body.dayTypes !== null) {
    sentDayTypes = parseDayTypes(body.dayTypes);
    if (!sentDayTypes) return NextResponse.json({ error: 'dayTypes must be a list of { date, kind, leaveMasterId }' }, { status: 400 });
  }
  const stageLabel = stageLabelFor(request, application.status, application.approvalStage);

  /** Saves the approver's day types as the proposal the next approver starts from. */
  const saveProposal = async (): Promise<NextResponse | null> => {
    if (!sentDayTypes) return null;
    const plan = await planSplit(application, scope.companyId, sentDayTypes);
    if (!plan.ok) return NextResponse.json({ error: plan.error }, { status: 400 });
    const previous = await latestProposal('LEAVE', applicationId, 'dayTypes');
    const next = JSON.stringify(plan.wanted);
    if (next !== (previous ?? JSON.stringify(plan.line.defaults))) {
      await recordApprovalEdits(prisma, { companyId: scope.companyId, flow: 'LEAVE', requestId: applicationId, userId, stageLabel, changes: [{ field: 'dayTypes', from: previous, to: next }] });
    }
    return null;
  };

  // ── Masters > Approval Chain ───────────────────────────────────────────
  // A leave that started under configured approvers follows them; others use
  // the built-in Manager → HR stages below.
  const chainStep = await decideChainApproval(scope.companyId, 'LEAVE', { currentStage: application.approvalStage, status: application.status }, { request, userId, subjectEmployeeId: application.employeeId, hrPermission: 'workforce.leave.approve', managerLevel: 'any' });
  if (chainStep.kind === 'forbidden') return NextResponse.json({ error: chainStep.message }, { status: 403 });
  if (chainStep.kind === 'advance') {
    const bad = await saveProposal();
    if (bad) return bad;
    const updated = await prisma.leaveApplication.update({
      where: { id: applicationId },
      data: { status: chainStep.status, approvalStage: chainStep.stage, managerActionByUserId: userId, managerActionAt: new Date() },
    });
    return NextResponse.json({ message: `Approved, forwarded to ${chainStep.label}`, data: updated });
  }
  const chainFinal = chainStep.kind === 'final';

  // ── Stage 1: Manager approval ──────────────────────────────────────────
  if (!chainFinal && application.status === 'pending_manager') {
    const ownEmployeeId = await resolveOwnEmployeeId(userId);
    if (!isAdminRequest(request) && (!ownEmployeeId || !(await isManagerOfAnyLevel(ownEmployeeId, application.employeeId)))) {
      return NextResponse.json(
        { error: "Forbidden — only the employee's Reporting Manager can approve this stage" },
        { status: 403 }
      );
    }
    const bad = await saveProposal();
    if (bad) return bad;
    const updated = await prisma.leaveApplication.update({
      where: { id: applicationId },
      data: {
        status: 'pending_hr',
        managerActionByUserId: userId,
        managerActionAt: new Date(),
      },
    });
    return NextResponse.json({ message: 'Approved by manager, forwarded to HR', data: updated });
  }

  // ── Stage 2: HR approval ───────────────────────────────────────────────
  if (chainFinal || application.status === 'pending_hr') {
    if (!chainFinal) {
      const permErr = await checkSpecificPermission(request, 'workforce.leave.approve');
      if (permErr) return permErr;
    }

    // Day types chosen now or by an earlier approver: approve split by type.
    const dayTypes = await finalDayTypes(application, scope.companyId, sentDayTypes);
    if (dayTypes.kind === 'error') return NextResponse.json({ error: dayTypes.message }, { status: 400 });
    if (dayTypes.kind === 'split') {
      const previous = await latestProposal('LEAVE', applicationId, 'dayTypes');
      const next = JSON.stringify(dayTypes.plan.wanted);
      try {
        const res = await commitSplit(application, scope.companyId, dayTypes.plan, userId || null);
        if (!res.ok) return NextResponse.json({ error: res.block.message, reason: res.block.reason }, { status: 409 });
        if (sentDayTypes && next !== previous) {
          await recordApprovalEdits(prisma, { companyId: scope.companyId, flow: 'LEAVE', requestId: applicationId, userId, stageLabel, changes: [{ field: 'dayTypes', from: previous, to: next }] });
        }
        await notifyEssRequest({
          companyId: scope.companyId,
          kind: 'LEAVE',
          action: 'APPROVED',
          employeeId: application.employeeId,
          requestId: applicationId,
          period: formatPeriod(application.fromDate, application.toDate),
          reason: `Approved as ${res.summary}`,
          linkPath: `/ess/leave?open=${applicationId}`,
        });
        const updated = await prisma.leaveApplication.findUnique({ where: { id: applicationId } });
        return NextResponse.json({ ...updated, splitInto: res.applicationIds, summary: res.summary });
      } catch (err) {
        if (err instanceof LeaveApprovalError) return NextResponse.json({ error: err.message, reason: err.block.reason }, { status: 409 });
        throw err;
      }
    }

    const target: LeaveApprovalTarget = {
      id: applicationId,
      companyId: scope.companyId,
      employeeId: application.employeeId,
      leaveMasterId: application.leaveMasterId,
      fromDate: application.fromDate,
      toDate: application.toDate,
      numberOfDays: Number(application.numberOfDays),
      isHalfDay: application.isHalfDay,
      leaveCode: application.leaveMaster.code,
      isPaid: application.leaveMaster.isPaid,
      countSandwichedNonWorking: application.leaveMaster.countSandwichedNonWorking,
    };

    // Approving writes DailyAttendance rows and moves the balance ledger —
    // the guards live with the commit so the bulk paths apply them
    // identically. One plan feeds both so nothing is computed twice.
    const plan = await planFor(target);
    const blocked = await checkCanApprove(target, plan);
    if (blocked) return NextResponse.json({ error: blocked.message, reason: blocked.reason }, { status: 409 });

    try {
      await commitLeaveApproval(target, plan, userId || null);
    } catch (err) {
      if (err instanceof LeaveApprovalError) return NextResponse.json({ error: err.message, reason: err.block.reason }, { status: 409 });
      throw err;
    }

    // Final stage only: at pending_manager the application has merely moved on,
    // which is not an outcome the employee needs telling about.
    await notifyEssRequest({
      companyId: scope.companyId,
      kind: 'LEAVE',
      action: 'APPROVED',
      employeeId: application.employeeId,
      requestId: applicationId,
      period: formatPeriod(application.fromDate, application.toDate),
      linkPath: `/ess/leave?open=${applicationId}`,
    });

    const updated = await prisma.leaveApplication.findUnique({ where: { id: applicationId } });
    return NextResponse.json(updated);
  }

  return NextResponse.json(
    { error: `Cannot approve a ${application.status} application` },
    { status: 409 }
  );
}
