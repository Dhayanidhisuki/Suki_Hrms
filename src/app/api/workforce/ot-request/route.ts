/**
 * GET  /api/workforce/ot-request?scope=mine|manager|hr|actioned
 *      — mine: the logged-in employee's own requests, any status.
 *      — manager / hr: the requests waiting at a step of Masters > Approval Chain
 *        (src/lib/otFlow.ts) — manager: the caller's own reports at a Reporting
 *        Manager step, plus steps given to their role or login; hr: HR steps,
 *        gated by workforce.ot.view. With no flow set both answer
 *        { data: [], noFlow: true }. finalStage: approving ends the flow.
 *      — actioned: what this caller has personally decided, at either stage.
 *      — approved (Admin only): every approved / revoked request in the company.
 * POST /api/workforce/ot-request
 *      — the logged-in employee asks to be credited overtime for one of
 *        their own days. Self-service: employeeId is resolved from the
 *        session, never taken from the request body. Starts at Approver 1 of
 *        the OT flow; waits if none is set. Distinct from the biometric-flagged OT
 *        queue (/api/workforce/attendance/ot) — this is for OT the
 *        employee is claiming themselves, not what punches already show.
 *        DailyAttendance is untouched until the last approver approves.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { resolveOwnEmployeeId } from '@/lib/reportingManager';
import { otRequestSchema } from '@/lib/validations/workforce';
import { notifyEssRequest, formatPeriod } from '@/lib/ess/notifyRequest';
import { checkMonthNotFrozen } from '@/lib/attendanceFreeze';
import { flowOnHoldResponse } from '@/lib/approvalFlowAccess';
import { chainQueueStages, type ChainStage } from '@/lib/approvalChainEngine';
import { alignWaitingOtClaims, isFinalStage } from '@/lib/otFlow';
import { withOtClaimEdits } from '@/lib/approvalRows';
import { ADMIN_APPROVED_SCOPE, ADMIN_APPROVED_STATUSES, ADMIN_APPROVED_TAKE, adminApprovedGuard } from '@/lib/adminApprovedScope';

/** Marks the requests whose approval ends the flow. */
function withFinalStage<T extends { approvalStage: number | null; employee: { reportingManagerId: number | null } }>(rows: T[], chain: ChainStage[]) {
  return rows.map((r) => ({ ...r, finalStage: isFinalStage(chain, r.approvalStage, r.employee.reportingManagerId != null) }));
}

