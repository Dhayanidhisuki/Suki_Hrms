"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Folder, LayoutGrid, LogOut, Search, X } from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";
import { navIcon } from "./navIconMap";
import { allNavLeaves, isSingleLinkModule, leafHrefs, reportFolderHref, REPORTS_MODULE_KEY, REPORTS_OVERVIEW_GROUP, type NavModule, type NavLeaf } from "./navigation";
import { navigationFor, canSeeLeaf as canSeeLeafFor } from "./navAccess";
import { clearCurrentUser, fetchCurrentUser } from "@/lib/currentUser";
import { signOut as signOutEverywhere } from "@/lib/sessionClient";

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
  /** The role's per-page list (Admin > Roles). */
  pageAccess?: Record<string, 'NONE' | 'VIEW' | 'EDIT'> | null;
  assetDesk?: boolean;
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

/**
 * How often the Approvals rail re-checks pending counts without a reload.
 * 2 min (was 1, 2026-12-05): each check is ~40 queries; opening a page
 * still loads fresh counts.
 */
const COUNTS_POLL_MS = 120_000;

export default function Sidebar({ open, onClose, collapsed: railCollapsed, onToggleCollapse }: SidebarProps) {
  // Phones always get the full drawer — the desktop's saved "collapsed rail"
  // choice opened a 72px icon strip over a grey screen there.
  const [isPhone, setIsPhone] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 767px)");
    const sync = () => setIsPhone(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);
  const collapsed = railCollapsed && !isPhone;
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
            pageAccess: data.pageAccess ?? null,
            assetDesk: !!data.assetDesk,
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

  const baseNavigation = useMemo(() => navigationFor(me), [me]);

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

  const canSeeLeaf = (item: NavLeaf) => canSeeLeafFor(item, me);

  const matchesPath = (href: string) =>
    href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);

  const isModuleActive = (mod: NavModule) =>
    mod.href === "/"
      ? pathname === "/"
      : pathname === mod.href ||
        pathname.startsWith(`${mod.href}/`) ||
        // A single-link module (Services) stays lit on every page it holds.
        (isSingleLinkModule(mod) && mod.groups.some((g) => g.items.some((leaf) => leafHrefs(leaf).some(matchesPath))));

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
          if (!canSeeLeaf(leaf)) continue;
          // A combined link (tabs) is lit on any of its tab pages.
          const hit = leafHrefs(leaf).filter(matchesPath).sort((a, b) => b.length - a.length)[0];
          if (!hit) continue;
          const cand = { key: leaf.href + leaf.label, len: hit.length, inModule: mod.href === activeModule };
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
    () => new Set(visibleNavigation.flatMap((mod) => mod.groups.flatMap((g) => g.items.flatMap(leafHrefs)))),
    [visibleNavigation]
  );

  const searchResults = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return [];
    return allNavLeaves
      .filter((leaf) => visibleLeafHrefs.has(leaf.href))
      .filter((leaf) => canSeeLeafFor(leaf, me))
      .filter(
        (leaf) =>
          leaf.label.toLowerCase().includes(term) ||
          (leaf.parent ?? "").toLowerCase().includes(term) ||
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

  // Reports: the group holding the current report (a combined link counts on
  // every one of its pages), else the folder page itself.
  const activeReportFolder = (() => {
    const mod = visibleNavigation.find((m) => m.key === REPORTS_MODULE_KEY);
    if (!mod) return null;
    let best: { label: string; len: number } | null = null;
    for (const group of mod.groups) {
      if (group.label === REPORTS_OVERVIEW_GROUP) continue;
      for (const leaf of group.items) {
        for (const href of leafHrefs(leaf)) {
          if (matchesPath(href) && (!best || href.length > best.len)) best = { label: group.label, len: href.length };
        }
      }
    }
    if (best) return best.label;
    return mod.groups.find((g) => pathname === reportFolderHref(g.label))?.label ?? null;
  })();

  /**
   * Reports lists its areas as folders, not every report: one link per group,
   * opening the folder page that shows that area's reports. Module search
   * above still finds a single report by name.
   */
  const renderReportFolders = (mod: NavModule) => {
    const linkClass = (active: boolean) =>
      `flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium transition-all duration-150 ${
        active
          ? "bg-[var(--primary)] font-semibold text-white shadow-sm"
          : "text-slate-300 hover:bg-[var(--sidebar-hover)] hover:text-white"
      }`;
    return (
      <div className="space-y-0.5">
        <Link href={mod.href} onClick={onClose} title="All Reports" className={linkClass(pathname === mod.href)}>
          <LayoutGrid className="h-3.5 w-3.5 shrink-0 opacity-80" />
          <span className="min-w-0 flex-1 truncate">All Reports</span>
        </Link>
        {mod.groups.map((group) => {
          if (group.label === REPORTS_OVERVIEW_GROUP) return null;
          const count = group.items.filter(canSeeLeaf).length;
          if (count === 0) return null;
          const active = activeReportFolder === group.label;
          return (
            <Link
              key={group.label}
              href={reportFolderHref(group.label)}
              onClick={onClose}
              title={`${group.label} reports`}
              className={linkClass(active)}
            >
              <Folder className="h-3.5 w-3.5 shrink-0 opacity-80" />
              <span className="min-w-0 flex-1 truncate">{group.label}</span>
              <span className={`shrink-0 text-[10px] font-semibold ${active ? "text-white/80" : "text-slate-500"}`}>{count}</span>
            </Link>
          );
        })}
      </div>
    );
  };

  const renderGroups = (mod: NavModule) =>
    mod.key === REPORTS_MODULE_KEY ? renderReportFolders(mod) :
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

    // Services: one link to its overview page, no drop-down of every page.
    if (isSingleLinkModule(mod)) {
      return collapsed ? (
        <div key={mod.href} className="group/tip relative mb-1.5">
          <Link
            href={mod.href}
            onClick={onClose}
            aria-label={mod.label}
            aria-current={active ? "page" : undefined}
            className={`relative flex h-10 w-full items-center justify-center rounded-xl transition-all duration-150 ${
              active
                ? "bg-[var(--primary)] text-white shadow-sm"
                : "text-slate-400 hover:bg-[var(--sidebar-hover)] hover:text-white"
            }`}
          >
            <ModIcon className="h-5 w-5 shrink-0" />
          </Link>
          <CollapsedTooltip label={mod.label} />
        </div>
      ) : (
        <div key={mod.href} className="mb-1">
          <Link
            href={mod.href}
            onClick={onClose}
            aria-current={active ? "page" : undefined}
            className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-[12.5px] font-semibold transition-all duration-150 ${
              active
                ? "bg-[var(--primary)] text-white shadow-sm"
                : "text-slate-400 hover:bg-[var(--sidebar-hover)] hover:text-slate-200"
            }`}
          >
            <ModIcon className="h-4 w-4 shrink-0 opacity-80" />
            <span className="truncate">{mod.short ?? mod.label}</span>
          </Link>
        </div>
      );
    }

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
    clearCurrentUser();
    // Signs out this browser (every open tab of it) — not other people / devices on the same login.
    await signOutEverywhere("device");
  };
  const userName = me?.name || "Not signed in";
  const userRole = me?.isSuperAdmin
    ? "Superadmin"
    : me?.roleName
      ? me.roleName.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())
      : "—";

  return (
    <>
      {/* Phone drawer + its backdrop sit above the top bar (z-40) and Pluto's
          layer (z-50), so nothing floats over the open menu. */}
      {open && (
        <div className="fixed inset-0 z-[60] bg-black/40 md:hidden" onClick={onClose} aria-hidden />
      )}

      <aside
        className={`fixed left-0 top-0 z-[70] flex max-w-[85vw] shrink-0 md:z-40 md:max-w-none flex-col self-start overflow-visible rounded-r-[44px] border-y-0 border-l-0 border-r border-white/10 bg-[var(--sidebar-bg)] text-[var(--sidebar-text)] shadow-[6px_0_24px_rgba(0,0,0,0.18)] transition-[transform,width] duration-300 ease-in-out md:sticky md:top-0 ${
          open ? "translate-x-0" : "-translate-x-[120%] md:translate-x-0"
        }`}
        style={{
          width: collapsed ? "72px" : "252px",
          // 100dvh: on phones 100vh runs under the browser's address bar and hides the bottom rows.
          height: "100dvh",
        }}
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
