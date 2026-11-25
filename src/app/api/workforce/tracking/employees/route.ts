/**
 * GET /api/workforce/tracking/employees[?all=1&search=]
 *
 * Field Tracking list for managers (workforce.tracking.view): every tracked
 * employee of the company with live status — on duty or not, last position
 * and when it was received. `all=1` (needs workforce.tracking.manage) also
 * lists employees who are not tracked, to switch tracking on.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { isOnDuty, todayIst } from '@/lib/locationTracking';
import { empId } from '@/lib/employeeId';

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'workforce.tracking.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const all = request.nextUrl.searchParams.get('all') === '1';
  if (all) {
    const manageErr = await checkSpecificPermission(request, 'workforce.tracking.manage');
    if (manageErr) return manageErr;
  }
  const search = (request.nextUrl.searchParams.get('search') ?? '').trim();

  const employees = await prisma.employee.findMany({
    where: {
      companyId: scope.companyId,
      deletedAt: null,
      isActive: true,
      ...(all ? {} : { locationTrackingEnabled: true }),
      ...(search ? { OR: [{ firstName: { contains: search } }, { lastName: { contains: search } }, { employeeCode: { contains: search } }] } : {}),
    },
    orderBy: [{ firstName: 'asc' }],
    take: all ? 200 : 500,
    select: {
      id: true, employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true, locationTrackingEnabled: true, locationConsentAt: true,
      jobInfos: { where: { effectiveTo: null }, take: 1, select: { department: { select: { name: true } }, designation: { select: { name: true } } } },
    },
  });

  const tracked = employees.filter((e) => e.locationTrackingEnabled).map((e) => e.id);
  const today = todayIst();
  const since = new Date(Date.now() - 24 * 3600_000);
  const lastPings = tracked.length
    ? await prisma.locationPing.findMany({
        where: { companyId: scope.companyId, employeeId: { in: tracked }, recordedAt: { gte: since } },
        orderBy: { recordedAt: 'desc' },
        select: { employeeId: true, latitude: true, longitude: true, recordedAt: true },
      })
    : [];
  const lastByEmp = new Map<number, (typeof lastPings)[number]>();
  for (const p of lastPings) if (!lastByEmp.has(p.employeeId)) lastByEmp.set(p.employeeId, p);
  const onDuty = new Map<number, boolean>();
  await Promise.all(tracked.map(async (id) => onDuty.set(id, await isOnDuty(id, today))));

  return NextResponse.json({
    data: employees.map((e) => {
      const last = lastByEmp.get(e.id);
      return {
        id: e.id,
        code: empId(e),
        name: `${e.firstName} ${e.lastName ?? ''}`.trim(),
        department: e.jobInfos[0]?.department?.name ?? null,
        designation: e.jobInfos[0]?.designation?.name ?? null,
        trackingEnabled: e.locationTrackingEnabled,
        consented: !!e.locationConsentAt,
        onDuty: onDuty.get(e.id) ?? false,
        lastPosition: last ? { lat: last.latitude, lon: last.longitude, at: last.recordedAt.toISOString() } : null,
      };
    }),
  });
}