export async function GET(request: NextRequest) {
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
  }
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const scopeParam = request.nextUrl.searchParams.get('scope') ?? 'mine';
  const include = {
    employee: { select: { id: true, employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true, reportingManagerId: true } },
  };

  if (scopeParam === 'mine') {
    const ownEmployeeId = await resolveOwnEmployeeId(userId);
    if (!ownEmployeeId) {
      return NextResponse.json({ error: 'This login has no linked employee record' }, { status: 403 });
    }
    const [data, jobInfo] = await Promise.all([
      prisma.oTRequest.findMany({
        where: { employeeId: ownEmployeeId },
        include,
        orderBy: { appliedAt: 'desc' },
      }),
      prisma.jobInfo.findFirst({ where: { employeeId: ownEmployeeId }, select: { overtimeAllowed: true } }),
    ]);
    return NextResponse.json({ data, overtimeAllowed: jobInfo?.overtimeAllowed ?? false });
  }

  if (scopeParam === 'manager' || scopeParam === 'hr') {
    const roleId = Number(request.headers.get('x-role-id')) || null;
    // Waiting requests are placed on the current flow before the queue is read.
    const chain = await alignWaitingOtClaims(scope.companyId);
    const { assigned, other } = await chainQueueStages(scope.companyId, 'OT', { userId, roleId });

    if (scopeParam === 'manager') {
      const ownEmployeeId = await resolveOwnEmployeeId(userId);
      if (!ownEmployeeId && assigned.length === 0) {
        return NextResponse.json({ error: 'This login has no linked employee record' }, { status: 403 });
      }
      if (chain.length === 0) return NextResponse.json({ data: [], noFlow: true });
      const mine: Record<string, unknown>[] = [];
      if (ownEmployeeId) mine.push({ status: 'pending_manager', employee: { reportingManagerId: ownEmployeeId, companyId: scope.companyId } });
      if (assigned.length) mine.push({ status: { in: ['pending_manager', 'pending_hr'] }, approvalStage: { in: assigned }, employee: { companyId: scope.companyId } });
      const data = await prisma.oTRequest.findMany({ where: { OR: mine }, include, orderBy: { appliedAt: 'asc' } });
      return NextResponse.json({ data: await withOtClaimEdits(withFinalStage(data, chain)) });
    }

    const permErr = await checkSpecificPermission(request, 'workforce.ot.view');
    if (permErr) return permErr;
    if (chain.length === 0) {
      const waiting = await prisma.oTRequest.count({
        where: { status: { in: ['pending_manager', 'pending_hr'] }, employee: { companyId: scope.companyId } },
      });
      return NextResponse.json({ data: [], noFlow: true, waiting });
    }
    // Steps the chain gives to a role / named person are theirs, not the HR queue's.
    const notHr = [...assigned, ...other];
    const data = await prisma.oTRequest.findMany({
      where: { status: 'pending_hr', employee: { companyId: scope.companyId }, ...(notHr.length ? { approvalStage: { notIn: notHr } } : {}) },
      include,
      orderBy: { appliedAt: 'asc' },
    });
    return NextResponse.json({ data: await withOtClaimEdits(withFinalStage(data, chain)) });
  }

  if (scopeParam === 'actioned') {
    const data = await prisma.oTRequest.findMany({
      where: {
        employee: { companyId: scope.companyId },
        OR: [{ managerActionByUserId: userId }, { hrActionByUserId: userId }],
      },
      include,
      orderBy: [{ hrActionAt: 'desc' }, { managerActionAt: 'desc' }],
      take: 50,
    });
    return NextResponse.json({ data: await withOtClaimEdits(data) });
  }

  // Admin only: every approved / revoked OT request in the company, so the
  // Admin can revoke an approval someone else gave (src/lib/adminApprovedScope.ts).
  if (scopeParam === ADMIN_APPROVED_SCOPE) {
    const adminErr = adminApprovedGuard(request);
    if (adminErr) return adminErr;
    const data = await prisma.oTRequest.findMany({
      where: { employee: { companyId: scope.companyId }, status: { in: ADMIN_APPROVED_STATUSES } },
      include,
      orderBy: [{ hrActionAt: 'desc' }, { managerActionAt: 'desc' }, { id: 'desc' }],
      take: ADMIN_APPROVED_TAKE,
    });
    return NextResponse.json({ data: await withOtClaimEdits(data) });
  }

  return NextResponse.json({ error: 'scope must be one of: mine, manager, hr, actioned, approved' }, { status: 400 });
}

export async function POST(request: NextRequest) {
  // Masters > Approval Chain: no new requests while this flow is on Hold.
  const flowHold = await flowOnHoldResponse(Number(request.headers.get('x-company-id')) || 0, 'OT');
  if (flowHold) return flowHold;
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
  }

  const ownEmployeeId = await resolveOwnEmployeeId(userId);
  if (!ownEmployeeId) {
    return NextResponse.json({ error: 'This login has no linked employee record' }, { status: 403 });
  }

  const parsed = otRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  const freezeErr = await checkMonthNotFrozen(ownEmployeeId, parsed.data.date);
  if (freezeErr) return freezeErr;

  // One open OT request per day — same guard Mis-Punch uses. Without it an
  // employee could stack several claims for the same date and whichever the
  // approver actioned last would silently be the one that landed.
  const existing = await prisma.oTRequest.findFirst({
    where: {
      employeeId: ownEmployeeId,
      date: parsed.data.date,
      status: { in: ['pending_manager', 'pending_hr'] },
    },
    select: { id: true },
  });
  if (existing) {
    return NextResponse.json(
      { error: `You already have an OT request for this date awaiting approval (#${existing.id}). Cancel or wait for it to be actioned before raising another.` },
      { status: 409 }
    );
  }

  const record = await prisma.oTRequest.create({
    data: {
      employeeId: ownEmployeeId,
      date: parsed.data.date,
      requestedMinutes: parsed.data.requestedMinutes,
      reason: parsed.data.reason,
    },
  });

  // Place it on the OT flow straight away; with none set it waits as it is.
  await alignWaitingOtClaims(Number(request.headers.get('x-company-id')) || 0, [record.id]);

  await notifyEssRequest({
    kind: 'OT',
    action: 'SUBMITTED',
    employeeId: record.employeeId,
    requestId: record.id,
    period: formatPeriod(record.date),
    reason: record.reason,
    linkPath: '/approvals/workforce/overtime',
  });

  return NextResponse.json(record, { status: 201 });
}
