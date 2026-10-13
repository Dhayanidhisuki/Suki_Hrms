import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkVisitorPermission } from '@/lib/rbac-visitor';
import { getCompanyId } from '@/lib/companyScope';
import { gateNameMap, gateWhere, getGateScope } from '@/lib/visitor-gate';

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

  // Gate logins see only their own gate's traffic.
  const gateScope = await getGateScope(request, scope.companyId);
  const base = { companyId: scope.companyId, deletedAt: null, ...gateWhere(gateScope) };
  const gateNames = await gateNameMap(scope.companyId);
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
        checkInTime: true, checkOutTime: true, checkInGate: true, photoUrl: true, gateId: true,
        isWalkIn: true, createdBy: true, qrToken: true,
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
    gate: gateScope.kind === 'gate' ? gateScope.gateName : null,
    unassigned: gateScope.kind === 'unassigned',
    recent: recent.map(({ createdBy, qrToken, ...r }) => ({
      ...r,
      // An approved walk-in has no QR in the visitor's hands, so the desk
      // gets its token to load the pass directly (never sent for other passes).
      loadToken: r.isWalkIn && r.status === 'APPROVED' ? qrToken : null,
      gateName: r.gateId ? gateNames.get(r.gateId) ?? null : null,
      // A walk-in not yet checked in can be taken back by the guard who entered
      // it (a gate login) or by the Security Lead.
      canCancel: r.isWalkIn && ['PENDING_APPROVAL', 'APPROVED'].includes(r.status)
        && (gateScope.kind === 'all' || createdBy === (Number(request.headers.get('x-user-id')) || null)),
    })),
    photos,
  });
}
