/**
 * GET /api/platform/announcement-acknowledgements?employeeId=N — one employee's
 * acknowledgements, newest first, for the employee profile (Documents tab).
 * HR only (platform.announcement.view).
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'platform.announcement.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const employeeId = Number(request.nextUrl.searchParams.get('employeeId'));
  if (!Number.isInteger(employeeId) || employeeId <= 0) return NextResponse.json({ error: 'employeeId is required' }, { status: 400 });

  const rows = await prisma.announcementAcknowledgement.findMany({
    where: { companyId: scope.companyId, employeeId },
    orderBy: { acknowledgedAt: 'desc' },
    select: {
      id: true, acknowledgedAt: true, language: true, listenedInFull: true, listenSource: true, channel: true, secondsSpent: true,
      assistedByName: true, witnessName: true,
      announcement: { select: { id: true, title: true, category: true, ackMode: true, publishedAt: true } },
    },
  });
  return NextResponse.json({ data: rows });
}
