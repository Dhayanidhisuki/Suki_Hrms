/** POST /api/payroll/pms/[id]/approve — final approval, Company Admin only.
 *  HR or the reporting manager enters the amount, HR sends it for approval
 *  (status pending_admin), and the Admin approves it from Approvals → Payroll →
 *  Performance Incentive Approval. Only an approved row is paid. */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId, findEmployeeInCompany } from '@/lib/companyScope';
import { logActivity } from '@/lib/activity-log';
import { refuseSelfApproval } from '@/lib/selfApproval';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkSpecificPermission(request, 'payroll.pms.approve');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  if (request.headers.get('x-role-code') !== 'company-admin') {
    return NextResponse.json({ error: 'Only the Company Admin can approve incentives' }, { status: 403 });
  }

  const { id } = await params;
  const record = await prisma.pmsIncentive.findUnique({ where: { id: Number(id) } });
  if (!record || !(await findEmployeeInCompany(record.employeeId, scope.companyId))) {
    return NextResponse.json({ error: 'PMS incentive submission not found' }, { status: 404 });
  }
  // pending_admin = waiting for the Admin; rejected = the Admin's "on hold", which they can release.
  if (!['pending_admin', 'rejected'].includes(record.status)) {
    return NextResponse.json({
      error: ['draft', 'submitted', 'under_review', 'returned', 'pending_hr'].includes(record.status)
        ? 'HR has not sent this row for approval yet'
        : `Already ${record.status} — nothing to approve`,
    }, { status: 409 });
  }
  // Security audit 2026-11-07 (A4): no self-approval.
  const selfErr = await refuseSelfApproval(request, record.employeeId);
  if (selfErr) return selfErr;

  const userId = Number(request.headers.get('x-user-id')) || null;
  const updated = await prisma.$transaction(async (tx) => {
    const saved = await tx.pmsIncentive.update({
      where: { id: record.id },
      data: { status: 'approved', hrActionByUserId: userId, hrActionAt: new Date() },
    });
    await logActivity(tx, {
      employeeId: record.employeeId,
      activityType: 'pms_approved',
      module: 'pms',
      performedByUserId: userId,
      oldValue: { status: record.status },
      newValue: { status: 'approved' },
      relatedRecordId: record.id,
    });
    return saved;
  });
  return NextResponse.json(updated);
}
