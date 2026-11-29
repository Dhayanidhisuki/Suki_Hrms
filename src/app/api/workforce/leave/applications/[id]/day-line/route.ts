/**
 * GET /api/workforce/leave/applications/[id]/day-line
 *
 * "Split by day" on the Leave Approval page (2026-11-29): every date of a
 * pending leave — working day, weekly off or holiday — with what approving
 * as-is counts, any earlier approver's proposal, the leave types the approver
 * can pick (with what is left of each) and the company's sandwich rule, so the
 * page can pre-fill the off days the same way the server will.
 *
 * Only someone who may approve the leave now can read it.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { resolveOwnEmployeeId, isManagerOfAnyLevel } from '@/lib/reportingManager';
import { isAdminRequest } from '@/lib/adminApproval';
import { decideChainApproval } from '@/lib/approvalChainEngine';
import { refuseSelfApproval } from '@/lib/selfApproval';
import { loadDayLine } from '@/lib/leave/dayTypes';

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const userId = Number(request.headers.get('x-user-id'));
  const { id } = await params;
  const applicationId = Number(id);
  if (!Number.isInteger(applicationId)) return NextResponse.json({ error: 'Invalid id' }, { status: 400 });

  const app = await prisma.leaveApplication.findFirst({
    where: { id: applicationId, employee: { companyId: scope.companyId, deletedAt: null } },
  });
  if (!app) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (app.status !== 'pending_manager' && app.status !== 'pending_hr') {
    return NextResponse.json({ error: `This leave is already ${app.status}` }, { status: 409 });
  }
  const selfErr = await refuseSelfApproval(request, app.employeeId);
  if (selfErr) return selfErr;

  const step = await decideChainApproval(scope.companyId, 'LEAVE', { currentStage: app.approvalStage, status: app.status }, { request, userId, subjectEmployeeId: app.employeeId, hrPermission: 'workforce.leave.approve', managerLevel: 'any' });
  if (step.kind === 'forbidden') return NextResponse.json({ error: step.message }, { status: 403 });
  if (step.kind === 'legacy') {
    let allowed = isAdminRequest(request);
    if (!allowed && app.status === 'pending_hr') allowed = (await checkSpecificPermission(request, 'workforce.leave.approve')) === null;
    if (!allowed && app.status === 'pending_manager') {
      const own = await resolveOwnEmployeeId(userId);
      allowed = !!own && (await isManagerOfAnyLevel(own, app.employeeId));
    }
    if (!allowed) return NextResponse.json({ error: 'Forbidden — you cannot approve this leave' }, { status: 403 });
  }

  return NextResponse.json({ data: await loadDayLine(app, scope.companyId) });
}
