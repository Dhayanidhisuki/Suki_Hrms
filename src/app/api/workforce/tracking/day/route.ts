/**
 * GET /api/workforce/tracking/day?employeeId=&date=YYYY-MM-DD
 *
 * Day 360 for one employee of the caller's company (workforce.tracking.view):
 * route, km travelled, stops, gaps, punch-in/out (with the photo check),
 * site visits, and the petrol km claimed for that day. Every view is
 * written to the audit trail — location history is personal data.
 */

import { NextRequest, NextResponse } from 'next/server';
import { getCompanyId } from '@/lib/companyScope';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { dayRoute, todayIst } from '@/lib/locationTracking';
import { audit } from '@/lib/platform/audit/service';

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'workforce.tracking.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const employeeId = Number(request.nextUrl.searchParams.get('employeeId'));
  if (!employeeId) return NextResponse.json({ error: 'employeeId is required' }, { status: 400 });
  const dateParam = request.nextUrl.searchParams.get('date');
  const date = dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam) ? new Date(`${dateParam}T00:00:00.000Z`) : todayIst();

  const data = await dayRoute(scope.companyId, employeeId, date);
  if (!data) return NextResponse.json({ error: 'Employee not found' }, { status: 404 });

  await audit({
    companyId: scope.companyId,
    entityType: 'FieldTracking',
    entityId: employeeId,
    action: 'VIEW_DAY',
    actor: { userId: Number(request.headers.get('x-user-id')) || null, source: 'user' },
    remark: `Day 360 for ${data.date}`,
  });
  return NextResponse.json(data);
}
