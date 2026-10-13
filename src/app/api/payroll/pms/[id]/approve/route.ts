/** POST /api/payroll/pms/[id]/approve — final approval (payroll.pms.approve).
 *  Only a row that has been entered/submitted can be approved, and not by the
 *  person who entered it (a company-admin is exempt). Approvals are done from
 *  Approvals → Payroll → Performance Incentive Approval. */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId, findEmployeeInCompany } from '@/lib/companyScope';
import { logActivity } from '@/lib/activity-log';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkSpecificPermission(request, 'payroll.pms.approve');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { id } = await params;
  const record = await prisma.pmsIncentive.findUnique({ where: { id: Number(id) } });
  if (!record || !(await findEmployeeInCompany(record.employeeId, scope.companyId))) {
    return NextResponse.json({ error: 'PMS incentive submission not found' }, { status: 404 });
  }
  if (!['submitted', 'under_review', 'pending_hr'].includes(record.status)) {
    return NextResponse.json({
      error: record.status === 'draft' || record.status === 'returned'
        ? 'This row has no amount submitted yet — enter it first'
        : `Already ${record.status} — nothing to approve`,
    }, { status: 409 });
  }

  const userId = Number(request.headers.get('x-user-id')) || null;
  if (record.managerActionByUserId && record.managerActionByUserId === userId && request.headers.get('x-role-code') !== 'company-admin') {
    return NextResponse.json({ error: 'You entered this row, so someone else has to approve it' }, { status: 403 });
  }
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
