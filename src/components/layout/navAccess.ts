/**
 * Which sidebar modules and leaves a login sees — the rail's visibility
 * rules, kept apart from Sidebar.tsx so Administration > Role Permissions
 * can show each role's menu with exactly the same logic the rail applies.
 * Pure: no fetches, no React.
 */

import { navigation, type NavModule, type NavLeaf } from "./navigation";
import { applyPageAccess, type PageAccess } from "@/lib/pageAccess/catalog";

/** What the rules need to know about the login. */
export interface NavViewer {
  isSuperAdmin: boolean;
  hasAdminAccess: boolean;
  /** Holds any permission at all — an HR-side role rather than an ESS-only login. */
  hasHrAccess: boolean;
  roleCode: string | null;
  /** Admin > Roles switch for the ESS Services menu. */
  essServicesEnabled: boolean;
  /** Services items (hrefs) an admin hid for this role. */
  essServicesHidden: string[];
  isManager: boolean;
  /** "Reporting Manager" role: dashboard is My Dashboard, not the HR overviews. */
  isReportingManagerRole?: boolean;
  /** Has been assigned at least one recruitment interview. */
  isInterviewer: boolean;
  /** Catalog keys the superadmin disabled for this company. */
  disabledModules: string[];
  /** Top-level permission modules the role holds. */
  permissionModules: string[];
  /** Superadmin per-company opt-in for the in-app GPS + camera-liveness attendance punch. */
  hrmsAttendancePunchEnabled?: boolean;
  /** The role's per-page list (Admin > Roles); null / absent = follow module permissions. */
  pageAccess?: PageAccess | null;
  /** On Masters > Asset Masters → Asset managers: sees the ESS Asset Desk link. */
  assetDesk?: boolean;
}

/** ESS links for asset managers only (assetDeskOnly) leave everyone else's menu. */
function dropAssetDeskItems(mods: NavModule[], assetDesk: boolean): NavModule[] {
  if (assetDesk) return mods;
  return mods
    .map((mod) => ({ ...mod, groups: mod.groups.map((g) => ({ ...g, items: g.items.filter((i) => !i.assetDeskOnly) })).filter((g) => g.items.length > 0) }))
    .filter((mod) => mod.groups.length > 0);
}

/**
 * Approval Center as a manager sees it: only the queues that actually have a
 * Reporting-Manager stage. The HR-only groups (Recruitment, Employees,
 * Payroll, Visitor) are dropped rather than shown empty.
 */
function managerApprovalModule(mod: NavModule): NavModule | null {
  const groups = mod.groups
    .map((g) => ({ ...g, items: g.items.filter((i) => i.managerQueue) }))
    .filter((g) => g.items.length > 0);
  return groups.length > 0 ? { ...mod, groups } : null;
}

/**
 * Drops items flagged `managerOnly` (e.g. "My Team" on the Dashboard module)
 * for a login that doesn't manage anyone — distinct from `managerQueue`,
 * which marks an item as ALSO belonging to the ESS manager's Approval Center
 * view rather than restricting who sees it at all.
 */
/** Drops adminOnly leaves (Admin / Payroll Overview) for a role without Administration access. */
function dropAdminOnlyItems(mod: NavModule, hasAdminAccess: boolean): NavModule {
  if (hasAdminAccess) return mod;
  const groups = mod.groups
    .map((g) => ({ ...g, items: g.items.filter((i) => !i.adminOnly) }))
    .filter((g) => g.items.length > 0);
  // The module header links to its first remaining page (HR Overview), not "/".
  const first = groups[0]?.items[0]?.href;
  return { ...mod, groups, href: first && mod.groups.some((g) => g.items.some((i) => i.adminOnly && i.href === mod.href)) ? first : mod.href };
}

function dropManagerOnlyItems(mod: NavModule, isManager: boolean, isInterviewer = false, hasHrAccess = false): NavModule {
  if (isManager && isInterviewer) return mod;
  return {
    ...mod,
    groups: mod.groups.map((g) => ({
      ...g,
      items: g.items.filter((i) => (isManager || !i.managerOnly || (hasHrAccess && i.hrAlso)) && (isInterviewer || !i.interviewerOnly)),
    })),
  };
}

