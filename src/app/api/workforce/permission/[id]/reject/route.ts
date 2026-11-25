/**
 * POST /api/workforce/permission/[id]/reject  { rejectionReason }
 *
 * Two-stage rejection (Manager → HR):
 *   - pending_manager: only the employee's own Reporting Manager may reject.
 *   - pending_hr: requires workforce.permission.approve.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId, findEmployeeInCompany } from '@/lib/companyScope';
import { permissionRejectSchema } from '@/lib/validations/workforce';
import { resolveOwnEmployeeId, isManagerOfAnyLevel } from '@/lib/reportingManager';
import { isAdminRequest } from '@/lib/adminApproval';
import { decideChainReject } from '@/lib/approvalChainEngine';
import { notifyEssRequest, formatPeriod } from '@/lib/ess/notifyRequest';
import { refuseSelfApproval } from '@/lib/selfApproval';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const parsed = permissionRejectSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  const { id } = await params;
  const requestId = Number(id);
  const userId = Number(request.headers.get('x-user-id'));
  const record = await prisma.permissionRequest.findUnique({ where: { id: requestId } });
  if (!record || !(await findEmployeeInCompany(record.employeeId, scope.companyId))) {
    return NextResponse.json({ error: 'Permission request not found' }, { status: 404 });
  }

  // Security audit 2026-11-07 (A4): no self-approval.
  const selfErr = await refuseSelfApproval(request, record.employeeId);
  if (selfErr) return selfErr;

  // ── Stage 1: Manager rejection ──────────────────────────────────────────
  // Masters > Approval Chain: whoever holds the current stage may reject.
  const chainReject = await decideChainReject((await prisma.employee.findUnique({ where: { id: record.employeeId }, select: { companyId: true } }))?.companyId ?? 0, 'PERMISSION', { currentStage: record.approvalStage, status: record.status }, { request, userId, subjectEmployeeId: record.employeeId, hrPermission: 'workforce.permission.approve', managerLevel: 'any' as const });
  if (chainReject.kind === 'forbidden') return NextResponse.json({ error: chainReject.message }, { status: 403 });
  const byChain = chainReject.kind === 'allowed';
  const chainManagerStage = chainReject.kind === 'allowed' && chainReject.managerStage;

  if (byChain ? chainManagerStage : record.status === 'pending_manager') {
    const ownEmployeeId = await resolveOwnEmployeeId(userId);
    if (!byChain && !isAdminRequest(request) && (!ownEmployeeId || !(await isManagerOfAnyLevel(ownEmployeeId, record.employeeId)))) {
      return NextResponse.json(
        { error: "Forbidden — only the employee's Reporting Manager can reject this stage" },
        { status: 403 }
      );
    }
    const updated = await prisma.permissionRequest.update({
      where: { id: requestId },
      data: { status: 'rejected', managerRejectionReason: parsed.data.rejectionReason },
    });

    await notifyEssRequest({
      companyId: scope.companyId,
      kind: 'PERMISSION',
      action: 'REJECTED',
      employeeId: record.employeeId,
      requestId: requestId,
      period: formatPeriod(record.date),
      reason: parsed.data.rejectionReason,
      linkPath: `/ess/permission?open=${requestId}`,
    });

    return NextResponse.json(updated);
  }

  // ── Stage 2: HR rejection ───────────────────────────────────────────────
  if (byChain ? !chainManagerStage : record.status === 'pending_hr') {
    if (!byChain) {
      const permErr = await checkSpecificPermission(request, 'workforce.permission.approve');
      if (permErr) return permErr;
    }

    const updated = await prisma.permissionRequest.update({
      where: { id: requestId },
      data: { status: 'rejected', rejectionReason: parsed.data.rejectionReason },
    });

    await notifyEssRequest({
      companyId: scope.companyId,
      kind: 'PERMISSION',
      action: 'REJECTED',
      employeeId: record.employeeId,
      requestId: requestId,
      period: formatPeriod(record.date),
      reason: parsed.data.rejectionReason,
      linkPath: `/ess/permission?open=${requestId}`,
    });

    return NextResponse.json(updated);
  }

  return NextResponse.json(
    { error: `Request is already ${record.status} — nothing to reject` },
    { status: 409 }
  );
}
