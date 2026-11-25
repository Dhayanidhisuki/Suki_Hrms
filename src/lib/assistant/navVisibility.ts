/**
 * Which NavModules a user can actually see — mirrors
 * src/components/layout/Sidebar.tsx's `visibleNavigation` useMemo exactly.
 * Duplicated rather than imported because Sidebar's version is a local
 * useMemo, not an exported pure function; if that logic changes, this must
 * be updated to match, or the assistant will again suggest routes a user's
 * own sidebar would never show them (e.g. HR-only Workforce pages to an
 * ESS-only manager login), which 403s/fails when they click through.
 */

import { navigation, type NavModule } from '@/components/layout/navigation';
import type { CurrentUser } from '@/lib/currentUser';
import { applyPageAccess } from '@/lib/pageAccess/catalog';

function isEmployeeModule(mod: NavModule): boolean {
  const employeeModules = ['Dashboard', 'Services', 'Profile', 'Visitors'];
  return mod.label === 'Dashboard' ? mod.href.includes('/ess/') : employeeModules.includes(mod.label);
}

/** Approval Center trimmed to only its manager-queue items, same as Sidebar's managerApprovalModule. */
function managerApprovalModule(mod: NavModule): NavModule | null {
  const groups = mod.groups
    .map((g) => ({ ...g, items: g.items.filter((i) => i.managerQueue) }))
    .filter((g) => g.items.length > 0);
  return groups.length > 0 ? { ...mod, groups } : null;
}

export function visibleModulesFor(me: CurrentUser | null): NavModule[] {
  return me?.isSuperAdmin ? modulesFor(me) : applyPageAccess(modulesFor(me), me?.pageAccess);
}

function modulesFor(me: CurrentUser | null): NavModule[] {
  if (me?.isSuperAdmin) {
    return navigation.filter((mod) => mod.label === 'Superadmin');
  }

  if (me && !me.hasHrAccess) {
    const employeeNav = navigation.filter(isEmployeeModule);
    if (me.isManager) {
      const approvals = navigation.find((mod) => mod.label === 'Approval Center');
      const managerView = approvals ? managerApprovalModule(approvals) : null;
      if (managerView) employeeNav.splice(1, 0, managerView);
    }
    return employeeNav;
  }

  return navigation.filter((mod) => {
    if (mod.label === 'Superadmin') return false;
    if (mod.label === 'Administration') return me ? me.hasAdminAccess : false;
    if (isEmployeeModule(mod)) return me ? me.hasEmployeeAccess : false;
    return true;
  });
}
