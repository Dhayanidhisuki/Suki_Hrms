/**
 * POST /api/workforce/attendance/daily/verify
 *      — bulk-marks a set of DailyAttendance records as HR-reviewed.
 *        Body: { ids: number[] }. Sets verifiedAt/verifiedByUserId; never
 *        touches status, times, or any other attendance data — this is a
 *        review flag, not a correction, so it deliberately doesn't go
 *        through upsertDailyAttendanceWithHistory (no history snapshot, no
 *        OT/LOM auto-queue side effects — none of that applies to "HR looked
 *        at this"). No un-verify action exists yet; re-verifying an already-
 *        verified row just refreshes verifiedAt/verifiedByUserId.
 *        Gated on the same permission as editing attendance, and scoped to
 *        the caller's company so an id from another company can't be probed
 *        or flipped.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';

export async function POST(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'workforce.attendance.edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const userId = Number(request.headers.get('x-user-id')) || null;

  const body = await request.json().catch(() => null);
  const ids = Array.isArray(body?.ids) ? body.ids.filter((id: unknown): id is number => Number.isInteger(id)) : null;
  if (!ids || ids.length === 0) {
    return NextResponse.json({ error: 'ids must be a non-empty array of record ids' }, { status: 400 });
  }

  const result = await prisma.dailyAttendance.updateMany({
    where: { id: { in: ids }, employee: { companyId: scope.companyId } },
    data: { verifiedAt: new Date(), verifiedByUserId: userId },
  });

  return NextResponse.json({ count: result.count });
}
