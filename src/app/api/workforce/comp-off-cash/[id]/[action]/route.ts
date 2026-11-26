/**
 * POST /api/workforce/comp-off-cash/[id]/approve | reject | cancel
 *
 *  approve — reporting manager: pending_manager → pending_hr. HR
 *            (workforce.leave.approve, may also act at the manager stage):
 *            pending_hr → approved, and the day comes off the balance; the
 *            next payroll pays it.
 *  reject  — either stage, { reason }. The day stays until its use-by date.
 *  cancel  — the employee withdraws a request still waiting.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { resolveOwnEmployeeId } from '@/lib/reportingManager';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { refuseSelfApproval } from '@/lib/selfApproval';
import { debitForCashRequest, PENDING_CASH } from '@/lib/compOffCredits';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string; action: string }> }) {
  const { id, action } = await params;
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const row = await prisma.compOffEncashRequest.findFirst({ where: { id: Number(id) || 0, companyId: scope.companyId } });
  if (!row) return NextResponse.json({ error: 'Request not found' }, { status: 404 });
  const own = await resolveOwnEmployeeId(userId);

  if (action === 'cancel') {
    if (own !== row.employeeId) return NextResponse.json({ error: 'Only the employee can withdraw this request.' }, { status: 403 });
    if (!PENDING_CASH.includes(row.status)) return NextResponse.json({ error: `Request is ${row.status} — it can no longer be withdrawn.` }, { status: 409 });
    const updated = await prisma.compOffEncashRequest.update({ where: { id: row.id }, data: { status: 'cancelled' } });
    return NextResponse.json(updated);
  }

  if (action !== 'approve' && action !== 'reject') return NextResponse.json({ error: 'Unknown action' }, { status: 404 });
  const selfErr = await refuseSelfApproval(request, row.employeeId);
  if (selfErr) return selfErr;
  if (!PENDING_CASH.includes(row.status)) return NextResponse.json({ error: `Request is ${row.status} — already decided.` }, { status: 409 });

  const isHr = (await checkSpecificPermission(request, 'workforce.leave.approve')) === null;
  const employee = await prisma.employee.findUnique({ where: { id: row.employeeId }, select: { reportingManagerId: true } });
  const isManager = !!own && employee?.reportingManagerId === own;
  if (row.status === 'pending_manager' ? !(isManager || isHr) : !isHr) {
    return NextResponse.json({ error: 'You are not an approver for this request.' }, { status: 403 });
  }
  const now = new Date();

  if (action === 'reject') {
    const body = await request.json().catch(() => ({}));
    const reason = typeof body?.reason === 'string' ? body.reason.trim() : '';
    if (!reason) return NextResponse.json({ error: 'Give a reason for rejecting.' }, { status: 400 });
    const updated = await prisma.compOffEncashRequest.update({
      where: { id: row.id },
      data: {
        status: 'rejected',
        rejectionReason: reason.slice(0, 500),
        ...(row.status === 'pending_manager' ? { managerActionByUserId: userId, managerActionAt: now } : { hrActionByUserId: userId, hrActionAt: now }),
      },
    });
    return NextResponse.json(updated);
  }

  if (row.status === 'pending_manager') {
    const updated = await prisma.compOffEncashRequest.update({
      where: { id: row.id },
      data: { status: 'pending_hr', managerActionByUserId: userId, managerActionAt: now },
    });
    return NextResponse.json(updated);
  }

  const balance = await prisma.compOffBalance.findUnique({ where: { employeeId: row.employeeId } });
  if (Number(balance?.balance ?? 0) < Number(row.days)) {
    return NextResponse.json({ error: 'The employee no longer has this comp-off day left.' }, { status: 409 });
  }
  await debitForCashRequest(row.id);
  const updated = await prisma.compOffEncashRequest.update({
    where: { id: row.id },
    data: { status: 'approved', hrActionByUserId: userId, hrActionAt: now },
  });
  return NextResponse.json(updated);
}
