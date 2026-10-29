import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkVisitorPermission } from '@/lib/rbac-visitor';
import { getCompanyId } from '@/lib/companyScope';

/**
 * GET /api/visitor/audit — combined audit + denied-scan view for the
 * gate audit report (BRD §7). ?entity=VISITOR|GNR, ?scans=1 for scan log.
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

  if (scans) {
    const where = {
      companyId: scope.companyId,
      ...(result ? { result } : {}),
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
