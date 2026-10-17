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

export const BENEFIT_REQUEST_HR_PERMISSION = hrPermissionFor('BENEFIT_REQUEST') ?? 'workforce.leave.approve';

export async function checkBenefitRequestApprover(request: NextRequest): Promise<NextResponse | null> {
  const caller = callerFromHeaders(request.headers);
  if (!caller.userId) {
    return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
  }
  if (isAdminCaller(caller)) return null;
  return checkSpecificPermission(request, BENEFIT_REQUEST_HR_PERMISSION);
}
