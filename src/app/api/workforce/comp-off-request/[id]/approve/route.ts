/**
 * POST /api/workforce/comp-off-request/[id]/approve
 *   — approve a comp-off request. Credits the comp-off days (Leave Policy hour
 *   slabs, or what an approver chose) to the employee's balance and marks the
 *   request as approved.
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
import { isCreditDays, latestProposal, recordApprovalEdits, stageLabelFor } from '@/lib/approvalEdits';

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

  // Approver changes (2026-11-29): { creditDays } — ½, 1, 1½ or 2. Before the
  // last step it is a proposal the next approver starts from; the last step
  // credits it (else the latest proposal, else the Leave Policy hour slabs).
  const body = (await request.json().catch(() => null)) as { creditDays?: unknown } | null;
  const sentDays = body?.creditDays;
  if (sentDays !== undefined && sentDays !== null && !isCreditDays(sentDays)) {
    return NextResponse.json({ error: 'creditDays must be 0.5, 1, 1.5 or 2' }, { status: 400 });
  }
  const stageLabel = stageLabelFor(request, 'pending_hr', req.approvalStage);
  const policyDays = await compOffDaysEarned(scope.companyId, req.employeeId, req.workedDate);
  const proposal = await latestProposal('COMP_OFF', reqId, 'creditDays');
  const current = proposal != null ? Number(proposal) : policyDays;
  const saveDays = async () => {
    if (typeof sentDays !== 'number' || sentDays === current) return;
    await recordApprovalEdits(prisma, { companyId: scope.companyId, flow: 'COMP_OFF', requestId: reqId, userId, stageLabel, changes: [{ field: 'creditDays', from: String(current), to: String(sentDays) }] });
  };

  // Masters > Approval Chain: a request started under configured approvers follows them.
  const step = await decideChainApproval(scope.companyId, 'COMP_OFF', { currentStage: req.approvalStage, status: 'pending_hr' }, { request, userId, subjectEmployeeId: req.employeeId, hrPermission: 'workforce.leave.approve', managerLevel: 'any' });
  if (step.kind === 'forbidden') return NextResponse.json({ error: step.message }, { status: 403 });
  if (step.kind === 'legacy' && permErr) return permErr;
  if (step.kind === 'advance') {
    await saveDays();
    await prisma.compOffRequest.update({ where: { id: reqId }, data: { approvalStage: step.stage } });
    return NextResponse.json({ ok: true, message: `Approved, forwarded to ${step.label}` });
  }

  // BRD §29: comp-off is frozen with the month it was earned in.
  const freezeErr = await checkMonthNotFrozen(req.employeeId, req.workedDate);
  if (freezeErr) return freezeErr;

  await saveDays();
  // Credit the comp-off days to the employee's balance.
  const coDays = typeof sentDays === 'number' ? sentDays : current;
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
    reason: [req.reason, coDays !== policyDays ? `credited ${coDays} day(s) (policy gives ${policyDays})` : null].filter(Boolean).join(' — ') || undefined,
    linkPath: `/ess/comp-off?open=${reqId}`,
  });

  return NextResponse.json(updated);
}
