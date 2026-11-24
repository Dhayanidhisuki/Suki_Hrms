/**
 * POST /api/workforce/attendance/monthly/unverify
 * Body: { year, month, employeeId? }
 *
 * Clears the monthly HR-review flag set by .../monthly/verify. A plain
 * one-click toggle — no reason required, unlike Reopen. Bulk (whole company)
 * if employeeId is omitted, single-employee otherwise.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { checkDesk } from '@/lib/monthClose/server';

export async function POST(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'workforce.attendance.edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const deskErr = await checkDesk(request, scope.companyId, 'verify');
  if (deskErr) return deskErr;

  const body = await request.json().catch(() => null);
  const year = Number(body?.year);
  const month = Number(body?.month);
  const employeeIdFilter = body?.employeeId ? Number(body.employeeId) : undefined;

  if (!year || !month) {
    return NextResponse.json({ error: 'year and month are required' }, { status: 400 });
  }

  const result = await prisma.monthlyAttendanceSummary.updateMany({
    where: {
      year,
      month,
      employee: { companyId: scope.companyId, deletedAt: null },
      ...(employeeIdFilter ? { employeeId: employeeIdFilter } : {}),
      // Already pushed to Salary Processing: verification is part of that hand-off.
      status: { not: 'READY_FOR_PAYROLL' },
    },
    data: { verifiedAt: null, verifiedByUserId: null },
  });

  return NextResponse.json({ message: `Unverified ${result.count} record(s)`, count: result.count });
}
