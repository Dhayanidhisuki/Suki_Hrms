/**
 * RBAC permission helper for Master Setup routes.
 *
 * Maps master API routes to permission groups (org, statutory, shift,
 * dropdown, definition) and provides a single check function that
 * route handlers call at the top.
 */

import { NextRequest, NextResponse } from 'next/server';
import { hasPermission } from './rbac';

export type MasterGroup = 'org' | 'statutory' | 'shift' | 'dropdown' | 'definition';

/** All master groups — for anything (e.g. the client-permission map on /api/auth/me) that needs to enumerate every group rather than resolve one from a path. */
export const MASTER_GROUPS: MasterGroup[] = ['org', 'statutory', 'shift', 'dropdown', 'definition'];

/**
 * Map API path prefix → master group.
 */
const PATH_TO_GROUP: Record<string, MasterGroup> = {
  '/api/masters/companies': 'org', // read-only list here (dropdown source) — write ops moved to /api/superadmin/companies
  '/api/masters/departments': 'org',
  '/api/masters/sub-departments': 'org',
  '/api/masters/designations': 'org',
  '/api/masters/employee-types': 'org',
  '/api/masters/categories': 'org',
  '/api/masters/sub-categories': 'org',
  '/api/masters/units': 'org',
  '/api/masters/sites': 'org',
  '/api/masters/cost-centres': 'org',
  '/api/masters/projects': 'org',
  '/api/masters/grades': 'org',
  '/api/masters/levels': 'org',
  '/api/masters/reporting-structure': 'org', // includes /reassign
  '/api/masters/tds-slabs': 'statutory',
  '/api/masters/income-tax-slabs': 'statutory',
  '/api/masters/professional-tax-slabs': 'statutory',
  '/api/masters/esi-rates': 'statutory',
  '/api/masters/pf-rates': 'statutory',
  '/api/masters/salary-components': 'statutory',
  '/api/masters/payable-gls': 'statutory',
  '/api/masters/department-budgets': 'statutory',
  '/api/masters/benefit-rates': 'statutory',
  '/api/masters/bonus-rates': 'statutory',
  '/api/masters/gratuity-policies': 'statutory',
  '/api/masters/gross-split-rules': 'statutory',
  '/api/masters/deduction-rates': 'statutory',
  '/api/masters/lom-config': 'statutory',
  '/api/masters/rounding-config': 'statutory',
  '/api/masters/permission-policy': 'statutory',
  '/api/masters/payroll-validation-config': 'statutory',
  '/api/masters/payroll-workflow-config': 'statutory',
  '/api/masters/payroll-display-config': 'statutory',
  '/api/masters/comp-off-policy': 'definition',
  '/api/masters/attendance-policy': 'definition',
  '/api/masters/mispunch-policy': 'definition',
  '/api/masters/ot-incentive-slabs': 'definition',
  '/api/masters/attendance-bonus-config': 'definition',
  '/api/masters/lwf-rates': 'statutory',
  '/api/masters/state-pt-configs': 'statutory',
  '/api/masters/tds-regime-config': 'statutory',
  '/api/masters/leave-encashment-config': 'statutory',
  '/api/masters/full-and-final-config': 'statutory',
  '/api/masters/bank-file-templates': 'statutory',
  '/api/masters/shift-masters': 'shift',
  '/api/masters/shift-rotation-plans': 'shift',
  '/api/masters/ot-plans': 'shift',
  '/api/masters/gate-locations': 'org',
  '/api/masters/dropdown-master': 'dropdown',
  '/api/masters/leave-masters': 'definition',
  '/api/masters/holidays': 'definition',
  '/api/masters/loan-types': 'definition',
  '/api/masters/asset-masters': 'definition',
  '/api/jd-master': 'org',
  '/api/masters/jd-master': 'org',
  '/api/recruitment/job-postings': 'org',
  '/api/recruitment/applicants': 'org',
  // KPI/KRA performance masters — BRD §7-§9.
  '/api/masters/performance-cycles': 'definition',
  '/api/masters/kra': 'definition',
  '/api/masters/kpi': 'definition',
  '/api/masters/goal-templates': 'definition',
  '/api/masters/incentive-policies': 'definition',
  '/api/masters/allowance-configs': 'definition',
  // attendance-color-config removed (2026-09-21) — master + route deleted, unused elsewhere.
  // Recruitment masters (BRD v6.4) — grouped under 'definition' for RBAC.
  '/api/masters/recruitment-status': 'definition',
  '/api/masters/sourcing-channels': 'definition',
  '/api/masters/bgv-steps': 'definition',
  '/api/masters/sla-configs': 'definition',
  '/api/masters/checklist-master': 'definition',
  '/api/masters/designation-levels': 'definition',
  '/api/masters/interview-types': 'definition',
  '/api/masters/interview-levels': 'definition',
  '/api/masters/interview-criteria': 'definition',
  '/api/masters/interview-score-configs': 'definition',
  '/api/masters/interview-panels': 'definition',
  '/api/masters/interview-processes': 'definition',
  '/api/masters/document-types': 'definition',
  '/api/masters/email-templates': 'definition',
  '/api/masters/offer-templates': 'definition',
  '/api/masters/appointment-templates': 'definition',
  '/api/masters/other-joining-doc-types': 'definition',
  '/api/masters/recruitment-approval-matrix': 'definition',
  '/api/masters/joining-approval-matrix': 'definition',
  '/api/masters/employee-id-config': 'definition',
  '/api/masters/internship-policies': 'definition',
};

/**
 * Resolve which master group a request path belongs to.
 * Returns null if the path is not a master route.
 */
function resolveGroup(pathname: string): MasterGroup | null {
  // Strip trailing [id] segment — match by prefix
  for (const prefix of Object.keys(PATH_TO_GROUP)) {
    if (pathname === prefix || pathname.startsWith(prefix + '/')) {
      return PATH_TO_GROUP[prefix];
    }
  }
  return null;
}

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

  const group = resolveGroup(request.nextUrl.pathname);
  if (!group) {
    // Not a master route — allow (shouldn't happen if wired correctly)
    return null;
  }

  const method = request.method.toUpperCase();
  const action = method === 'GET' ? 'view' : 'edit';

  const allowed = await hasPermission(Number(roleId), {
    module: 'masters',
    submodule: group,
    action,
  });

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