/**
 * A module that mixes HR/manager screens with the employee's own (e.g.
 * Performance: Goal Assignment + Team Assessment alongside My Goals + My
 * Assessment) as a plain ESS-only login sees it — just the items flagged
 * `selfService`, with any group that ends up empty dropped rather than
 * shown as a bare heading.
 */
function employeeSelfServiceModule(mod: NavModule): NavModule | null {
  const groups = mod.groups
    .map((g) => ({ ...g, items: g.items.filter((i) => i.selfService) }))
    .filter((g) => g.items.length > 0);
  return groups.length > 0 ? { ...mod, groups } : null;
}

/**
 * Permission modules that unlock each HR module in the rail (ANY of). Modules
 * not listed here (Dashboard, Performance, Learning, Approval Center, Visitor,
 * Document Management) are open to every HR-side login — Visitor and Document
 * Management have no page rule in proxy.ts (their APIs check per handler), so
 * hiding them here only made them vanish for roles seeded without the
 * `visitor`/`platform` permission modules. Mirrors HR_ONLY_PAGE_RULES in
 * proxy.ts, which is what actually enforces the rest — hiding here is only the
 * UX half.
 */
export const MODULE_PERMISSIONS: Record<string, string[]> = {
  Masters: ["masters"],
  Recruitment: ["masters", "employee"],
  Employees: ["employee"],
  Workforce: ["workforce"],
  Payroll: ["payroll"],
  Reports: ["payroll", "workforce", "employee"],
  Compliance: ["payroll"],
};

/** The rail's leaf-level role gate (requiredRole / hiddenForRole). */
export function canSeeLeaf(item: NavLeaf, me: NavViewer | null): boolean {
  return (
    (!item.assetDeskOnly || !!me?.assetDesk) &&
    (!item.requiredRole || me?.roleCode === item.requiredRole || !!me?.isSuperAdmin) &&
    !(item.hiddenForRole && me?.roleCode === item.hiddenForRole)
  );
}

// Superadmin sees ONLY the Superadmin section. An ESS-only login (an employee
// record, no permissions) sees ONLY Dashboard (employee), Services, Profile
// and Visitors. An HR-side login sees the HR modules — and if it ALSO has an
// employee record, it keeps its own ESS modules too, because an HR manager is
// still someone who applies for leave and reads their own payslip.
//
// The HR test is hasHrAccess (holds any permission), not hasAdminAccess
// (admin.* only): an HR Admin has no admin.* grant, and testing the narrow
// flag used to strip every HR module the moment that person was given an
// employee record.
export function navigationFor(me: NavViewer | null): NavModule[] {
  return me?.isSuperAdmin ? moduleNavigationFor(me) : dropAssetDeskItems(applyPageAccess(moduleNavigationFor(me), me?.pageAccess), !!me?.assetDesk);
}

