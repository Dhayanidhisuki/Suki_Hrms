import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { checkVisitorPermission } from '@/lib/rbac-visitor';

export async function GET(request: NextRequest) {
  const permErr = await checkVisitorPermission(request, 'view');
  if (permErr) return permErr;

  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { companyId } = scope;

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);

  const [
    expectedVisitors,
    visitorsInside,
    pendingApprovals,
    overdueVisitors,
    todaysCheckins,
    todaysCheckouts,
    visitorStatusCounts,
    gnrStatusCounts,
    todaysGnr,
    insideList,
    expiringPasses,
    gateWiseInside,
    todaysCompleted,
    deniedScansToday,
  ] = await Promise.all([
    prisma.visitorGatePass.count({
      where: { companyId, deletedAt: null, status: 'APPROVED', visitDate: { gte: today, lt: tomorrow } },
    }),
    prisma.visitorGatePass.count({
      where: { companyId, deletedAt: null, status: 'CHECKED_IN' },
    }),
    prisma.visitorGatePass.count({
      where: { companyId, deletedAt: null, status: 'PENDING_APPROVAL' },
    }),
    prisma.visitorGatePass.count({
      // BRD: overdue = still inside (CHECKED_IN) past the approved window,
      // not approved-but-never-arrived no-shows.
      where: { companyId, deletedAt: null, status: 'CHECKED_IN', validTo: { lt: new Date() } },
    }),
    prisma.visitorGatePass.count({
      where: { companyId, deletedAt: null, status: 'CHECKED_IN', checkInTime: { gte: today, lt: tomorrow } },
    }),
    prisma.visitorGatePass.count({
      where: { companyId, deletedAt: null, status: 'CHECKED_OUT', checkOutTime: { gte: today, lt: tomorrow } },
    }),
    prisma.visitorGatePass.groupBy({
      by: ['status'],
      where: { companyId, deletedAt: null },
      _count: { status: true },
    }),
    prisma.gateNumberRegister.groupBy({
      by: ['status'],
      where: { companyId, deletedAt: null },
      _count: { status: true },
    }),
    prisma.gateNumberRegister.count({
      where: { companyId, deletedAt: null, createdAt: { gte: today, lt: tomorrow } },
    }),
    // BRD §7 live lists — visitors inside (visitor/host/in-time/overdue),
    // passes expiring soon, per-gate counts, average stay, denied scans.
    prisma.visitorGatePass.findMany({
      where: { companyId, deletedAt: null, status: 'CHECKED_IN' },
      orderBy: { checkInTime: 'asc' },
      take: 50,
      select: {
        id: true, gatePassNo: true, visitorName: true, visitorTypeValue: true,
        checkInTime: true, checkInGate: true, validTo: true, isWalkIn: true,
        personToMeet: { select: { firstName: true, lastName: true } },
      },
    }),
    prisma.visitorGatePass.findMany({
      where: {
        companyId, deletedAt: null, status: 'APPROVED',
        validTo: { gte: new Date(), lte: new Date(Date.now() + 4 * 60 * 60 * 1000) },
      },
      orderBy: { validTo: 'asc' },
      take: 20,
      select: {
        id: true, gatePassNo: true, visitorName: true, validTo: true,
        personToMeet: { select: { firstName: true, lastName: true } },
      },
    }),
    prisma.visitorGatePass.groupBy({
      by: ['checkInGate'],
      where: { companyId, deletedAt: null, status: 'CHECKED_IN' },
      _count: { checkInGate: true },
    }),
    prisma.visitorGatePass.findMany({
      where: { companyId, deletedAt: null, status: { in: ['CHECKED_OUT', 'COMPLETED'] }, checkOutTime: { gte: today, lt: tomorrow } },
      select: { checkInTime: true, checkOutTime: true },
    }),
    prisma.visitorScanLog.count({
      where: { companyId, result: 'DENIED', createdAt: { gte: today, lt: tomorrow } },
    }),
  ]);

  const durations = todaysCompleted
    .filter((p) => p.checkInTime && p.checkOutTime)
    .map((p) => (p.checkOutTime!.getTime() - p.checkInTime!.getTime()) / 60000);
  const avgStayMinutes = durations.length ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length) : null;

  return NextResponse.json({
    visitor: {
      expectedToday: expectedVisitors,
      inside: visitorsInside,
      pendingApprovals,
      overdue: overdueVisitors,
      todaysCheckins,
      todaysCheckouts,
      deniedScansToday,
      avgStayMinutes,
      insideList: insideList.map((p) => ({
        id: p.id,
        gatePassNo: p.gatePassNo,
        visitorName: p.visitorName,
        visitorType: p.visitorTypeValue,
        host: `${p.personToMeet.firstName} ${p.personToMeet.lastName}`,
        checkInTime: p.checkInTime,
        checkInGate: p.checkInGate,
        isWalkIn: p.isWalkIn,
        overdue: p.validTo < new Date(),
      })),
      expiringPasses: expiringPasses.map((p) => ({
        id: p.id,
        gatePassNo: p.gatePassNo,
        visitorName: p.visitorName,
        validTo: p.validTo,
        host: `${p.personToMeet.firstName} ${p.personToMeet.lastName}`,
      })),
      gateWise: gateWiseInside.map((g) => ({ gate: g.checkInGate ?? 'Unspecified', count: g._count.checkInGate })),
      statusBreakdown: visitorStatusCounts.reduce((acc, cur) => {
        acc[cur.status] = cur._count.status;
        return acc;
      }, {} as Record<string, number>),
    },
    material: {
      todaysGnr,
      statusBreakdown: gnrStatusCounts.reduce((acc, cur) => {
        acc[cur.status] = cur._count.status;
        return acc;
      }, {} as Record<string, number>),
    },
  });
}
