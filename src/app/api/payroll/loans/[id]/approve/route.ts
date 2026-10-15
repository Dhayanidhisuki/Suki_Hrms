/**
 * POST /api/payroll/loans/[id]/approve
 *   Approve a pending loan (HR action). Advances status to 'approved'.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { decideChainApproval } from '@/lib/approvalChainEngine';
import { getCompanyId } from '@/lib/companyScope';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  // Checked after the loan is loaded: Masters > Approval Chain may name someone else.
  const permErr = await checkSpecificPermission(request, 'payroll.processing.manage');
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { id } = await params;
  const loanId = parseInt(id);
  const userId = Number(request.headers.get('x-user-id'));

  const loan = await prisma.loan.findFirst({ where: { id: loanId, companyId: scope.companyId } });
  if (!loan) return NextResponse.json({ error: 'Loan not found' }, { status: 404 });
  if (loan.status !== 'pending') {
    return NextResponse.json({ error: `Loan is already ${loan.status}` }, { status: 409 });
  }

  // Masters > Approval Chain: a loan raised under configured approvers follows them.
  const step = await decideChainApproval(scope.companyId, 'LOAN', { currentStage: loan.approvalStage, status: 'pending_hr' }, { request, userId: Number(request.headers.get('x-user-id')), subjectEmployeeId: loan.employeeId, hrPermission: 'payroll.processing.manage', managerLevel: 'any' as const });
  if (step.kind === 'forbidden') return NextResponse.json({ error: step.message }, { status: 403 });
  if (step.kind === 'legacy' && permErr) return permErr;
  if (step.kind === 'advance') {
    const forwarded = await prisma.loan.update({ where: { id: loanId }, data: { approvalStage: step.stage } });
    return NextResponse.json({ ...forwarded, message: `Approved, forwarded to ${step.label}` });
  }

  const updated = await prisma.loan.update({
    where: { id: loanId },
    data: { status: 'approved', approvedByUserId: userId, approvedAt: new Date() },
  });

  return NextResponse.json(updated);
}
