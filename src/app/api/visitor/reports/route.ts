import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkVisitorPermission } from '@/lib/rbac-visitor';
import { getCompanyId } from '@/lib/companyScope';
import { logVisitorAudit } from '@/lib/visitor-audit';

/**
 * GET /api/visitor/reports?type=gate-register|duplicate-dc|user-activity|lifecycle
 *
 * Aggregated gate reports (BRD §7):
 *  - gate-register   — per-gate inward/outward counts over a date range
 *  - duplicate-dc    — DC numbers with more than one active GNR (data check)
 *  - user-activity   — security-user action counts from the audit trail
 *  - lifecycle       — request / approval / rejection / cancellation report
 */

export async function GET(request: NextRequest) {
  const permErr = await checkVisitorPermission(request, 'view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { companyId } = scope;

  const { searchParams } = new URL(request.url);
  const type = searchParams.get('type') ?? 'gate-register';
  const from = searchParams.get('from') ? new Date(searchParams.get('from')!) : new Date(Date.now() - 30 * 86400000);
  const to = searchParams.get('to') ? new Date(searchParams.get('to')!) : new Date();
  to.setHours(23, 59, 59, 999);
  const range = { gte: from, lte: to };

  const userId = Number(request.headers.get('x-user-id')) || null;
  logVisitorAudit(companyId, 'REPORT', 0, 'EXPORT_VIEWED', userId, `Report viewed: ${type}`);

  if (type === 'gate-register') {
    // Per-gate inward + outward movements over the range.
    const [inward, outward, gnrIn] = await Promise.all([
      prisma.visitorGatePass.groupBy({
        by: ['checkInGate'],
        where: { companyId, deletedAt: null, checkInTime: range },
        _count: { checkInGate: true },
      }),
      prisma.visitorGatePass.groupBy({
        by: ['checkOutGate'],
        where: { companyId, deletedAt: null, checkOutTime: range },
        _count: { checkOutGate: true },
      }),
      prisma.gateNumberRegister.groupBy({
        by: ['gateId'],
        where: { companyId, deletedAt: null, inwardTime: range },
        _count: { gateId: true },
      }),
    ]);
    const gates = new Map<string, { gate: string; visitorIn: number; visitorOut: number; gnrIn: number }>();
    const bump = (gate: string | null, key: 'visitorIn' | 'visitorOut' | 'gnrIn', n: number) => {
      const name = gate ?? 'Unspecified';
      if (!gates.has(name)) gates.set(name, { gate: name, visitorIn: 0, visitorOut: 0, gnrIn: 0 });
      gates.get(name)![key] += n;
    };
    for (const g of inward) bump(g.checkInGate, 'visitorIn', g._count.checkInGate);
    for (const g of outward) bump(g.checkOutGate, 'visitorOut', g._count.checkOutGate);
    for (const g of gnrIn) bump(g.gateId, 'gnrIn', g._count.gateId);
    return NextResponse.json({ data: [...gates.values()].sort((a, b) => b.visitorIn - a.visitorIn) });
  }

  if (type === 'duplicate-dc') {
    // Active GNRs sharing a DC number — should never happen (create blocks it);
    // the report proves it.
    const dup = await prisma.gateNumberRegister.groupBy({
      by: ['dcNo'],
      where: { companyId, deletedAt: null, status: { notIn: ['CANCELLED', 'REJECTED'] } },
      _count: { dcNo: true },
      having: { dcNo: { _count: { gt: 1 } } },
    });
    const dcNos = dup.map((d) => d.dcNo).filter((n): n is string => !!n);
    const rows = await prisma.gateNumberRegister.findMany({
      where: { companyId, deletedAt: null, dcNo: { in: dcNos } },
      select: { id: true, gnrNo: true, dcNo: true, movementType: true, status: true, counterpartyName: true, createdAt: true },
      orderBy: { dcNo: 'asc' },
    });
    return NextResponse.json({ data: rows });
  }

  if (type === 'user-activity') {
    const rows = await prisma.visitorAuditLog.groupBy({
      by: ['actorUserId'],
      // Opening a report logs EXPORT_VIEWED (above) — not gate work, and counting
      // it made every view of this report raise the viewer's own activity.
      where: { companyId, createdAt: range, actorUserId: { not: null }, action: { not: 'EXPORT_VIEWED' } },
      _count: { actorUserId: true },
    });
    const userIds = rows.map((r) => r.actorUserId!).filter(Boolean);
    const users = await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, email: true } });
    const email = new Map(users.map((u) => [u.id, u.email]));
    return NextResponse.json({
      data: rows
        .map((r) => ({ userId: r.actorUserId, actor: email.get(r.actorUserId!) ?? `#${r.actorUserId}`, actions: r._count.actorUserId }))
        .sort((a, b) => b.actions - a.actions),
    });
  }

  if (type === 'lifecycle') {
    // Request → outcome report: every pass in the range with its decision.
    const rows = await prisma.visitorGatePass.findMany({
      where: { companyId, deletedAt: null, createdAt: range },
      orderBy: { createdAt: 'desc' },
      take: 500,
      select: {
        id: true, gatePassNo: true, visitorName: true, status: true, isWalkIn: true,
        createdAt: true, approvedAt: true, rejectionReason: true,
        personToMeet: { select: { firstName: true, lastName: true } },
      },
    });
    return NextResponse.json({
      data: rows.map((r) => ({
        ...r,
        host: `${r.personToMeet.firstName} ${r.personToMeet.lastName}`,
      })),
    });
  }

  return NextResponse.json({ error: 'Unknown report type' }, { status: 400 });
}
