/**
 * POST /api/employees/[id]/reactivate — reverse a Deactivate. Gated by the
 * same employee.deactivate permission (reactivating is the same administrative
 * action in reverse, not a lesser one).
 */

import { NextRequest, NextResponse } from 'next/server';
import { onEmployeeReturned } from '@/lib/recruitment/auto-openings';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { logActivity } from '@/lib/activity-log';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const permErr = await checkSpecificPermission(request, 'employee.deactivate');
  if (permErr) return permErr;

  const { id } = await params;
  const employeeId = parseInt(id);
  const performedByUserId = Number(request.headers.get('x-user-id')) || null;

  const employee = await prisma.employee.findFirst({ where: { id: employeeId, deletedAt: null }, select: { isActive: true, status: true } });
  if (!employee) return NextResponse.json({ error: 'Employee not found' }, { status: 404 });
  if (employee.isActive) return NextResponse.json({ error: 'Employee is already active' }, { status: 409 });

  // The Exit Form sets status to resigned / terminated along with isActive = false; coming
  // back undoes both, otherwise the employee is active but still listed as resigned.
  const wasSeparated = employee.status === 'resigned' || employee.status === 'terminated';
  await prisma.$transaction(async (tx) => {
    await tx.employee.update({ where: { id: employeeId }, data: { isActive: true, ...(wasSeparated ? { status: 'active' } : {}) } });
    await logActivity(tx, {
      employeeId,
      activityType: 'reactivated',
      module: 'basic',
      performedByUserId,
      remarks: wasSeparated ? `Employee reactivated (status ${employee.status} → active)` : 'Employee reactivated',
    });
  });

  // Recruitment: the replacement opening for this person is cancelled, lowered or put on hold (Chart 5).
  const replacementOpenings = await onEmployeeReturned(employeeId, performedByUserId).catch((err) => {
    console.error('[auto-openings] reactivate', err);
    return [];
  });

  return NextResponse.json({ message: 'Employee reactivated', replacementOpenings }, { status: 200 });
}
