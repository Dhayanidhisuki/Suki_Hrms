/**
 * GET  /api/workforce/wfh?scope=mine|manager|hr
 *      — mine: the logged-in employee's own WFH requests, any status.
 *      — manager: pending_manager requests for this manager's reports
 *        (hierarchy-gated, no RBAC permission needed).
 *      — hr: all pending_hr requests for the company (RBAC-gated on
 *        workforce.wfh.view).
 * POST /api/workforce/wfh
 *      — the logged-in employee applies for Work From Home on a date
 *        range. Self-service: employeeId is resolved from the session,
 *        never taken from the request body. New requests start at
 *        'pending_manager' (two-stage approval: Manager → HR).
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { resolveOwnEmployeeId } from '@/lib/reportingManager';
import { chainStart, chainQueueStages } from '@/lib/approvalChainEngine';
import { wfhRequestSchema } from '@/lib/validations/workforce';
import { notifyEssRequest, formatPeriod } from '@/lib/ess/notifyRequest';
import { checkRangeNotFrozen } from '@/lib/attendanceFreeze';
import { flowOnHoldResponse } from '@/lib/approvalFlowAccess';
import { ADMIN_APPROVED_SCOPE, ADMIN_APPROVED_STATUSES, ADMIN_APPROVED_TAKE, adminApprovedGuard } from '@/lib/adminApprovedScope';

export async function GET(request: NextRequest) {
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
  }
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const scopeParam = request.nextUrl.searchParams.get('scope') ?? 'mine';
  const include = { employee: { select: { id: true, employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true } } };

  if (scopeParam === 'mine') {
    const ownEmployeeId = await resolveOwnEmployeeId(userId);
    if (!ownEmployeeId) {
      return NextResponse.json({ error: 'This login has no linked employee record' }, { status: 403 });
    }
    const data = await prisma.wfhRequest.findMany({ where: { employeeId: ownEmployeeId }, include, orderBy: { appliedAt: 'desc' } });
    return NextResponse.json({ data });
  }

  if (scopeParam === 'manager') {
    const ownEmployeeId = await resolveOwnEmployeeId(userId);
    // Requests assigned to this caller's role / login by Masters > Approval Chain.
    const { assigned } = await chainQueueStages(scope.companyId, 'WFH', { userId, roleId: Number(request.headers.get('x-role-id')) || null });
    if (!ownEmployeeId && assigned.length === 0) {
      return NextResponse.json({ error: 'This login has no linked employee record' }, { status: 403 });
    }
    const data = await prisma.wfhRequest.findMany({
      where: { OR: [
          ...(ownEmployeeId ? [{ status: 'pending_manager', employee: { reportingManagerId: ownEmployeeId, companyId: scope.companyId, deletedAt: null } }] : []),
          ...(assigned.length ? [{ status: { in: ['pending_manager', 'pending_hr'] }, approvalStage: { in: assigned }, employee: { companyId: scope.companyId } }] : []),
        ], },
      include,
      orderBy: { appliedAt: 'asc' },
    });
    return NextResponse.json({ data });
  }

  if (scopeParam === 'hr') {
    const permErr = await checkSpecificPermission(request, 'workforce.wfh.view');
    if (permErr) return permErr;
    // Stages Masters > Approval Chain gives to a role / named person are theirs, not the HR queue's.
    const chainSplit = await chainQueueStages(scope.companyId, 'WFH', { userId, roleId: Number(request.headers.get('x-role-id')) || null });
    const notHr = [...chainSplit.assigned, ...chainSplit.other];
    const data = await prisma.wfhRequest.findMany({
      where: { status: 'pending_hr', ...(notHr.length ? { OR: [{ approvalStage: null }, { approvalStage: { notIn: notHr } }] } : {}), employee: { companyId: scope.companyId } },
      include,
      orderBy: { appliedAt: 'asc' },
    });
    return NextResponse.json({ data });
  }

  // What this caller has already acted on, at either stage. Needs no grant:
  // it is filtered to their own recorded action, so it can only ever return
  // requests they personally decided. Without this an approval vanishes the
  // moment it is actioned, leaving the approver no record of what they did.
  if (scopeParam === 'actioned') {
    const data = await prisma.wfhRequest.findMany({
      where: {
        employee: { companyId: scope.companyId },
        OR: [{ managerActionByUserId: userId }, { approvedByUserId: userId }],
      },
      include,
      orderBy: [{ approvedAt: 'desc' }, { managerActionAt: 'desc' }],
      take: 50,
    });
    return NextResponse.json({ data });
  }

  // Admin only: every approved / revoked request in the company, so the Admin
  // can revoke an approval someone else gave (src/lib/adminApprovedScope.ts).
  if (scopeParam === ADMIN_APPROVED_SCOPE) {
    const adminErr = adminApprovedGuard(request);
    if (adminErr) return adminErr;
    const data = await prisma.wfhRequest.findMany({
      where: { employee: { companyId: scope.companyId }, status: { in: ADMIN_APPROVED_STATUSES } },
      include,
      orderBy: [{ approvedAt: 'desc' }, { id: 'desc' }],
      take: ADMIN_APPROVED_TAKE,
    });
    return NextResponse.json({ data });
  }

  return NextResponse.json({ error: 'scope must be one of: mine, manager, hr, actioned, approved' }, { status: 400 });
}

export async function POST(request: NextRequest) {
  // Masters > Approval Chain: no new requests while this flow is on Hold.
  const flowHold = await flowOnHoldResponse(Number(request.headers.get('x-company-id')) || 0, 'WFH');
  if (flowHold) return flowHold;
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
  }

  const ownEmployeeId = await resolveOwnEmployeeId(userId);
  if (!ownEmployeeId) {
    return NextResponse.json({ error: 'This login has no linked employee record' }, { status: 403 });
  }

  const parsed = wfhRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  const freezeErr = await checkRangeNotFrozen(ownEmployeeId, parsed.data.fromDate, parsed.data.toDate);
  if (freezeErr) return freezeErr;

  // Masters > Approval Chain: with approvers set for this flow, start at Approver 1.
  const chain = await chainStart((await prisma.employee.findUnique({ where: { id: ownEmployeeId }, select: { companyId: true } }))?.companyId ?? 0, 'WFH', ownEmployeeId);
  const record = await prisma.wfhRequest.create({
    data: {
      ...(chain ? { status: chain.status, approvalStage: chain.stage } : {}),
      employeeId: ownEmployeeId,
      fromDate: parsed.data.fromDate,
      toDate: parsed.data.toDate,
      reason: parsed.data.reason,
      remarks: parsed.data.remarks ?? null,
    },
  });

  await notifyEssRequest({
    kind: 'WFH',
    action: 'SUBMITTED',
    employeeId: record.employeeId,
    requestId: record.id,
    period: formatPeriod(record.fromDate, record.toDate),
    reason: record.reason,
    linkPath: `/approvals/workforce/wfh?open=${record.id}`,
  });

  return NextResponse.json(record, { status: 201 });
}
