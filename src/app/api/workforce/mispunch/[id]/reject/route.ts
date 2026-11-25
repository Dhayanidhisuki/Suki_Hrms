/**
 * POST /api/workforce/mispunch/[id]/reject  { rejectionReason }
 *
 * Same two-stage dispatch as approve/route.ts: which authorization check
 * applies depends on the record's current status. Rejecting at either stage
 * ends the request (status=rejected) — no DailyAttendance write ever
 * happens on a rejected request.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { resolveOwnEmployeeId, isReportingManagerOf } from '@/lib/reportingManager';
import { isAdminRequest } from '@/lib/adminApproval';
import { decideChainReject } from '@/lib/approvalChainEngine';
import { mispunchRejectSchema } from '@/lib/validations/workforce';
import { notifyEssRequest, formatPeriod } from '@/lib/ess/notifyRequest';
import { getCompanyId } from '@/lib/companyScope';
import { refuseSelfApproval } from '@/lib/selfApproval';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
  }

  const parsed = mispunchRejectSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  const { id } = await params;
  const mispunchId = Number(id);
  // Security audit 2026-11-07 (A3): company-scoped lookup.
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const record = await prisma.mispunchCorrection.findFirst({ where: { id: mispunchId, employee: { companyId: scope.companyId } } });
  if (!record) {
    return NextResponse.json({ error: 'Mispunch correction request not found' }, { status: 404 });
  }

  // Security audit 2026-11-07 (A4): no self-approval.
  const selfErr = await refuseSelfApproval(request, record.employeeId);
  if (selfErr) return selfErr;

  // Masters > Approval Chain: whoever holds the current stage may reject.
  const chainReject = await decideChainReject((await prisma.employee.findUnique({ where: { id: record.employeeId }, select: { companyId: true } }))?.companyId ?? 0, 'MISPUNCH', { currentStage: record.approvalStage, status: record.status }, { request, userId, subjectEmployeeId: record.employeeId, hrPermission: 'workforce.mispunch.approve', managerLevel: 'l1' as const });
  if (chainReject.kind === 'forbidden') return NextResponse.json({ error: chainReject.message }, { status: 403 });
  const byChain = chainReject.kind === 'allowed';
  const chainManagerStage = chainReject.kind === 'allowed' && chainReject.managerStage;

  if (byChain ? chainManagerStage : record.status === 'pending_manager') {
    const ownEmployeeId = await resolveOwnEmployeeId(userId);
    if (!byChain && !isAdminRequest(request) && (!ownEmployeeId || !(await isReportingManagerOf(ownEmployeeId, record.employeeId)))) {
      return NextResponse.json({ error: 'Forbidden — only this employee\'s Reporting Manager can reject this stage' }, { status: 403 });
    }
    const updated = await prisma.mispunchCorrection.update({
      where: { id: mispunchId },
      data: {
        status: 'rejected',
        managerActionByUserId: userId,
        managerActionAt: new Date(),
        managerRejectionReason: parsed.data.rejectionReason,
      },
    });

    await notifyEssRequest({
      kind: 'MISPUNCH',
      action: 'REJECTED',
      employeeId: record.employeeId,
      requestId: mispunchId,
      period: formatPeriod(record.date),
      reason: parsed.data.rejectionReason,
      linkPath: `/ess/mis-punch?open=${mispunchId}`,
    });

    return NextResponse.json(updated);
  }

  if (byChain ? !chainManagerStage : record.status === 'pending_hr') {
    if (!byChain) {
      const permErr = await checkSpecificPermission(request, 'workforce.mispunch.approve');
      if (permErr) return permErr;
    }
    const updated = await prisma.mispunchCorrection.update({
      where: { id: mispunchId },
      data: {
        status: 'rejected',
        hrActionByUserId: userId,
        hrActionAt: new Date(),
        hrRejectionReason: parsed.data.rejectionReason,
      },
    });

    await notifyEssRequest({
      kind: 'MISPUNCH',
      action: 'REJECTED',
      employeeId: record.employeeId,
      requestId: mispunchId,
      period: formatPeriod(record.date),
      reason: parsed.data.rejectionReason,
      linkPath: `/ess/mis-punch?open=${mispunchId}`,
    });

    return NextResponse.json(updated);
  }

  return NextResponse.json({ error: `Request is already ${record.status} — nothing to reject` }, { status: 409 });
}
