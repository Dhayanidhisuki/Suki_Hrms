/**
 * GET /api/auth/me
 *
 * Reads the identity headers proxy.ts injects from the verified JWT and
 * returns a small client-safe summary — used by the Sidebar to decide
 * whether to show the Administration / Superadmin nav sections. This is a
 * coarse check, not full permission data: hasAdminAccess just means "holds
 * any admin.* permission", not which ones.
 *
 * `masters` is more precise — one edit boolean per masters group (org /
 * statutory / shift / dropdown / definition), for the read-only-vs-editable
 * UI on SimpleMasterPage/SlabPage. See src/hooks/useMastersPermissions.ts.
 */

import { NextRequest, NextResponse } from 'next/server';
import { empId } from '@/lib/employeeId';
import { isReportingManagerRole } from '@/lib/dashboardRole';
import { prisma } from '@/lib/prisma';
import { hasAnyPermission, hasAnyPermissionInModule, hasPermission, permissionModulesForRole } from '@/lib/rbac';
import { disabledModuleKeys } from '@/lib/moduleCatalog';
import { resolveOwnEmployeeId } from '@/lib/reportingManager';
import { MASTER_GROUPS, type MasterGroup } from '@/lib/rbac-masters';
import { isSelfEditEnabled } from '@/lib/essSelfEdit';
import { pageAccessForRole } from '@/lib/pageAccess/server';
import { isAssetDeskUser } from '@/lib/assetDesk.server';

