/**
 * POST /api/payroll/pms/[id]/send-approval — HR sends an entered Performance
 * Incentive amount to the Admin for approval (status `pending_admin`).
 *
 * The amount has two halves, each worth up to 50%: the Company part is entered by
 * HR and the Individual part by the reporting manager. HR can send a row only
 * once BOTH halves have a value; nothing is payable until the Admin approves it
 * from Approvals → Payroll → Performance Incentive Approval.
 */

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
    return NextResponse.json({ error: 'PMS incentive record not found' }, { status: 404 });
  }
  if (record.status === 'pending_admin') {
    return NextResponse.json({ error: 'Already sent for approval' }, { status: 409 });
  }
  if (!['draft', 'submitted', 'under_review', 'returned', 'pending_hr'].includes(record.status)) {
    return NextResponse.json({ error: `Already ${record.status} — nothing to send` }, { status: 409 });
  }
  // Both contributions must be in before it goes to the Admin.
  const fixed = record.incentiveType === 'fixed';
  const hasCompany = fixed ? Number(record.companyValue ?? 0) > 0 : Number(record.companyPercent) > 0;
  const hasIndividual = fixed ? Number(record.individualValue ?? 0) > 0 : Number(record.managerPercent) > 0;
  if (!hasCompany || !hasIndividual) {
    const missing = [!hasCompany && 'the Company (HR) value', !hasIndividual && 'the Individual (reporting manager) value'].filter(Boolean).join(' and ');
    return NextResponse.json({ error: `Still waiting for ${missing} — both must be entered before sending for approval` }, { status: 409 });
  }

  const userId = Number(request.headers.get('x-user-id')) || null;
  const updated = await prisma.$transaction(async (tx) => {
    const saved = await tx.pmsIncentive.update({
      where: { id: record.id },
      // hrAction* records who sent it until the Admin decides.
      data: { status: 'pending_admin', rejectionReason: null, hrActionByUserId: userId, hrActionAt: new Date() },
    });
    await logActivity(tx, {
      employeeId: record.employeeId,
      activityType: 'pms_sent_for_approval',
      module: 'pms',
      performedByUserId: userId,
      oldValue: { status: record.status },
      newValue: { status: 'pending_admin' },
      relatedRecordId: record.id,
    });
    return saved;
  });
  return NextResponse.json(updated);
}
