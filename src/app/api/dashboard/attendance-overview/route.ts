/**
 * GET /api/dashboard/attendance-overview?groupBy=employee
 *
 * The attendance cross-tab on its own, for the grouping the main dashboard
 * payload does not carry. Department and unit ship with
 * /api/dashboard/overview because they cost almost nothing; employee
 * multiplies the row count by headcount, so the chart asks for it here only
 * when that view is selected.
 */

import { NextRequest, NextResponse } from 'next/server';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { attendanceOverview, type AttendanceGroupBy } from '@/lib/attendanceOverview';
import { parseOrgFilter } from '@/lib/dashboardOrgFilter';

function startOfDay(d: Date) {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'employee.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const requested = request.nextUrl.searchParams.get('groupBy');
  const groupBy: AttendanceGroupBy =
    requested === 'unit' || requested === 'employee' ? requested : 'department';

  // Optional dashboard filter (?unitId=&departmentId=&shiftId=&employeeId=).
  const org = parseOrgFilter(request.nextUrl.searchParams);
  // Optional ?from=&to= (the dashboard's range): end the scan at `to` and, for
  // ranges of ≤35 days, add per-day buckets — the same rule as /api/dashboard/overview.
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  const from = request.nextUrl.searchParams.get('from');
  const to = request.nextUrl.searchParams.get('to');
  let end = startOfDay(new Date());
  let dayFrom: Date | undefined;
  if (from && to && iso.test(from) && iso.test(to)) {
    const s = new Date(`${from}T00:00:00Z`);
    const e = new Date(`${to}T00:00:00Z`);
    if (!Number.isNaN(s.getTime()) && !Number.isNaN(e.getTime()) && s <= e) {
      if (e < end) end = e;
      if (Math.round((e.getTime() - s.getTime()) / 86_400_000) + 1 <= 35) dayFrom = s;
    }
  }
  const data = await attendanceOverview(scope.companyId, end, groupBy, org, dayFrom);
  return NextResponse.json(data);
}