export async function GET(request: NextRequest) {
  const userId = request.headers.get('x-user-id');
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const isSuperAdmin = request.headers.get('x-is-superadmin') === 'true';
  const roleId = request.headers.get('x-role-id');
  const roleCode = request.headers.get('x-role-code');
  const companyId = request.headers.get('x-company-id');

  const [hasAdminAccess, hasHrAccess, mastersEdit, user, employee] = await Promise.all([
    isSuperAdmin
      ? Promise.resolve(false) // superadmin doesn't use the company-scoped Administration section
      : roleId
        ? hasAnyPermissionInModule(Number(roleId), 'admin')
        : Promise.resolve(false),
    // Holds ANY permission — i.e. this is an HR-side role, not an ESS-only
    // login. hasAdminAccess is narrower (admin.* only) and cannot stand in for
    // this: an HR Admin has no admin.* grant but still works the HR modules.
    isSuperAdmin
      ? Promise.resolve(false)
      : roleId
        ? hasAnyPermission(Number(roleId))
        : Promise.resolve(false),
    // Per masters group: can this role create/edit/delete there, or only view?
    // Same short-circuit as the two booleans above — superadmin doesn't use
    // the company-scoped Masters pages either — and the same hasPermission
    // call the API routes themselves use (checkMasterPermission), so this
    // client-facing signal can't drift from the real server-side decision.
    isSuperAdmin || !roleId
      ? Promise.resolve(MASTER_GROUPS.map(() => false))
      : Promise.all(MASTER_GROUPS.map((g: MasterGroup) => hasPermission(Number(roleId), { module: 'masters', submodule: g, action: 'edit' }))),
    prisma.user.findUnique({
      where: { id: Number(userId) },
      select: { email: true, gateId: true, company: { select: { name: true, hrmsAttendancePunchEnabled: true } } },
    }),
    companyId
      ? prisma.employee.findFirst({
          where: { userId: Number(userId), companyId: Number(companyId), deletedAt: null },
          select: { id: true, employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true, profilePhotoPath: true },
        })
      : Promise.resolve(null),
  ]);
  const masters = Object.fromEntries(MASTER_GROUPS.map((g, i) => [g, mastersEdit[i]])) as Record<MasterGroup, boolean>;
  const employeeId = employee?.id ?? (await resolveOwnEmployeeId(Number(userId)));
  // Admin > Roles switch for the ESS Services menu (default ON; superadmin has no ESS).
  const essRole = isSuperAdmin || !roleId
    ? null
    : await prisma.role.findUnique({ where: { id: Number(roleId) }, select: { essServicesEnabled: true, essServicesHidden: true } });
  const essServicesEnabled = essRole?.essServicesEnabled ?? true;
  let essServicesHidden: string[] = [];
  try {
    const parsed = essRole?.essServicesHidden ? JSON.parse(essRole.essServicesHidden) : [];
    if (Array.isArray(parsed)) essServicesHidden = parsed.filter((h): h is string => typeof h === 'string');
  } catch { /* malformed value: hide nothing */ }

  // Whether this login manages anyone. The manager approval stage is gated
  // on the org chart rather than RBAC, so a plain employee with reports still
  // needs the Approval Center in their nav — without this the only route to
  // their queue is the dashboard's "My approvals" tab.
  const isManager = employeeId
    ? (await prisma.employee.count({
        where: { reportingManagerId: employeeId, deletedAt: null, isActive: true },
      })) > 0
    : false;

  // Whether this login has been assigned an interview — shows My Interviews in the menu.
  const isInterviewer = employeeId
    ? (await prisma.interviewSchedule.count({ where: { interviewerId: employeeId } })) > 0
    : false;

  // Company switch for ESS profile self-editing — its own guarded query so a
  // missing column (migration not applied yet) can't break this endpoint.
  const essSelfEditEnabled = companyId ? await isSelfEditEnabled(Number(companyId)) : false;
  // On Masters > Asset Masters → Asset managers: shows the ESS Asset Desk.
  const assetDesk = !isSuperAdmin && roleCode !== 'security' && roleCode !== 'security-lead' ? await isAssetDeskUser(userId) : false;

  return NextResponse.json({
    userId: Number(userId),
    email: user?.email ?? null,
    isSuperAdmin,
    roleId: roleId ? Number(roleId) : null,
    roleCode: roleCode ?? null,
    // Security gate login: the one gate this login works at (else null).
    gateId: user?.gateId ?? null,
    gateName: user?.gateId
      ? (await prisma.visitorGate.findUnique({ where: { id: user.gateId }, select: { name: true } }))?.name ?? null
      : null,
    companyId: companyId ? Number(companyId) : null,
    companyName: user?.company?.name ?? null,
    hasAdminAccess,
    hasHrAccess,
    permissionModules: !isSuperAdmin && roleId ? await permissionModulesForRole(Number(roleId)) : [],
    masters,
    hasEmployeeAccess: !!employeeId,
    essServicesEnabled,
    essServicesHidden,
    essSelfEditEnabled,
    isManager,
    /** Role is "Reporting Manager": dashboard is My Dashboard, not the HR overviews. */
    isReportingManagerRole: await isReportingManagerRole(roleId ? Number(roleId) : null),
    isInterviewer,
    employeeId,
    employeeCode: employee ? empId(employee) : null,
    employeeName: employee ? `${employee.firstName} ${employee.lastName}`.trim() : null,
    employeeFirstName: employee?.firstName ?? null,
    employeeLastName: employee?.lastName ?? null,
    employeePhotoPath: employee?.profilePhotoPath ?? null,
    // Modules the superadmin switched off for this company — the sidebar
    // hides them and proxy.ts hard-blocks their routes. [] for superadmin
    // and for companies with no saved restrictions (the common case).
    disabledModules:
      !isSuperAdmin && companyId
        ? Array.from(await disabledModuleKeys(Number(companyId)))
        : [],
    // Superadmin per-company opt-in for the in-app GPS + camera-liveness
    // punch in/out (a third attendance capture method, alongside app sync
    // and biometric). Default false.
    hrmsAttendancePunchEnabled: user?.company?.hrmsAttendancePunchEnabled ?? false,
    // Per-page View / Edit (Admin > Roles); null = follows module permissions.
    pageAccess: !isSuperAdmin && roleId && roleCode !== 'company-admin' ? await pageAccessForRole(Number(roleId)) : null,
    assetDesk,
  });
}
