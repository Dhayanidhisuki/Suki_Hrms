/**
 * Who may act on Benefit Requests (flow BENEFIT_REQUEST, defaults HR then
 * Company Admin). Shared by the HR queue route and the decision route so the
 * two can never disagree on who gets in.
 *
 * Admin (company-admin role code, or superadmin) always passes. Everyone
 * else needs the flow's HR permission — `hrPermissionFor('BENEFIT_REQUEST')`,
 * the same code the Approvals nav uses to decide whether to show the page.
 */

import { NextRequest, NextResponse } from 'next/server';
import { checkSpecificPermission } from './rbac-employee';
import { callerFromHeaders, isAdminCaller } from './approvalFlowAccess';
import { hrPermissionFor } from './approvalFlows';
import { hasAnyPermissionInModule } from './rbac';

export const BENEFIT_REQUEST_HR_PERMISSION = hrPermissionFor('BENEFIT_REQUEST') ?? 'workforce.leave.approve';

export async function checkBenefitRequestApprover(request: NextRequest): Promise<NextResponse | null> {
  const caller = callerFromHeaders(request.headers);
  if (!caller.userId) {
    return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
  }
  if (isAdminCaller(caller)) return null;
  return checkSpecificPermission(request, BENEFIT_REQUEST_HR_PERMISSION);
}

/**
 * Workforce › Benefits (petrol allowance and the benefits overview) — security
 * audit 2026-11-07, H2. These routes used checkEmployeePermission, which
 * allowed every signed-in login on non-/api/employees paths, so an employee
 * could approve their own petrol claim. Now:
 *   - 'view'    → the role holds any `workforce` permission (the same rule the
 *                 proxy uses for the /workforce pages);
 *   - 'approve' → the Benefit Request approver rule above.
 */
export async function checkBenefitsAccess(request: NextRequest, need: 'view' | 'approve'): Promise<NextResponse | null> {
  if (need === 'approve') return checkBenefitRequestApprover(request);
  const caller = callerFromHeaders(request.headers);
  if (!caller.userId) {
    return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
  }
  if (isAdminCaller(caller)) return null;
  const roleId = Number(request.headers.get('x-role-id'));
  if (roleId && (await hasAnyPermissionInModule(roleId, 'workforce'))) return null;
  return NextResponse.json({ error: 'Forbidden — insufficient permissions' }, { status: 403 });
}
