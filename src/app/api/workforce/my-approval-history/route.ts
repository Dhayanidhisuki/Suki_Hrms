/**
 * GET /api/workforce/my-approval-history
 *   The logged-in employee's own consolidated audit trail — same union and
 *   shape as /api/workforce/approval-history (shared via
 *   src/lib/approvalHistory.ts), but self-service: employeeId is resolved
 *   from the session (resolveOwnEmployeeId), never taken from a query
 *   param, and no RBAC permission is required beyond being a linked
 *   employee — same pattern as /api/workforce/my-leave.
 *
 *   Query: module=leave|mispunch|permission|on-duty|wfh|ot|promotion|
 *   transfer|designation-change (repeatable, default all) · status=... ·
 *   from=YYYY-MM-DD · to=YYYY-MM-DD (on appliedAt) · limit (default 200,
 *   max 1000).
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { resolveOwnEmployeeId } from '@/lib/reportingManager';
import { ALL_APPROVAL_MODULES, buildApprovalHistory, type ApprovalModule } from '@/lib/approvalHistory';

export async function GET(request: NextRequest) {
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
  }
  const ownEmployeeId = await resolveOwnEmployeeId(userId);
  if (!ownEmployeeId) {
    return NextResponse.json({ error: 'This login has no linked employee record' }, { status: 403 });
  }
  const employee = await prisma.employee.findUnique({ where: { id: ownEmployeeId }, select: { companyId: true } });
  if (!employee) {
    return NextResponse.json({ error: 'Employee record not found' }, { status: 404 });
  }

  const sp = request.nextUrl.searchParams;
  const requested = sp.getAll('module').filter((m): m is ApprovalModule => ALL_APPROVAL_MODULES.includes(m as ApprovalModule));

  const result = await buildApprovalHistory({
    companyId: employee.companyId,
    modules: requested,
    status: sp.get('status'),
    employeeId: ownEmployeeId,
    from: sp.get('from'),
    to: sp.get('to'),
    limit: Number(sp.get('limit')) || undefined,
  });

  return NextResponse.json(result);
}
