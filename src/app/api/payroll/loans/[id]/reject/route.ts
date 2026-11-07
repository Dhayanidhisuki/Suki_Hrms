/**
 * POST /api/payroll/loans/[id]/reject
 *   Reject a pending loan with reason.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { decideChainReject } from '@/lib/approvalChainEngine';
import { getCompanyId } from '@/lib/companyScope';
import { refuseSelfApproval } from '@/lib/selfApproval';

const bodySchema = z.object({
  rejectionReason: z.string().min(1).max(500),
});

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

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'rejectionReason is required' }, { status: 400 });
  }

  const loan = await prisma.loan.findFirst({ where: { id: loanId, companyId: scope.companyId } });
  if (!loan) return NextResponse.json({ error: 'Loan not found' }, { status: 404 });
  if (loan.status !== 'pending') {
    return NextResponse.json({ error: `Loan is already ${loan.status}` }, { status: 409 });
  }

  // Security audit 2026-11-07 (A4): no self-approval.
  const selfErr = await refuseSelfApproval(request, loan.employeeId);
  if (selfErr) return selfErr;

  // Masters > Approval Chain: whoever holds the current stage may reject.
  const rej = await decideChainReject(scope.companyId, 'LOAN', { currentStage: loan.approvalStage, status: 'pending_hr' }, { request, userId: Number(request.headers.get('x-user-id')), subjectEmployeeId: loan.employeeId, hrPermission: 'payroll.processing.manage', managerLevel: 'any' as const });
  if (rej.kind === 'forbidden') return NextResponse.json({ error: rej.message }, { status: 403 });
  if (rej.kind === 'legacy' && permErr) return permErr;

  const updated = await prisma.loan.update({
    where: { id: loanId },
    data: { status: 'rejected', rejectionReason: parsed.data.rejectionReason },
  });

  return NextResponse.json(updated);
}
