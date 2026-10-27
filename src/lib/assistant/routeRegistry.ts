/**
 * The assistant's knowledge base — built from navigation.ts (the app's own
 * route source of truth), never from invented routes. Every `ready` leaf
 * gets a fallback entry (label as purpose) so navigation always works; a
 * curated subset gets hand-authored purpose/actions/aliases for richer
 * "explain this" answers from the assistant and better voice-search recall.
 */

import { expandTabs, type NavLeaf } from '@/components/layout/navigation';
import type { CurrentUser } from '@/lib/currentUser';
import { visibleModulesFor } from './navVisibility';

export interface RegistryEntry {
  module: string;
  group: string;
  page: string;
  route: string;
  purpose: string;
  actions: string[];
  aliases: string[];
}

/** Hand-authored detail for the routes users are most likely to ask about. */
const CURATED: Record<string, { purpose: string; actions: string[]; aliases: string[] }> = {
  '/ess/leave': {
    purpose: 'Apply for leave, track your requests, and see your leave balances.',
    actions: [
      'Click "Submit Request", pick a leave type and dates, then submit.',
      'For Compensatory Off, pick a worked date and the day you want off in the calendar.',
      'Check "My Requests" below for the status of anything you\'ve applied for.',
    ],
    aliases: ['apply leave', 'take leave', 'leave request', 'compensatory off', 'comp off', 'comp-off'],
  },
  '/ess/attendance': {
    purpose: 'View your daily attendance, punches, and monthly summary.',
    actions: ['Switch between calendar and table view.', 'Use the month/year pickers to look at a different period.'],
    aliases: ['my attendance', 'check attendance', 'working hours', 'punches'],
  },
  '/ess/comp-off': {
    purpose: 'See your Comp-Off balance and history. Apply for a Comp-Off day from the Leave page instead.',
    actions: ['Go to Leave and pick Compensatory Off as the leave type to actually apply.'],
    aliases: ['comp off balance', 'comp-off history'],
  },
  '/ess/team': {
    purpose: "A reporting manager's view of their direct reports — leave balances and attendance drill-down.",
    actions: ['Click a team member to see their attendance and leave detail.'],
    aliases: ['my team', 'direct reports', 'team overview'],
  },
  '/ess/dashboard': {
    purpose: 'Your personal ESS home page — quick links, attendance snapshot, and pending approvals if you manage anyone.',
    actions: [],
    aliases: ['dashboard', 'home', 'ess home'],
  },
  '/approvals/workforce/leave': {
    purpose: 'Approve or reject leave requests from your team.',
    actions: ['Open a request and click Approve or Reject.'],
    aliases: ['approve leave', 'leave approval', 'pending leave'],
  },
  '/approvals/workforce/mispunch': {
    purpose: 'Approve or reject mispunch correction requests from your team.',
    actions: ['Open a request and click Approve or Reject.'],
    aliases: ['approve mispunch', 'mispunch approval'],
  },
  '/approvals/workforce/overtime': {
    purpose: "Approve or reject your team's overtime, and settle it as OT pay or Comp-Off.",
    actions: ['Open a request, choose OT or Comp-Off settlement (where eligible), then approve.'],
    aliases: ['approve overtime', 'ot approval', 'overtime approval'],
  },
  '/ess/ot-request': {
    purpose: 'Apply for overtime and track the status of your OT requests.',
    actions: [],
    aliases: ['ot request', 'ot requests', 'overtime request', 'apply ot', 'apply overtime'],
  },
  '/ess/shift-change': {
    purpose: 'Request a shift change for a specific date and track its approval.',
    actions: [],
    aliases: ['shift change', 'change shift', 'shift request'],
  },
  '/masters/employees': {
    purpose: 'Add, edit, and manage employee master records.',
    actions: ['Click "Add Employee" to create a new record.', 'Click a row to edit an existing employee.'],
    aliases: ['add employee', 'employee management', 'new employee', 'employee master'],
  },
  '/payroll/processing/salary': {
    purpose: "Run and review a month's salary processing — calculate, validate, and approve.",
    actions: ['Pick the month/year, then Calculate.', 'Review each employee\'s Salary Details before approving.'],
    aliases: ['payroll', 'salary processing', 'run payroll'],
  },
};

/** Same visibility rule Sidebar.tsx already applies to search results. */
function isRoleVisible(leaf: NavLeaf, me: CurrentUser | null): boolean {
  if (!leaf.requiredRole) return true;
  return me?.roleCode === leaf.requiredRole || !!me?.isSuperAdmin;
}

/**
 * Builds the registry scoped to what the current user can actually see and
 * use — flattened from the SAME module-level visibility
 * (visibleModulesFor/navVisibility.ts) the sidebar itself applies, not the
 * raw flat leaf list. Skipping that module-level filter previously let the
 * assistant suggest HR-only routes (e.g. /workforce/leave/approval) to a
 * plain ESS/manager login, which then 403'd when they clicked through.
 */
export function buildRouteRegistry(me: CurrentUser | null): RegistryEntry[] {
  const modules = visibleModulesFor(me);
  const leaves = modules.flatMap((mod) =>
    mod.groups.flatMap((group) => group.items.flatMap((item) => expandTabs(item).map((leaf) => ({ ...leaf, module: mod.label, group: group.label }))))
  );

  return leaves
    .filter((leaf) => leaf.ready)
    .filter((leaf) => isRoleVisible(leaf, me))
    .filter((leaf) => !leaf.managerOnly || !!me?.isManager)
    .filter((leaf) => !leaf.interviewerOnly || !!me?.isInterviewer)
    .map((leaf) => {
      const curated = CURATED[leaf.href];
      return {
        module: leaf.module,
        group: leaf.group,
        page: leaf.label,
        route: leaf.href,
        purpose: curated?.purpose ?? leaf.label,
        actions: curated?.actions ?? [],
        aliases: curated?.aliases ?? [],
      };
    });
}
