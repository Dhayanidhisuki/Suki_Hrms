/**
 * POST /api/workforce/attendance/monthly/verify
 * Body: { year, month, employeeId? }
 *
 * Marks a whole employee/month as HR-reviewed — the monthly replacement for
 * the old per-day DailyAttendance.verifiedAt flag. Independent of `status`
 * (OPEN/FINALIZED/FROZEN): HR can verify at any point, same as the old daily
 * flag was independent of a day's own status. Bulk (whole company) if
 * employeeId is omitted, single-employee otherwise — same shape as
 * finalize/freeze/reopen.
 *
 * This flag is a hard precondition for payroll eligibility — see the
 * `!summary.verifiedAt` check in calculatePayrollRun.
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

  const userId = Number(request.headers.get('x-user-id'));

  const result = await prisma.monthlyAttendanceSummary.updateMany({
    where: {
      year,
      month,
      employee: { companyId: scope.companyId, deletedAt: null },
      ...(employeeIdFilter ? { employeeId: employeeIdFilter } : {}),
    },
    data: { verifiedAt: new Date(), verifiedByUserId: userId },
  });

  return NextResponse.json({ message: `Verified ${result.count} record(s)`, count: result.count });
}
