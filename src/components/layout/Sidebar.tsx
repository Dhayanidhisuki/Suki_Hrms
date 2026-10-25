"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, LogOut, Search, X } from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";
import { navIcon } from "./navIconMap";
import { navigation, allNavLeaves, type NavModule, type NavLeaf } from "./navigation";
import { clearCurrentUser, fetchCurrentUser } from "@/lib/currentUser";

interface SidebarProps {
  open: boolean;
  onClose: () => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
}

interface CurrentUser {
  isSuperAdmin: boolean;
  hasAdminAccess: boolean;
  /** Holds any permission at all — an HR-side role rather than an ESS-only login. */
  hasHrAccess: boolean;
  roleCode: string | null;
  hasEmployeeAccess: boolean;
  /** Admin > Roles switch for the ESS Services menu. */
  essServicesEnabled: boolean;
  /** Services items (hrefs) an admin hid for this role. */
  essServicesHidden: string[];
  isManager: boolean;
  /** "Reporting Manager" role: dashboard is My Dashboard, not the HR overviews. */
  isReportingManagerRole?: boolean;
  /** Has been assigned at least one recruitment interview. */
  isInterviewer: boolean;
  name?: string | null;
  roleName?: string | null;
  /** Catalog keys the superadmin disabled for this company. */
  disabledModules: string[];
  /** Top-level permission modules the role holds. */
  permissionModules: string[];
  /** Superadmin per-company opt-in for the in-app GPS + camera-liveness attendance punch. */
  hrmsAttendancePunchEnabled?: boolean;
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

function dropManagerOnlyItems(mod: NavModule, isManager: boolean, isInterviewer = false): NavModule {
  if (isManager && isInterviewer) return mod;
  return {
    ...mod,
    groups: mod.groups.map((g) => ({
      ...g,
      items: g.items.filter((i) => (isManager || !i.managerOnly) && (isInterviewer || !i.interviewerOnly)),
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

/** Label tooltip for the collapsed rail. */
function CollapsedTooltip({ label }: { label: string }) {
  return (
    <span
      role="tooltip"
      className="pointer-events-none absolute left-full top-1/2 z-50 ml-3 -translate-y-1/2 whitespace-nowrap rounded-lg bg-white px-2.5 py-1.5 text-xs font-semibold text-[var(--sidebar-bg)] opacity-0 shadow-md transition-opacity duration-150 group-hover/tip:opacity-100"
    >
      {label}
    </span>
  );
}

/** How often the Approvals rail re-checks pending counts without a reload. */
const COUNTS_POLL_MS = 60_000;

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
const MODULE_PERMISSIONS: Record<string, string[]> = {
  Masters: ["masters"],
  Recruitment: ["masters", "employee"],
  Employees: ["employee"],
  Workforce: ["workforce"],
  Payroll: ["payroll"],
  Reports: ["payroll", "workforce", "employee"],
  Compliance: ["payroll"],
};

export default function Sidebar({ open, onClose, collapsed, onToggleCollapse }: SidebarProps) {
  const pathname = usePathname();
  const [openModule, setOpenModule] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [me, setMe] = useState<CurrentUser | null>(null);
  const [flyout, setFlyout] = useState<string | null>(null);
  const flyoutTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [pendingCounts, setPendingCounts] = useState<Record<string, number>>({});
  const [pendingTotal, setPendingTotal] = useState(0);
  // Approval pages / ESS pages hidden by Masters > Approval Chain Live / Hold.
  const [flowHidden, setFlowHidden] = useState<Set<string>>(new Set());

  useEffect(() => {
    let cancelled = false;
    fetchCurrentUser()
      .then((data) => {
        if (!cancelled && data)
          setMe({
            isSuperAdmin: data.isSuperAdmin,
            hasAdminAccess: data.hasAdminAccess,
            hasHrAccess: !!data.hasHrAccess,
            roleCode: data.roleCode,
            hasEmployeeAccess: data.hasEmployeeAccess,
            essServicesEnabled: data.essServicesEnabled !== false,
            essServicesHidden: data.essServicesHidden ?? [],
            isManager: !!data.isManager,
            isReportingManagerRole: !!data.isReportingManagerRole,
            isInterviewer: !!data.isInterviewer,
            name: data.employeeName || data.email || null,
            roleName: data.roleCode ?? null,
            disabledModules: data.disabledModules ?? [],
            permissionModules: data.permissionModules ?? [],
            hrmsAttendancePunchEnabled: !!data.hrmsAttendancePunchEnabled,
          });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!me || me.isSuperAdmin) return;
    let cancelled = false;
    fetch("/api/approvals/flow-access")
      .then((r) => (r.ok ? r.json() : { hidden: [] }))
      .then((j: { hidden?: string[] }) => {
        if (!cancelled) setFlowHidden(new Set(j.hidden ?? []));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [me]);

  // Pending-approval badges — only worth fetching for a login that can
  // actually see the Approval Center at all (an ESS-only employee with no
  // manager queue never hits this endpoint).
  useEffect(() => {
    if (!(me?.hasHrAccess || me?.isManager)) return;
    let cancelled = false;
    const load = async () => {
      try {
        const res = await fetch("/api/approvals/pending-counts");
        if (!res.ok || cancelled) return;
        const json = await res.json();
        if (cancelled) return;
        setPendingCounts(json?.counts ?? {});
        setPendingTotal(json?.total ?? 0);
      } catch {
        // Badge just stays at its last known value.
      }
    };
    load();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, COUNTS_POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [me?.hasHrAccess, me?.isManager]);

  // Unread chat messages → badge on ESS > Chat, for every login (not only HR / managers).
  useEffect(() => {
    if (!me) return;
    let cancelled = false;
    const load = async () => {
      try {
        const res = await fetch("/api/chat/unread");
        if (!res.ok || cancelled) return;
        const json = await res.json();
        if (cancelled) return;
        setPendingCounts((prev) => ({ ...prev, "/ess/chat": json?.total ?? 0 }));
      } catch {
        // Badge just stays at its last known value.
      }
    };
    load();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, COUNTS_POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [me]);

  // ⌘K focuses module search, expanding the rail first if it is collapsed.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (collapsed) onToggleCollapse();
        setTimeout(() => searchRef.current?.focus(), 60);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [collapsed, onToggleCollapse]);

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
  const baseNavigation = useMemo(() => {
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
      return employeeNav.map((mod) => dropManagerOnlyItems(mod, !!me.isManager, !!me.isInterviewer));
    }

    return navigation
      .filter((mod) => {
        if (mod.label === "Superadmin") return false;
        if (moduleOff(mod)) return false;
        // A Reporting Manager's dashboard is My Dashboard (the ESS module) —
        // the company-wide Dashboard module (Admin / HR / Payroll Overview) is hidden.
        if (me?.isReportingManagerRole && mod.key === "dashboard") return false;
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
      .map((mod) => dropAdminOnlyItems(trimServices(dropManagerOnlyItems(mod, !!me?.isManager, !!me?.isInterviewer)), !!me?.hasAdminAccess))
      .filter((mod) => mod.groups.length > 0);
  }, [me]);

  // Drop entries a flow on Hold (or not this user's to approve) hides, then any
  // group / module left empty.
  const visibleNavigation = useMemo(
    () =>
      flowHidden.size === 0
        ? baseNavigation
        : baseNavigation
            .map((mod) => ({
              ...mod,
              groups: mod.groups
                .map((g) => ({ ...g, items: g.items.filter((i) => !flowHidden.has(i.href)) }))
                .filter((g) => g.items.length > 0),
            }))
            .filter((mod) => mod.groups.length > 0),
    [baseNavigation, flowHidden]
  );

  const canSeeLeaf = (item: NavLeaf) =>
    (!item.requiredRole || me?.roleCode === item.requiredRole || me?.isSuperAdmin) &&
    !(item.hiddenForRole && me?.roleCode === item.hiddenForRole);

  const matchesPath = (href: string) =>
    href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);

  const isModuleActive = (mod: NavModule) =>
    mod.href === "/"
      ? pathname === "/"
      : pathname === mod.href || pathname.startsWith(`${mod.href}/`);

  // The module holding the current route opens by default until the user picks another.
  const activeModule = visibleNavigation.find(isModuleActive)?.href ?? null;
  const expandedModule = openModule ?? activeModule;

  // Only ONE leaf is highlighted: the most specific href that matches the
  // current route (so /employees doesn't stay lit on /employees/activity),
  // preferring the module that holds the route when two items share an href.
  const activeLeafKey = (() => {
    let best: { key: string; len: number; inModule: boolean } | null = null;
    for (const mod of visibleNavigation) {
      for (const group of mod.groups) {
        for (const leaf of group.items) {
          if (!canSeeLeaf(leaf) || !matchesPath(leaf.href)) continue;
          const cand = { key: leaf.href + leaf.label, len: leaf.href.length, inModule: mod.href === activeModule };
          if (!best || cand.len > best.len || (cand.len === best.len && cand.inModule && !best.inModule)) best = cand;
        }
      }
    }
    return best?.key ?? null;
  })();
  const isLeafActive = (item: NavLeaf) => item.href + item.label === activeLeafKey;

  // The exact set of leaf hrefs this login actually sees in the rail —
  // NOT just which modules, since a module can appear with only some of
  // its items (Performance's My Goals/My Assessment/My Performance for a
  // plain employee; Approval Center's manager-queue items for a manager).
  // Module-label matching alone let search surface every leaf under a
  // same-named module, including HR-only ones the rail itself hides —
  // discoverable-but-forbidden entries that implied a broken permission
  // check even though the underlying pages/APIs were correctly gated.
  const visibleLeafHrefs = useMemo(
    () => new Set(visibleNavigation.flatMap((mod) => mod.groups.flatMap((g) => g.items.map((i) => i.href)))),
    [visibleNavigation]
  );

  const searchResults = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return [];
    return allNavLeaves
      .filter((leaf) => visibleLeafHrefs.has(leaf.href))
      .filter((leaf) => !leaf.requiredRole || me?.roleCode === leaf.requiredRole || me?.isSuperAdmin)
      .filter((leaf) => !(leaf.hiddenForRole && me?.roleCode === leaf.hiddenForRole))
      .filter(
        (leaf) =>
          leaf.label.toLowerCase().includes(term) ||
          leaf.module.toLowerCase().includes(term) ||
          leaf.group.toLowerCase().includes(term),
      )
      .slice(0, 40);
  }, [query, visibleLeafHrefs, me]);

  const handleModuleClick = (mod: NavModule) => {
    if (collapsed) {
      onToggleCollapse();
      setOpenModule(mod.href);
      return;
    }
    setOpenModule((current) => (current === mod.href ? "" : mod.href));
  };

  const enterFlyout = (href: string) => {
    if (flyoutTimer.current) clearTimeout(flyoutTimer.current);
    setFlyout(href);
  };
  const leaveFlyout = () => {
    flyoutTimer.current = setTimeout(() => setFlyout(null), 150);
  };

  const readyDot = (
    <span
      className="ml-auto h-1.5 w-1.5 shrink-0 rounded-full bg-white/40"
      title="Screen available"
    />
  );

  const countBadge = (n: number) => (
    <span
      className="ml-auto grid h-4.5 min-w-4.5 shrink-0 place-items-center rounded-full px-1.5 text-[10px] font-bold text-white"
      style={{ backgroundColor: "var(--color-danger)" }}
      title={`${n} pending`}
    >
      {n > 99 ? "99+" : n}
    </span>
  );

  const renderLeaf = (item: NavLeaf) => {
    const active = isLeafActive(item);
    const pending = pendingCounts[item.href] ?? 0;
    return (
      <Link
        key={item.href + item.label}
        href={item.href}
        onClick={onClose}
        title={item.label}
        className={`flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs font-medium transition-all duration-150 ${
          active
            ? "bg-[var(--primary)] font-semibold text-white shadow-sm"
            : "text-slate-300 hover:bg-[var(--sidebar-hover)] hover:text-white"
        }`}
      >
        <span className="min-w-0 flex-1 truncate">{item.short ?? item.label}</span>
        {pending > 0 ? countBadge(pending) : item.ready && readyDot}
      </Link>
    );
  };

  const renderGroups = (mod: NavModule) =>
    mod.groups.map((group) => {
      const items = group.items.filter(canSeeLeaf);
      if (items.length === 0) return null;
      return (
        <div key={group.label} className="space-y-0.5">
          <p className="px-3 pb-0.5 pt-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            {group.label}
          </p>
          {items.map(renderLeaf)}
        </div>
      );
    });

  const moduleBadge = (n: number) => (
    <span
      className="grid h-4.5 min-w-4.5 shrink-0 place-items-center rounded-full px-1.5 text-[10px] font-bold text-white"
      style={{ backgroundColor: "var(--color-danger)" }}
      title={`${n} pending approvals`}
    >
      {n > 99 ? "99+" : n}
    </span>
  );

  const renderModule = (mod: NavModule) => {
    const ModIcon = navIcon(mod.icon);
    const active = isModuleActive(mod);
    const expanded = expandedModule === mod.href && !collapsed;
    const isApprovalsModule = mod.href === "/approvals";

    if (collapsed) {
      return (
        <div
          key={mod.href}
          className="relative mb-1.5"
          onMouseEnter={() => enterFlyout(mod.href)}
          onMouseLeave={leaveFlyout}
        >
          <button
            type="button"
            onClick={() => handleModuleClick(mod)}
            aria-label={mod.label}
            className={`relative flex h-10 w-full cursor-pointer items-center justify-center rounded-xl transition-all duration-150 ${
              active
                ? "bg-[var(--primary)] text-white shadow-sm"
                : "text-slate-400 hover:bg-[var(--sidebar-hover)] hover:text-white"
            }`}
          >
            <ModIcon className="h-5 w-5 shrink-0" />
            {isApprovalsModule && pendingTotal > 0 && (
              <span className="absolute -right-1 -top-1">{moduleBadge(pendingTotal)}</span>
            )}
          </button>
          {flyout === mod.href && (
            <div className="absolute left-full top-0 z-50 ml-3 max-h-[70vh] min-w-[230px] overflow-y-auto rounded-2xl border border-white/10 bg-[var(--sidebar-bg)] p-2.5 shadow-2xl">
              <p className="mb-1.5 border-b border-white/10 px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                {mod.label}
              </p>
              <div className="space-y-2">{renderGroups(mod)}</div>
            </div>
          )}
        </div>
      );
    }

    return (
      <div key={mod.href} className="mb-1">
        <button
          type="button"
          onClick={() => handleModuleClick(mod)}
          aria-expanded={expanded}
          className={`flex w-full cursor-pointer items-center justify-between rounded-xl px-3 py-2 text-[12.5px] font-semibold transition-all duration-150 ${
            active
              ? "text-white"
              : "text-slate-400 hover:bg-[var(--sidebar-hover)] hover:text-slate-200"
          }`}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <ModIcon className="h-4 w-4 shrink-0 opacity-80" />
            <span className="truncate">{mod.short ?? mod.label}</span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {isApprovalsModule && pendingTotal > 0 && moduleBadge(pendingTotal)}
            <ChevronDown
              className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform duration-200 ${
                expanded ? "rotate-180" : ""
              }`}
            />
          </div>
        </button>

        {expanded && <div className="mt-1 space-y-2">{renderGroups(mod)}</div>}
      </div>
    );
  };

  const signOut = async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      clearCurrentUser();
      window.location.href = "/login";
    }
  };
  const userName = me?.name || "Not signed in";
  const userRole = me?.isSuperAdmin
    ? "Superadmin"
    : me?.roleName
      ? me.roleName.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())
      : "—";

  return (
    <>
      {open && (
        <div className="fixed inset-0 z-30 bg-black/40 md:hidden" onClick={onClose} aria-hidden />
      )}

      <aside
        className={`fixed left-0 top-0 z-40 flex shrink-0 flex-col self-start overflow-visible rounded-r-[44px] border-y-0 border-l-0 border-r border-white/10 bg-[var(--sidebar-bg)] text-[var(--sidebar-text)] shadow-[6px_0_24px_rgba(0,0,0,0.18)] transition-[transform,width] duration-300 ease-in-out md:sticky md:top-0 ${
          open ? "translate-x-0" : "-translate-x-[120%] md:translate-x-0"
        }`}
        style={{ width: collapsed ? "72px" : "252px", height: "100vh" }}
      >
        {/* Brand */}
        <div
          className={`flex shrink-0 items-center justify-center overflow-hidden transition-all duration-300 ${
            collapsed ? "px-0 py-4" : "px-3 py-4"
          }`}
        >
          <a
            href="https://sukisoft.com/"
            target="_blank"
            rel="noopener noreferrer"
            onClick={onClose}
            title="Suki Software Solutions — sukisoft.com"
            className={`flex items-center justify-center ${collapsed ? "" : "w-full"}`}
          >
            <BrandLogo
              variant={collapsed ? "mark" : "full"}
              gradient
              className={collapsed ? "text-white" : "w-full justify-center text-white"}
            />
          </a>
        </div>

        {/* Module search */}
        {!collapsed ? (
          <div className="shrink-0 px-3 pb-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                ref={searchRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search modules..."
                className="h-8 w-full rounded-xl border border-white/10 bg-white/5 pl-8 pr-7 text-xs text-[var(--sidebar-text)] transition-all placeholder:text-slate-500 focus:border-white/20 focus:outline-none focus:ring-1 focus:ring-white/30"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="flex shrink-0 justify-center px-2 pb-3">
            <div className="group/tip relative">
              <button
                type="button"
                onClick={() => {
                  onToggleCollapse();
                  setTimeout(() => searchRef.current?.focus(), 120);
                }}
                aria-label="Search modules (⌘K)"
                className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-400 transition-colors hover:bg-[var(--sidebar-hover)] hover:text-white"
              >
                <Search className="h-4 w-4" />
              </button>
              <CollapsedTooltip label="Search" />
            </div>
          </div>
        )}

        <nav className="scroll-thin min-h-0 flex-1 overflow-y-auto overflow-x-visible px-2.5 py-2 pr-4">
          {query.trim() ? (
            <div className="space-y-0.5 pt-1">
              {searchResults.length === 0 && (
                <p className="px-3 py-6 text-center text-xs text-slate-400">
                  No screen matches &ldquo;{query}&rdquo;
                </p>
              )}
              {searchResults.map((leaf) => (
                <Link
                  key={leaf.module + leaf.href + leaf.label}
                  href={leaf.href}
                  onClick={() => {
                    setQuery("");
                    onClose();
                  }}
                  className="flex items-center gap-2 rounded-xl px-3 py-2 text-slate-300 transition hover:bg-[var(--sidebar-hover)] hover:text-white"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-medium">{leaf.label}</span>
                    <span className="block truncate text-[10px] text-slate-500">
                      {leaf.module} · {leaf.group}
                    </span>
                  </span>
                  {leaf.ready && readyDot}
                </Link>
              ))}
            </div>
          ) : (
            visibleNavigation.map(renderModule)
          )}
        </nav>

        {/* Signed-in user */}
        <div className="mt-auto shrink-0 rounded-br-[44px] border-t border-white/10 bg-black/10 px-4 py-3">
          <div
            className={`flex items-center gap-3 ${
              collapsed ? "flex-col justify-center gap-2" : ""
            }`}
          >
            <div className="group/tip relative">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--primary)] text-xs font-bold text-white">
                {userName.charAt(0).toUpperCase()}
              </div>
              {collapsed && <CollapsedTooltip label={userName} />}
            </div>
            {!collapsed && (
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-bold leading-tight text-white">{userName}</p>
                <p className="truncate text-[10px] leading-tight text-slate-400">{userRole}</p>
              </div>
            )}
            <div className="group/tip relative shrink-0">
              <button
                type="button"
                onClick={signOut}
                aria-label="Sign out"
                title={collapsed ? undefined : "Sign out"}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-rose-500/15 hover:text-rose-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-rose-400"
              >
                <LogOut size={16} />
              </button>
              {collapsed && <CollapsedTooltip label="Sign out" />}
            </div>
          </div>
        </div>
      </aside>
    </>
  );
}
