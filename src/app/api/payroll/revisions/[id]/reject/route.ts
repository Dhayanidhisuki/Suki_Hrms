/**
 * POST /api/payroll/revisions/[id]/reject
 *
 * Two-stage rejection (Manager → HR):
 *   - PENDING_MANAGER: only the employee's own Reporting Manager may reject.
 *     Stores managerRejectReason.
 *   - PENDING_HR: requires payroll.revision.approve. Stores rejectReason.
 * A revision following Masters > Approval Chain may be rejected by its
 * current approver.
 * Employee Master/Payroll are untouched (BR-10).
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { rejectRevisionSchema } from '@/lib/validations/payroll';
import { resolveOwnEmployeeId, isManagerOfAnyLevel } from '@/lib/reportingManager';
import { isAdminRequest } from '@/lib/adminApproval';
import { decideChainReject } from '@/lib/approvalChainEngine';
import { REVISION_PENDING_STATUSES } from '@/lib/salaryRevisionChain';
import { refuseSelfApproval } from '@/lib/selfApproval';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { id } = await params;
  const userId = Number(request.headers.get('x-user-id')) || null;

  const parsed = rejectRevisionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  const record = await prisma.salaryRevisionRequest.findFirst({ where: { id: Number(id), companyId: scope.companyId } });
  if (!record) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (!REVISION_PENDING_STATUSES.includes(record.status)) {
    return NextResponse.json({ error: `Cannot reject a revision in ${record.status} status.` }, { status: 409 });
  }

  // Security audit 2026-11-07 (A4): no self-approval.
  const selfErr = await refuseSelfApproval(request, record.employeeId);
  if (selfErr) return selfErr;

  // ── Masters > Approval Chain ───────────────────────────────────────────
  const step = await decideChainReject(
    scope.companyId,
    'SALARY_REVISION',
    { currentStage: record.approvalStage, status: 'pending_hr' },
    { request, userId: userId ?? 0, subjectEmployeeId: record.employeeId, hrPermission: 'payroll.revision.approve', managerLevel: 'any' }
  );
  if (step.kind === 'forbidden') return NextResponse.json({ error: step.message }, { status: 403 });
  if (step.kind === 'allowed') {
    const updated = await prisma.salaryRevisionRequest.update({
      where: { id: record.id },
      data: step.managerStage
        ? { status: 'REJECTED', managerRejectReason: parsed.data.rejectReason }
        : { status: 'REJECTED', rejectReason: parsed.data.rejectReason },
    });
    return NextResponse.json(updated);
  }

  // ── Stage 1: Manager rejection ──────────────────────────────────────────
  if (record.status === 'PENDING_MANAGER') {
    const ownEmployeeId = await resolveOwnEmployeeId(userId ?? 0);
    if (!isAdminRequest(request) && (!ownEmployeeId || !(await isManagerOfAnyLevel(ownEmployeeId, record.employeeId)))) {
      return NextResponse.json(
        { error: "Forbidden — only the employee's Reporting Manager can reject this stage" },
        { status: 403 }
      );
    }
    const updated = await prisma.salaryRevisionRequest.update({
      where: { id: record.id },
      data: { status: 'REJECTED', managerRejectReason: parsed.data.rejectReason },
    });
    return NextResponse.json(updated);
  }

  // ── Stage 2: HR rejection ───────────────────────────────────────────────
  const permErr = await checkSpecificPermission(request, 'payroll.revision.approve');
  if (permErr) return permErr;

  const updated = await prisma.salaryRevisionRequest.update({
    where: { id: record.id },
    data: { status: 'REJECTED', rejectReason: parsed.data.rejectReason },
  });
  return NextResponse.json(updated);
}
