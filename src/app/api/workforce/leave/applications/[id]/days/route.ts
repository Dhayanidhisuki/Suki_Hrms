/**
 * GET /api/workforce/leave/applications/[id]/days
 *
 * The individual attendance days an approved leave application actually
 * wrote (date + half/full + current status) — what the "Convert to LOP"
 * dialog lists as checkboxes. Not every date between fromDate and toDate is
 * one of these: weekly offs/holidays were skipped at approval.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkSpecificPermission(request, 'workforce.leave.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { id } = await params;
  const applicationId = parseInt(id);
  if (!Number.isInteger(applicationId)) return NextResponse.json({ error: 'Invalid id' }, { status: 400 });

  const app = await prisma.leaveApplication.findFirst({
    where: { id: applicationId, employee: { companyId: scope.companyId, deletedAt: null } },
    select: { id: true },
  });
  if (!app) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const rows = await prisma.dailyAttendance.findMany({
    where: { leaveApplicationId: applicationId },
    orderBy: { date: 'asc' },
    select: { date: true, status: true, leaveDayKind: true },
  });

  return NextResponse.json({
    data: rows.map((r) => ({
      date: r.date.toISOString().slice(0, 10),
      status: r.status,
      kind: r.leaveDayKind,
      days: r.status === 'HalfDay' ? 0.5 : 1,
    })),
  });
}
