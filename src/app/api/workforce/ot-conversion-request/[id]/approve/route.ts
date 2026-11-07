/**
 * POST /api/workforce/ot-conversion-request/[id]/approve
 *   — HR only (workforce.ot.approve). Flips the day's settlement between OT and
 *     comp-off and moves the comp-off balance. Refused once payroll for that
 *     month is approved. See src/lib/otConversion.ts.
 */

import { NextRequest, NextResponse } from 'next/server';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { prisma } from '@/lib/prisma';
import { decideChainApproval } from '@/lib/approvalChainEngine';
import { approveConversion } from '@/lib/otConversion';
import { getCompanyId } from '@/lib/companyScope';
import { refuseSelfApproval } from '@/lib/selfApproval';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
  const permErr = await checkSpecificPermission(request, 'workforce.ot.approve');

  // Masters > Approval Chain: a request started under configured approvers follows them;
  // otherwise the built-in single HR step (workforce.ot.approve) applies.
  const { id } = await params;
  // Security audit 2026-11-07 (A3): company-scoped lookup.
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const conv = await prisma.otConversionRequest.findFirst({
    where: { id: Number(id), employee: { companyId: scope.companyId } },
    select: { status: true, approvalStage: true, employeeId: true, employee: { select: { companyId: true } } },
  });
  if (!conv) return NextResponse.json({ error: 'Request not found' }, { status: 404 });
  // Security audit 2026-11-07 (A4): no self-approval.
  const selfErr = await refuseSelfApproval(request, conv.employeeId);
  if (selfErr) return selfErr;
  const ctx = { request, userId, subjectEmployeeId: conv.employeeId, hrPermission: 'workforce.ot.approve', managerLevel: 'any' as const };
  const chainRecord = { currentStage: conv.approvalStage, status: conv.status === 'pending' ? 'pending_hr' : conv.status };
  const step = await decideChainApproval(conv.employee.companyId, 'OT_CONVERSION', chainRecord, ctx);
  if (step.kind === 'forbidden') return NextResponse.json({ error: step.message }, { status: 403 });
  if (step.kind === 'legacy' && permErr) return permErr;
  if (step.kind === 'advance') {
    await prisma.otConversionRequest.update({ where: { id: Number(id) }, data: { approvalStage: step.stage } });
    return NextResponse.json({ ok: true, message: `Approved, forwarded to ${step.label}` });
  }
  const result = await approveConversion(Number(id), userId);
  if ('error' in result) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ ok: true });
}
