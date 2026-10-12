import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkVisitorPermission } from '@/lib/rbac-visitor';
import { getCompanyId } from '@/lib/companyScope';

/**
 * GET /api/visitor/desk/activity
 * Today's gate activity for the Security Desk dashboard: KPI counts and the
 * recent activity feed (passes touched today — verified, checked in/out).
 */
export async function GET(request: NextRequest) {
  const viewErr = await checkVisitorPermission(request, 'view');
  if (viewErr) return viewErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const end = new Date(start.getTime() + 86400000);

  const base = { companyId: scope.companyId, deletedAt: null };
  const [checkIns, checkOuts, inProgress, todaysPasses, recent, photos] = await Promise.all([
    prisma.visitorGatePass.count({ where: { ...base, checkInTime: { gte: start, lt: end } } }),
    prisma.visitorGatePass.count({ where: { ...base, checkOutTime: { gte: start, lt: end } } }),
    prisma.visitorGatePass.count({ where: { ...base, status: 'CHECKED_IN' } }),
    prisma.visitorGatePass.count({ where: { ...base, visitDate: { gte: start, lt: end }, status: { notIn: ['REJECTED', 'CANCELLED', 'DRAFT'] } } }),
    prisma.visitorGatePass.findMany({
      where: {
        ...base,
        OR: [
          { checkInTime: { gte: start, lt: end } },
          { checkOutTime: { gte: start, lt: end } },
          { updatedAt: { gte: start, lt: end }, status: { in: ['APPROVED', 'PENDING_APPROVAL', 'CHECKED_IN', 'CHECKED_OUT', 'COMPLETED'] } },
        ],
      },
      orderBy: { updatedAt: 'desc' },
      take: 10,
      select: {
        id: true, gatePassNo: true, visitorName: true, status: true,
        checkInTime: true, checkOutTime: true, checkInGate: true, photoUrl: true,
      },
    }),
    prisma.visitorGatePass.findMany({
      where: { ...base, photoUrl: { not: null }, checkInTime: { gte: start, lt: end } },
      orderBy: { checkInTime: 'desc' },
      take: 4,
      select: { id: true, visitorName: true, photoUrl: true, checkInTime: true },
    }),
  ]);

  return NextResponse.json({
    kpis: {
      recentCheckIns: checkIns,
      checkOuts,
      inProgress,
      todaysPasses,
    },
    recent,
    photos,
  });
}
