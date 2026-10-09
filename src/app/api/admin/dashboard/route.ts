/**
 * GET /api/admin/dashboard — aggregated counts for the Administration
 * landing page (KPI cards + recent logins list).
 *
 * Guard: any permission inside the "admin" module is enough to see the
 * numbers — hasAnyPermissionInModule is the same helper the stats route
 * uses, so a role with only admin.roles.view still gets its dashboard.
 * Everything counts only rows of the caller's own company; Permission is
 * the global catalog and stays unscoped (there is no companyId on it).
 *
 * Read-only aggregation — it writes nothing and touches no other route.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { hasAnyPermissionInModule } from '@/lib/rbac';
import { getCompanyId } from '@/lib/companyScope';

export async function GET(request: NextRequest) {
  try {
    const roleId = request.headers.get('x-role-id');
    if (!roleId) {
      return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
    }

    const allowed = await hasAnyPermissionInModule(Number(roleId), 'admin');
    if (!allowed) {
      return NextResponse.json(
        { error: 'Forbidden — insufficient permissions', required: 'admin.*' },
        { status: 403 }
      );
    }

    const scope = getCompanyId(request);
    if ('error' in scope) return scope.error;
    const { companyId } = scope;
    const now = new Date();

    const [
      usersTotal,
      usersActive,
      linkedEmployees,
      rolesTotal,
      rolesActive,
      permissionCatalog,
      permissionGrants,
      scopeRows,
      announcementsTotal,
      announcementsPublished,
      announcementsDraft,
      recentUsers,
    ] = await Promise.all([
      prisma.user.count({ where: { companyId, deletedAt: null } }),
      prisma.user.count({ where: { companyId, deletedAt: null, isActive: true } }),
      // Logins linked to an employee record (Add User's Employee ID picker).
      prisma.employee.count({ where: { companyId, deletedAt: null, userId: { not: null } } }),
      prisma.role.count({ where: { companyId, deletedAt: null } }),
      prisma.role.count({ where: { companyId, deletedAt: null, isActive: true } }),
      // The catalog is platform-wide — the number a company-admin grants FROM.
      prisma.permission.count({ where: { isActive: true, deletedAt: null } }),
      // Only live grants: role active and not deleted, permission active and
      // not deleted.
      prisma.rolePermission.count({
        where: {
          role: { companyId, deletedAt: null, isActive: true },
          permission: { isActive: true, deletedAt: null },
        },
      }),
      // UserScope has no relation to User, so the rows are read here and
      // filtered to non-deleted users below.
      prisma.userScope.findMany({ where: { companyId }, select: { userId: true, isActive: true } }),
      prisma.announcement.count({ where: { companyId, deletedAt: null } }),
      // Published and still live — an expired announcement is no longer shown.
      prisma.announcement.count({
        where: {
          companyId,
          deletedAt: null,
          status: 'PUBLISHED',
          OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
        },
      }),
      prisma.announcement.count({ where: { companyId, deletedAt: null, status: 'DRAFT' } }),
      prisma.user.findMany({
        where: { companyId, deletedAt: null },
        orderBy: { createdAt: 'desc' },
        take: 5,
        select: {
          id: true,
          email: true,
          isActive: true,
          createdAt: true,
          role: { select: { name: true } },
        },
      }),
    ]);

    const scopeUserIds = [...new Set(scopeRows.map((r) => r.userId))];
    const liveScopeUsers = scopeUserIds.length
      ? await prisma.user.findMany({
          where: { id: { in: scopeUserIds }, deletedAt: null },
          select: { id: true },
        })
      : [];
    const liveUserIds = new Set(liveScopeUsers.map((u) => u.id));
    const liveScopes = scopeRows.filter((r) => liveUserIds.has(r.userId));
    const scopesTotal = liveScopes.length;
    const scopesActive = liveScopes.filter((r) => r.isActive).length;

    return NextResponse.json({
      users: { total: usersTotal, active: usersActive, inactive: usersTotal - usersActive, linkedEmployees },
      roles: { total: rolesTotal, active: rolesActive },
      permissions: { catalog: permissionCatalog, granted: permissionGrants },
      scopes: { total: scopesTotal, active: scopesActive },
      announcements: {
        total: announcementsTotal,
        published: announcementsPublished,
        draft: announcementsDraft,
      },
      recentUsers: recentUsers.map((u) => ({
        id: u.id,
        email: u.email,
        isActive: u.isActive,
        createdAt: u.createdAt,
        roleName: u.role?.name ?? null,
      })),
    });
  } catch (error) {
    console.error('Error fetching admin dashboard:', error);
    return NextResponse.json({ error: 'Failed to load dashboard' }, { status: 500 });
  }
}
