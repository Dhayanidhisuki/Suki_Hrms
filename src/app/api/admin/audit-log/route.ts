/**
 * GET /api/admin/audit-log — the company's whole audit trail, every module.
 *
 *   ?module=   recruitment | payroll | attendance | employees | … | auth (src/lib/audit/modules.ts)
 *   ?entityType=  one model, e.g. LeaveApplication      ?entityId=  one record
 *   ?action=   CREATE | UPDATE | DELETE | LOGIN | …      ?userId=    who did it
 *   ?from= / ?to=  YYYY-MM-DD (India time, inclusive)    ?q=  record ref, remark or field name
 *   ?page= / ?pageSize= (max 100)
 *
 * Needs platform.audit.view (a superadmin sees every company; others only
 * their own). Reading the trail is itself audited, once per search (page 1),
 * and those VIEW rows are left out of the list unless asked for.
 */

import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { audit } from '@/lib/platform/audit/service';
import { AUDIT_MODULES, HIDDEN_BY_DEFAULT, entityTypesFor, moduleOf, type AuditModuleKey } from '@/lib/audit/modules';
import { safeErrorMessage } from '@/lib/safeError';

const ALL_ENTITY_TYPES = [...Object.values(Prisma.ModelName), 'Auth'];

/** YYYY-MM-DD in India time → the UTC instant that day starts. */
function istDayStart(ymd: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return null;
  const d = new Date(`${ymd}T00:00:00+05:30`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export async function GET(request: NextRequest) {
  const isSuperAdmin = request.headers.get('x-is-superadmin') === 'true';
  let companyId: number | null = null;
  if (!isSuperAdmin) {
    const permErr = await checkSpecificPermission(request, 'platform.audit.view');
    if (permErr) return permErr;
    const scope = getCompanyId(request);
    if ('error' in scope) return scope.error;
    companyId = scope.companyId;
  }

  const sp = request.nextUrl.searchParams;
  const page = Math.max(1, Number(sp.get('page')) || 1);
  const pageSize = Math.min(100, Math.max(10, Number(sp.get('pageSize')) || 50));
  const moduleKey = sp.get('module') as AuditModuleKey | null;
  const entityType = sp.get('entityType')?.trim() || null;
  const entityId = Number(sp.get('entityId')) || null;
  const action = sp.get('action')?.trim().toUpperCase() || null;
  const userId = Number(sp.get('userId')) || null;
  const q = sp.get('q')?.trim().slice(0, 100) || null;
  const from = istDayStart(sp.get('from') ?? '');
  const toStart = istDayStart(sp.get('to') ?? '');
  const to = toStart ? new Date(toStart.getTime() + 24 * 60 * 60 * 1000) : null;

  const and: Prisma.AuditLogWhereInput[] = [];
  if (companyId != null) and.push({ companyId });
  else if (Number(sp.get('companyId'))) and.push({ companyId: Number(sp.get('companyId')) });
  if (entityType) and.push({ entityType });
  else if (moduleKey && AUDIT_MODULES.some((m) => m.key === moduleKey)) and.push({ entityType: { in: entityTypesFor(moduleKey, ALL_ENTITY_TYPES) } });
  else and.push({ entityType: { notIn: [...HIDDEN_BY_DEFAULT] } });
  if (entityId) and.push({ entityId });
  if (action) and.push({ action });
  else and.push({ NOT: { entityType: 'AuditLog', action: 'VIEW' } });
  if (userId) and.push({ actorUserId: userId });
  if (from) and.push({ createdAt: { gte: from } });
  if (to) and.push({ createdAt: { lt: to } });
  if (q) {
    and.push({
      OR: [
        { entityRef: { contains: q } },
        { remark: { contains: q } },
        { changedFields: { contains: q } },
        { entityType: { contains: q } },
        { ipAddress: { startsWith: q } },
      ],
    });
  }
  const where: Prisma.AuditLogWhereInput = { AND: and };

  try {
    const [rows, total] = await Promise.all([
      prisma.auditLog.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (page - 1) * pageSize, take: pageSize }),
      prisma.auditLog.count({ where }),
    ]);

    // Who did it: login e-mail + linked employee name.
    const ids = [...new Set(rows.map((r) => r.actorUserId).filter((v): v is number => v != null))];
    const users = ids.length
      ? await prisma.user.findMany({
          where: { id: { in: ids } },
          select: { id: true, email: true, employee: { select: { firstName: true, lastName: true, employeeCode: true, oldEmployeeCode: true } } },
        })
      : [];
    const byId = new Map(users.map((u) => [u.id, u]));

    const data = rows.map((r) => {
      const u = r.actorUserId != null ? byId.get(r.actorUserId) : undefined;
      return {
        ...r,
        module: moduleOf(r.entityType),
        actor: u
          ? {
              email: u.email,
              name: u.employee ? `${u.employee.firstName} ${u.employee.lastName}`.trim() : null,
              code: u.employee ? u.employee.oldEmployeeCode?.trim() || u.employee.employeeCode : null,
            }
          : null,
      };
    });

    if (page === 1) {
      await audit({
        companyId,
        entityType: 'AuditLog',
        action: 'VIEW',
        actor: { userId: Number(request.headers.get('x-user-id')) || null, source: 'user' },
        after: { filter: Object.fromEntries(sp.entries()), rowCount: total },
      });
    }

    return NextResponse.json({
      data,
      pagination: { page, limit: pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
      modules: AUDIT_MODULES.map((m) => ({ key: m.key, label: m.label })),
    });
  } catch (err) {
    return NextResponse.json({ error: safeErrorMessage(err, 'Could not load the audit log') }, { status: 500 });
  }
}
