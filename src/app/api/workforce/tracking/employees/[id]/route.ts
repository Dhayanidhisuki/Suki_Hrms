/**
 * PUT /api/workforce/tracking/employees/[id]  { enabled: boolean }
 * Switch on-duty location tracking on or off for one employee of the
 * caller's company (workforce.tracking.manage). Logged to the audit trail.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { audit } from '@/lib/platform/audit/service';

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkSpecificPermission(request, 'workforce.tracking.manage');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const employeeId = Number((await params).id);
  const body = await request.json().catch(() => null);
  if (typeof body?.enabled !== 'boolean') return NextResponse.json({ error: 'enabled (true/false) is required' }, { status: 400 });

  const emp = await prisma.employee.findFirst({ where: { id: employeeId, companyId: scope.companyId, deletedAt: null }, select: { id: true, locationTrackingEnabled: true } });
  if (!emp) return NextResponse.json({ error: 'Employee not found' }, { status: 404 });

  await prisma.employee.update({ where: { id: employeeId }, data: { locationTrackingEnabled: body.enabled } });
  await audit({
    companyId: scope.companyId,
    entityType: 'FieldTracking',
    entityId: employeeId,
    action: body.enabled ? 'ENABLE' : 'DISABLE',
    actor: { userId: Number(request.headers.get('x-user-id')) || null, source: 'user' },
    before: { locationTrackingEnabled: emp.locationTrackingEnabled },
    after: { locationTrackingEnabled: body.enabled },
  });
  return NextResponse.json({ id: employeeId, trackingEnabled: body.enabled });
}
