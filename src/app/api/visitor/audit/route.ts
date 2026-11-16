import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkVisitorPermission } from '@/lib/rbac-visitor';
import { getCompanyId } from '@/lib/companyScope';
import { isPeriodError, parseReportPeriod } from '@/lib/reportPeriod';

/**
 * GET /api/visitor/audit — combined audit + denied-scan view for the
 * gate audit report (BRD §7). ?entity=VISITOR|GNR, ?scans=1 for scan log.
 * Optional period: ?year=&month= or ?period=week|day&from=&to= (local
 * calendar days, since these are event timestamps). Without one, all rows.
 */
export async function GET(request: NextRequest) {
  const permErr = await checkVisitorPermission(request, 'view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { searchParams } = new URL(request.url);
  const entity = searchParams.get('entity');
  const action = searchParams.get('action');
  const scans = searchParams.get('scans') === '1';
  const result = searchParams.get('result'); // SUCCESS | DENIED (scan log filter)
  const page = parseInt(searchParams.get('page') ?? '1');
  const limit = Math.min(parseInt(searchParams.get('limit') ?? '50'), 200);
  const per = parseReportPeriod(searchParams);
  if (isPeriodError(per)) return NextResponse.json({ error: per.error }, { status: 400 });
  // createdAt is a timestamp: bound it by the server's local calendar days.
  const createdAt = per
    ? { gte: new Date(`${per.from}T00:00:00`), lt: new Date(new Date(`${per.to}T00:00:00`).getTime() + 86_400_000) }
    : undefined;

  if (scans) {
    const where = {
      companyId: scope.companyId,
      ...(result ? { result } : {}),
      ...(createdAt ? { createdAt } : {}),
    };
    const [data, total] = await Promise.all([
      prisma.visitorScanLog.findMany({ where, skip: (page - 1) * limit, take: limit, orderBy: { createdAt: 'desc' } }),
      prisma.visitorScanLog.count({ where }),
    ]);
    return NextResponse.json({ data, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
  }

  const where = {
    companyId: scope.companyId,
    ...(entity ? { entity } : {}),
    ...(action ? { action } : {}),
    ...(createdAt ? { createdAt } : {}),
  };
  const [data, total, actions] = await Promise.all([
    prisma.visitorAuditLog.findMany({ where, skip: (page - 1) * limit, take: limit, orderBy: { createdAt: 'desc' } }),
    prisma.visitorAuditLog.count({ where }),
    // Distinct action values across the whole log (not just this page), for the Action filter dropdown.
    prisma.visitorAuditLog.findMany({ where: { companyId: scope.companyId }, distinct: ['action'], select: { action: true }, orderBy: { action: 'asc' } }),
  ]);
  return NextResponse.json({
    data,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    filterOptions: { actions: actions.map((a) => a.action) },
  });
}
