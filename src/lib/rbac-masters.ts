/**
 * RBAC permission helper for Master Setup routes.
 *
 * Maps master API routes to permission groups (org, statutory, shift,
 * dropdown, definition) and provides a single check function that
 * route handlers call at the top.
 */

import { NextRequest, NextResponse } from 'next/server';
import { hasPermission } from './rbac';
import { assetDeskMayCall } from './assetDesk.server';
import { resolveMasterGroup } from './masterGroups';

export { MASTER_GROUPS, type MasterGroup } from './masterGroups';

/**
 * Check master permission on an API request.
 * Call this at the top of each route handler.
 *
 * - GET → action "view"
 * - POST/PUT/DELETE → action "edit"
 *
 * Returns null if allowed (proceed with handler).
 * Returns a 403 NextResponse if forbidden.
 * Returns a 401 NextResponse if no role context (not authenticated).
 */
export async function checkMasterPermission(
  request: NextRequest
): Promise<NextResponse | null> {
  const roleId = request.headers.get('x-role-id');
  if (!roleId) {
    return NextResponse.json(
      { error: 'Unauthorized — authentication required' },
      { status: 401 }
    );
  }

  const group = resolveMasterGroup(request.nextUrl.pathname);
  if (!group) {
    // Fail CLOSED (security audit 2026-11-07, H3): a master route missing from
    // MASTER_PATH_TO_GROUP used to be open to every signed-in login. Add the
    // route to src/lib/masterGroups.ts instead.
    console.error(`[rbac] checkMasterPermission: ${request.nextUrl.pathname} is not in MASTER_PATH_TO_GROUP — refusing`);
    return NextResponse.json({ error: 'Forbidden — no permission rule for this route' }, { status: 403 });
  }

  const method = request.method.toUpperCase();
  const action = method === 'GET' ? 'view' : 'edit';

  const allowed = await hasPermission(Number(roleId), {
    module: 'masters',
    submodule: group,
    action,
  });

  // ESS Asset Desk (Asset managers list): asset types only — see src/lib/assetDesk.ts.
  if (!allowed && (await assetDeskMayCall(request))) {
    return null;
  }

  if (!allowed) {
    return NextResponse.json(
      {
        error: 'Forbidden — insufficient permissions',
        required: `masters.${group}.${action}`,
        roleId: Number(roleId),
      },
      { status: 403 }
    );
  }

  return null;
}
