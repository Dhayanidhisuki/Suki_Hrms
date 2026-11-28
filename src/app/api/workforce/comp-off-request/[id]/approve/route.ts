/**
 * POST /api/workforce/comp-off-request/[id]/approve
 *   — approve a comp-off request. Credits 1 comp-off day to the employee's
 *   leave balance and marks the request as approved.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { decideChainApproval } from '@/lib/approvalChainEngine';
import { creditCompOff } from '@/lib/compOffTransactions';
import { compOffDaysEarned } from '@/lib/compOffCredits';
import { checkMonthNotFrozen } from '@/lib/attendanceFreeze';
import { notifyEssRequest, formatPeriod } from '@/lib/ess/notifyRequest';
import { refuseSelfApproval } from '@/lib/selfApproval';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
  }
  // Checked after the record is loaded: Masters > Approval Chain may name someone else.
  const permErr = await checkSpecificPermission(request, 'workforce.leave.approve');
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { id } = await params;
  const reqId = Number(id);
  const req = await prisma.compOffRequest.findUnique({
    where: { id: reqId },
    include: { employee: { select: { companyId: true } } },
  });
  if (!req) {
    return NextResponse.json({ error: 'Request not found' }, { status: 404 });
  }
  if (req.employee.companyId !== scope.companyId) {
    return NextResponse.json({ error: 'Not in your company' }, { status: 403 });
  }
  if (req.status !== 'pending') {
    return NextResponse.json({ error: `Request is already ${req.status}` }, { status: 409 });
  }

  // Security audit 2026-11-07 (A4): no self-approval.
  const selfErr = await refuseSelfApproval(request, req.employeeId);
  if (selfErr) return selfErr;

  // Masters > Approval Chain: a request started under configured approvers follows them.
  const step = await decideChainApproval(scope.companyId, 'COMP_OFF', { currentStage: req.approvalStage, status: 'pending_hr' }, { request, userId, subjectEmployeeId: req.employeeId, hrPermission: 'workforce.leave.approve', managerLevel: 'any' });
  if (step.kind === 'forbidden') return NextResponse.json({ error: step.message }, { status: 403 });
  if (step.kind === 'legacy' && permErr) return permErr;
  if (step.kind === 'advance') {
    await prisma.compOffRequest.update({ where: { id: reqId }, data: { approvalStage: step.stage } });
    return NextResponse.json({ ok: true, message: `Approved, forwarded to ${step.label}` });
  }

  // BRD §29: comp-off is frozen with the month it was earned in.
  const freezeErr = await checkMonthNotFrozen(req.employeeId, req.workedDate);
  if (freezeErr) return freezeErr;

  // Credit 1 comp-off day to the employee's leave balance
  const coDays = await compOffDaysEarned(scope.companyId, req.employeeId, req.workedDate);
  await creditCompOff(req.employeeId, coDays, req.requestedDate, 'COMP_OFF_REQUEST', reqId, `Comp-off request approved for working on ${req.workedDate.toISOString().slice(0, 10)}`);

  const updated = await prisma.compOffRequest.update({
    where: { id: reqId },
    data: {
      status: 'approved',
      approvedByUserId: userId,
      approvedAt: new Date(),
    },
  });

  await notifyEssRequest({
    companyId: scope.companyId,
    kind: 'COMP_OFF',
    action: 'APPROVED',
    employeeId: req.employeeId,
    requestId: reqId,
    period: formatPeriod(req.requestedDate),
    reason: req.reason ?? undefined,
    linkPath: `/ess/comp-off?open=${reqId}`,
  });

  return NextResponse.json(updated);
}
