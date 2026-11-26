/**
 * Which permission area (module + submodule of the permission catalog) each
 * sidebar page belongs to, matched from the page's path. Masters pages use
 * the same group table the Masters API check uses (lib/masterGroups.ts).
 *
 * A page with no area here is not gated by any permission code today — only
 * the sidebar rule decides whether a role sees it. Role Permissions shows
 * that as "Menu only" rather than guessing.
 */

import { MASTER_PATH_TO_GROUP, resolveMasterGroup } from '@/lib/masterGroups';

export interface PermissionArea {
  module: string;
  /** null = the module's general codes (e.g. employee.view). */
  submodule: string | null;
}

/** Masters pages whose API path doesn't share the page's name. */
const MASTER_API_ALIASES: Record<string, string> = {
  '/masters/common-logic': '/api/masters/gross-split-rules',
  '/masters/interview-scores': '/api/masters/interview-score-configs',
};

/** First match wins — list the more specific prefix first. A null module = no permission code. */
const AREA_RULES: Array<[string, string | null, string | null]> = [
  // OT 360: open to every login; the report itself scopes rows to the viewer.
  ['/reports/attendance/overtime', null, null],

  ['/employees/activity', 'employee', 'activity'],
  ['/employees/separation', 'employee', 'separation'],
  ['/employees', 'employee', null],

  ['/workforce/attendance/biometric', 'workforce', 'biometric'],
  ['/workforce/attendance', 'workforce', 'attendance'],
  ['/workforce/shift-plan', 'workforce', 'attendance'],
  ['/workforce/shift-change-request', 'workforce', 'attendance'],
  ['/workforce/shift-notifications', 'workforce', 'attendance'],
  ['/workforce/bulk-shift-upload', 'workforce', 'attendance'],
  ['/workforce/comp-off-request', 'workforce', 'attendance'],
  ['/workforce/comp-off-approval', 'workforce', 'leave'],
  ['/workforce/leave', 'workforce', 'leave'],
  ['/workforce/permission', 'workforce', 'permission'],
  ['/workforce/benefits/performance-incentive', 'payroll', 'pms'],
  ['/workforce/benefits/other-incentives', 'payroll', 'dm'],
  ['/approvals/workforce/leave', 'workforce', 'leave'],
  ['/approvals/workforce/mispunch', 'workforce', 'mispunch'],
  ['/approvals/workforce/overtime', 'workforce', 'ot'],
  ['/approvals/workforce/lom', 'workforce', 'ot'],
  ['/approvals/workforce/permission', 'workforce', 'permission'],
  ['/approvals/workforce/comp-off-cash', 'workforce', 'leave'],

  ['/payroll/processing/revision', 'payroll', 'revision'],
  ['/payroll/processing/arrears', 'payroll', 'revision'],
  ['/payroll/processing/bonus', 'payroll', 'bonus'],
  ['/payroll/processing/gratuity', 'payroll', 'gratuity'],
  ['/payroll', 'payroll', 'processing'],
  ['/approvals/payroll/salary-revision', 'payroll', 'revision'],
  ['/approvals/payroll/performance-incentive', 'payroll', 'pms'],
  ['/approvals/payroll/other-incentives', 'payroll', 'dm'],
  ['/approvals/payroll', 'payroll', 'processing'],

  ['/visitor/gnr', 'visitor', 'gnr'],
  ['/visitor', 'visitor', 'gate'],
  ['/dashboard/security', 'visitor', 'gate'],
  ['/approvals/visitor', 'visitor', 'gate'],

  ['/reports/employee', 'employee', null],
  ['/reports/headcount', 'employee', null],
  ['/reports/attendance', 'workforce', 'attendance'],
  ['/reports/payroll', 'payroll', 'processing'],
  ['/reports/statutory', 'payroll', 'processing'],
  ['/reports/finance', 'payroll', 'processing'],
  ['/reports/exceptions', 'payroll', 'processing'],

  ['/documents', 'platform', 'document'],
  ['/notifications', 'platform', 'notification'],

  ['/admin/users', 'admin', 'users'],
  ['/admin/user-scopes', 'admin', 'users'],
  ['/admin/roles', 'admin', 'roles'],
  ['/admin/role-permissions', 'admin', 'roles'],
  ['/admin/permissions', 'admin', 'permissions'],
  ['/admin/page-permissions', 'admin', 'permissions'],
  ['/admin/announcements', 'platform', 'announcement'],
];

function matches(href: string, prefix: string) {
  return href === prefix || href.startsWith(`${prefix}/`) || href.startsWith(`${prefix}-`);
}

function masterArea(href: string): PermissionArea | null {
  const api = MASTER_API_ALIASES[href] ?? `/api${href}`;
  // Page names are often the singular of the API path (interview-panel → interview-panels).
  const group =
    resolveMasterGroup(api) ??
    MASTER_PATH_TO_GROUP[Object.keys(MASTER_PATH_TO_GROUP).find((k) => k.startsWith(api)) ?? ''] ??
    null;
  return group ? { module: 'masters', submodule: group } : null;
}

export function permissionAreaFor(href: string): PermissionArea | null {
  if (href.startsWith('/masters/')) return masterArea(href);
  const rule = AREA_RULES.find(([prefix]) => matches(href, prefix));
  return rule?.[1] ? { module: rule[1], submodule: rule[2] } : null;
}