/** The menu by module permissions alone, before the role's per-page list. */
function moduleNavigationFor(me: NavViewer | null): NavModule[] {
  // Services items an admin hid for this role (Admin > Roles > Services card),
  // plus Attendance Punch when the superadmin hasn't enabled it for this company.
  const hiddenEss = new Set(me?.essServicesHidden ?? []);
  if (!me?.hrmsAttendancePunchEnabled) hiddenEss.add("/ess/attendance-punch");
  const trimServices = (mod: NavModule): NavModule =>
    mod.label !== "Services" || hiddenEss.size === 0
      ? mod
      : {
          ...mod,
          groups: mod.groups
            .map((g) => ({ ...g, items: g.items.filter((i) => !hiddenEss.has(i.href)) }))
            .filter((g) => g.items.length > 0),
        };
  const employeeModules = ["Dashboard", "Services", "Profile", "Visitors", "Notifications"];
  const isEmployeeModule = (mod: NavModule) =>
    mod.label === "Dashboard"
      ? mod.href.includes("/ess/")
      : employeeModules.includes(mod.label);

  if (me?.isSuperAdmin) {
    return navigation.filter((mod) => mod.label === "Superadmin");
  }

  // Modules the superadmin switched off for this company — hidden from
  // the rail and the module search; proxy.ts independently blocks their
  // routes, so hiding here is the UX half of the same rule.
  const disabled = new Set(me?.disabledModules ?? []);
  const moduleOff = (mod: NavModule) => mod.key !== undefined && disabled.has(mod.key);

  // Gate security (one login per gate, used by third-party guards) and the
  // Security Lead (all gates) get the gate screens only — the live Security
  // Dashboard and the Security Desk. Not ESS, not the admin/HR overview.
  if (me?.roleCode === 'security' || me?.roleCode === 'security-lead') {
    const visitor = navigation.find((mod) => mod.label === "Visitor");
    if (!visitor) return [];
    const gate = ["/dashboard/security", "/visitor/security-desk"];
    return [{
      ...visitor,
      groups: visitor.groups
        .map((g) => ({ ...g, items: g.items.filter((i) => gate.includes(i.href)) }))
        .filter((g) => g.items.length > 0),
    }];
  }

  // No permissions at all = an employee login, whether or not it is linked to an
  // employee record yet. Without the link it used to fall through to the HR
  // branch and show Performance / Learning / Approvals but no Services.
  if (me && !me.hasHrAccess) {
    const employeeNav = navigation
      .filter((mod) => isEmployeeModule(mod) && (mod.label !== "Services" || me.essServicesEnabled))
      .map(trimServices);
    // A plain employee who manages someone still has approval queues to
    // work — the manager stage is gated on the org chart, not on RBAC.
    if (me.isManager && !disabled.has("approval-center")) {
      const approvals = navigation.find((mod) => mod.label === "Approval Center");
      const managerView = approvals ? managerApprovalModule(approvals) : null;
      if (managerView) employeeNav.splice(1, 0, managerView);
    }
    // Performance lives as one module for HR/managers and employees alike;
    // a plain ESS login gets just its own self-service screens.
    const performance = navigation.find((mod) => mod.label === "Performance");
    const performanceView = performance ? employeeSelfServiceModule(performance) : null;
    if (performanceView) employeeNav.splice(1, 0, performanceView);
    // Learning likewise: a reporting manager gets the self-service screens
    // (Skill Matrix / Skill Coverage for their team); others get none here.
    const learning = navigation.find((mod) => mod.key === "learning");
    const learningView = learning && me.isManager && !disabled.has("learning") ? employeeSelfServiceModule(learning) : null;
    if (learningView) employeeNav.splice(2, 0, learningView);
    return employeeNav.map((mod) => dropManagerOnlyItems(mod, !!me.isManager, !!me.isInterviewer));
  }

  return navigation
    .filter((mod) => {
      if (mod.label === "Superadmin") return false;
      if (moduleOff(mod)) return false;
      // A Reporting Manager's dashboard is My Dashboard (the ESS module) —
      // the company-wide Dashboard module (Admin / HR / Payroll Overview) is hidden.
      if (me?.isReportingManagerRole && mod.key === "dashboard") return false;
      // The reverse for admins: the company-wide Dashboard is theirs, so the
      // personal one is hidden. Announcements are managed under Administration.
      if (me?.hasAdminAccess && mod.href === "/ess/dashboard") return false;
      if (mod.label === "Administration") return me ? me.hasAdminAccess : false;
      const needs = MODULE_PERMISSIONS[mod.label];
      if (needs && !needs.some((m) => me?.permissionModules.includes(m))) return false;
      // "Visitors" is the ESS request entry — admin/HR raise passes from
      // Visitor → Visitor Pass instead, so the duplicate module is only
      // for plain employees.
      if (mod.label === "Visitors") return !(me?.hasAdminAccess || me?.hasHrAccess);
      // Every HR-side login keeps its ESS modules (My Dashboard, Services,
      // Profile) in the rail. Deliberately NOT gated on an employee record:
      // admins often have none, and the menu must not depend on that link.
      // Services still follows the per-role switch in Admin > Roles.
      if (mod.label === "Services" && !me?.essServicesEnabled) return false;
      return true;
    })
    // Masters → Learning is the Learning module's setup; it goes when the
    // superadmin switched Learning off for this company (its APIs are off too).
    .map((mod) => (mod.key === "masters" && disabled.has("learning")
      ? { ...mod, groups: mod.groups.filter((g) => g.label !== "Learning") }
      : mod))
    .map((mod) => dropAdminOnlyItems(trimServices(dropManagerOnlyItems(mod, !!me?.isManager, !!me?.isInterviewer, !!me?.hasHrAccess)), !!me?.hasAdminAccess))
    .filter((mod) => mod.groups.length > 0);
}
