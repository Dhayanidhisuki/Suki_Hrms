/**
 * POST /api/payroll/revisions/[id]/submit — DRAFT → PENDING_MANAGER
 * (or the first approver set on Masters > Approval Chain).
 *
 * Two-stage approval: Manager → HR. Submitting sends the revision to the
 * employee's reporting manager for the first stage.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { revisionSubmitState } from '@/lib/salaryRevisionChain';
import { flowOnHoldResponse } from '@/lib/approvalFlowAccess';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkSpecificPermission(request, 'payroll.revision.edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { id } = await params;

  const record = await prisma.salaryRevisionRequest.findFirst({ where: { id: Number(id), companyId: scope.companyId } });
  if (!record) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (record.status !== 'DRAFT') {
    return NextResponse.json({ error: `Cannot submit a revision in ${record.status} status.` }, { status: 409 });
  }

  const blocked = await flowOnHoldResponse(scope.companyId, 'SALARY_REVISION');
  if (blocked) return blocked;

  const updated = await prisma.salaryRevisionRequest.update({
    where: { id: record.id },
    data: await revisionSubmitState(scope.companyId, record.employeeId),
  });

  return NextResponse.json(updated);
}
