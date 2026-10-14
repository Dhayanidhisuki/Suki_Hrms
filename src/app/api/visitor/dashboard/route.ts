import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { checkVisitorPermission } from '@/lib/rbac-visitor';
import { gateNameMap, gateWhere, getGateScope } from '@/lib/visitor-gate';

export async function GET(request: NextRequest) {
  const permErr = await checkVisitorPermission(request, 'view');
  if (permErr) return permErr;

  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { companyId } = scope;

  // Gate login → its own gate only. Security Lead / admin / HR → every gate,
  // optionally narrowed with ?gateId=.
  const gateScope = await getGateScope(request, companyId);
  const gateParam = parseInt(request.nextUrl.searchParams.get('gateId') ?? '') || null;
  const gw = gateWhere(gateScope, gateParam);
  const gateNames = await gateNameMap(companyId);

  // "Today" = server-local midnight → next midnight. No shared day-boundary
  // helper exists in src/lib yet; the server runs in the plant's timezone
  // (IST), so local midnight is the business day. Every "today" count below
  // uses this same [today, tomorrow) window.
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
    yetToArriveToday,
  ] = await Promise.all([
    // Expected today = every pass due today that was approved, whether the
    // visitor has not arrived yet (APPROVED), is inside (CHECKED_IN) or has
    // already left (CHECKED_OUT / COMPLETED) — so the number doesn't shrink
    // as visitors arrive. "Yet to arrive" (APPROVED only) is returned below.
    prisma.visitorGatePass.count({
      where: {
        companyId, deletedAt: null, ...gw,
        status: { in: ['APPROVED', 'CHECKED_IN', 'CHECKED_OUT', 'COMPLETED'] },
        visitDate: { gte: today, lt: tomorrow },
      },
    }),
    prisma.visitorGatePass.count({
      where: { companyId, deletedAt: null, ...gw, status: 'CHECKED_IN' },
    }),
    prisma.visitorGatePass.count({
      where: { companyId, deletedAt: null, ...gw, status: 'PENDING_APPROVAL' },
    }),
    prisma.visitorGatePass.count({
      // BRD: overdue = still inside (CHECKED_IN) past the approved window,
      // not approved-but-never-arrived no-shows.
      where: { companyId, deletedAt: null, ...gw, status: 'CHECKED_IN', validTo: { lt: new Date() } },
    }),
    // Every pass that checked in today, regardless of whether it has since
    // checked out.
    prisma.visitorGatePass.count({
      where: { companyId, deletedAt: null, ...gw, checkInTime: { gte: today, lt: tomorrow } },
    }),
    prisma.visitorGatePass.count({
      where: { companyId, deletedAt: null, ...gw, status: { in: ['CHECKED_OUT', 'COMPLETED'] }, checkOutTime: { gte: today, lt: tomorrow } },
    }),
    prisma.visitorGatePass.groupBy({
      by: ['status'],
      where: { companyId, deletedAt: null, ...gw },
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
      where: { companyId, deletedAt: null, ...gw, status: 'CHECKED_IN' },
      orderBy: { checkInTime: 'asc' },
      take: 50,
      select: {
        id: true, gatePassNo: true, visitorName: true, visitorTypeValue: true,
        checkInTime: true, checkInGate: true, gateId: true, validTo: true, isWalkIn: true,
        personToMeet: { select: { firstName: true, lastName: true } },
      },
    }),
    prisma.visitorGatePass.findMany({
      where: {
        companyId, deletedAt: null, ...gw, status: 'APPROVED',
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
      where: { companyId, deletedAt: null, ...gw, status: 'CHECKED_IN' },
      // _all, not the column — counting checkInGate skips nulls, so the
      // "Unspecified" bucket always showed 0.
      _count: { _all: true },
    }),
    prisma.visitorGatePass.findMany({
      where: { companyId, deletedAt: null, ...gw, status: { in: ['CHECKED_OUT', 'COMPLETED'] }, checkOutTime: { gte: today, lt: tomorrow } },
      select: { checkInTime: true, checkOutTime: true },
    }),
    prisma.visitorScanLog.count({
      where: {
        companyId, result: 'DENIED', createdAt: { gte: today, lt: tomorrow },
        // Scan logs carry the gate NAME, so pin them to the gate being viewed.
        ...(gw.gateId ? { gateLocation: gw.gateId === -1 ? '__no-gate__' : gateNames.get(gw.gateId) ?? '__no-gate__' } : {}),
      },
    }),
    // Approved but not yet arrived — subtitle under "Expected today".
    prisma.visitorGatePass.count({
      where: { companyId, deletedAt: null, ...gw, status: 'APPROVED', visitDate: { gte: today, lt: tomorrow } },
    }),
  ]);

  // Per-gate split for the all-gates view (Security Lead / admin / HR).
  let gateSummary: { id: number; name: string; inside: number; checkinsToday: number; expectedToday: number; overdue: number }[] = [];
  if (gateScope.kind === 'all' && !gateParam) {
    const [insideBy, inToday, expectedBy, overdueBy] = await Promise.all([
      prisma.visitorGatePass.groupBy({ by: ['gateId'], where: { companyId, deletedAt: null, status: 'CHECKED_IN' }, _count: { _all: true } }),
      prisma.visitorGatePass.groupBy({ by: ['gateId'], where: { companyId, deletedAt: null, checkInTime: { gte: today, lt: tomorrow } }, _count: { _all: true } }),
      prisma.visitorGatePass.groupBy({ by: ['gateId'], where: { companyId, deletedAt: null, status: { in: ['APPROVED', 'CHECKED_IN', 'CHECKED_OUT', 'COMPLETED'] }, visitDate: { gte: today, lt: tomorrow } }, _count: { _all: true } }),
      prisma.visitorGatePass.groupBy({ by: ['gateId'], where: { companyId, deletedAt: null, status: 'CHECKED_IN', validTo: { lt: new Date() } }, _count: { _all: true } }),
    ]);
    const n = (rows: { gateId: number | null; _count: { _all: number } }[], id: number) => rows.find((r) => r.gateId === id)?._count._all ?? 0;
    gateSummary = [...gateNames.entries()].map(([id, name]) => ({
      id, name, inside: n(insideBy, id), checkinsToday: n(inToday, id), expectedToday: n(expectedBy, id), overdue: n(overdueBy, id),
    }));
  }

  const durations = todaysCompleted
    .filter((p) => p.checkInTime && p.checkOutTime)
    .map((p) => (p.checkOutTime!.getTime() - p.checkInTime!.getTime()) / 60000);
  const avgStayMinutes = durations.length ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length) : null;

  return NextResponse.json({
    scope: {
      mode: gateScope.kind,
      gateId: gateScope.kind === 'gate' ? gateScope.gateId : gateParam,
      gateName: gateScope.kind === 'gate' ? gateScope.gateName : gateParam ? gateNames.get(gateParam) ?? null : null,
    },
    gates: gateSummary,
    visitor: {
      expectedToday: expectedVisitors,
      yetToArriveToday,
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
        gateName: p.gateId ? gateNames.get(p.gateId) ?? null : null,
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
      gateWise: gateWiseInside.map((g) => ({ gate: g.checkInGate ?? 'Unspecified', count: g._count._all })),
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
