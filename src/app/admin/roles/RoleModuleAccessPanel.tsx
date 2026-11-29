/**
 * Per-role access panel: one card per sidebar module. Expanding a card lists
 * its submodules and pages with View and Edit for each page; the permission
 * codes behind them follow along (pageCodes.ts) and can still be fine-tuned
 * underneath. The card's switch opens or closes the whole module.
 *
 * Until a page is ticked the role has no page list and follows its module
 * permissions (the boxes then show what those permissions open). The first
 * tick starts a list, which the proxy enforces (src/lib/pageAccess).
 */

'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  LayoutDashboard,
  FolderKanban,
  BriefcaseBusiness,
  Users,
  CalendarClock,
  Banknote,
  GraduationCap,
  DoorOpen,
  FileText,
  ListChecks,
  ShieldCheck,
  BarChart3,
  Settings2,
  Blocks,
  ConciergeBell,
  type LucideIcon,
} from 'lucide-react';
import { useToast } from '@/components/ui';
import { navigation } from '@/components/layout/navigation';
import { canSeeLeaf, navigationFor, type NavViewer } from '@/components/layout/navAccess';
import { cleanPath, PAGE_MODULES, type PageAccess, type PageGroup, type PageLevel } from '@/lib/pageAccess/catalog';
import { looksLikeReportingManager } from '@/lib/dashboardRoleMatch';
import { changeLevels, MODULE_PERMISSION_AREAS, pageCodes, type Permission } from './pageCodes';
import { PageAccessTable } from './PageAccessTable';

interface ModuleGroup {
  key: string;
  label: string;
  description: string;
  /** Submodules and pages; empty for a permission family with no pages (System). */
  pageGroups: PageGroup[];
  paths: string[];
  perms: Permission[];
  /** 'on' = everything open, 'off' = nothing, 'partial' = some */
  state: 'on' | 'off' | 'partial';
}

const MODULE_ICONS: Record<string, LucideIcon> = {
  dashboard: LayoutDashboard,
  masters: FolderKanban,
  recruitment: BriefcaseBusiness,
  employee: Users,
  employees: Users,
  workforce: CalendarClock,
  payroll: Banknote,
  learning: GraduationCap,
  visitor: DoorOpen,
  document: FileText,
  documents: FileText,
  'approval-center': ListChecks,
  approvals: ListChecks,
  compliance: ShieldCheck,
  reports: BarChart3,
  admin: Settings2,
  administration: Settings2,
};

// Each module family gets its own soft accent so the grid reads at a glance —
// unknown/future modules fall back to the neutral slate.
const MODULE_COLORS: Record<string, string> = {
  admin: '#8b5cf6',
  administration: '#8b5cf6',
  employee: '#0ea5e9',
  employees: '#0ea5e9',
  masters: '#f59e0b',
  recruitment: '#06b6d4',
  workforce: '#f97316',
  payroll: '#10b981',
  learning: '#14b8a6',
  visitor: '#ec4899',
  document: '#84cc16',
  documents: '#84cc16',
  'approval-center': '#f43f5e',
  approvals: '#f43f5e',
  compliance: '#0d9488',
  reports: '#3b82f6',
  platform: '#6366f1',
  system: '#64748b',
  dashboard: '#a855f7',
  Performance: '#eab308',
  performance: '#eab308',
};

// The Services menu items an admin can switch off one by one.
const SERVICES_ITEMS = (navigation.find((m) => m.label === 'Services')?.groups ?? []).flatMap((g) =>
  g.items.map((i) => ({ href: i.href, label: i.label, group: g.label })),
);

const moduleColor = (key: string) => MODULE_COLORS[key.toLowerCase()] ?? '#64748b';

const titleize = (s: string) =>
  s.replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

export function RoleModuleAccessPanel({ roleId, roleName }: { roleId: number; roleName: string }) {
  const toast = useToast();
  const [allPermissions, setAllPermissions] = useState<Permission[]>([]);
  const [grantedIds, setGrantedIds] = useState<Set<number>>(new Set());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  // ESS Services menu switch (Role.essServicesEnabled) — shown as one more card.
  const [role, setRole] = useState<{ code: string; name: string; description: string | null; isActive: boolean } | null>(null);
  const [essEnabled, setEssEnabled] = useState(true);
  // Services items hidden for this role (hrefs) and whether the card is expanded.
  const [essHidden, setEssHidden] = useState<Set<string>>(new Set());
  const [essExpanded, setEssExpanded] = useState(false);
  // Per-page list: null = none (follows module permissions). ready = the database has the table.
  const [pages, setPages] = useState<PageAccess | null>(null);
  const [pagesReady, setPagesReady] = useState(false);
  const [pagesDirty, setPagesDirty] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.all([fetch('/api/admin/permissions'), fetch(`/api/admin/roles/${roleId}/permissions`), fetch(`/api/admin/roles/${roleId}`), fetch(`/api/admin/roles/${roleId}/page-access`)])
      .then(async ([permsRes, grantedRes, roleRes, pagesRes]) => {
        if (!permsRes.ok || !grantedRes.ok || !roleRes.ok || !pagesRes.ok) throw new Error('Failed to load');
        const pageJson: { ready: boolean; pages: PageAccess | null } = await pagesRes.json();
        const perms: Permission[] = await permsRes.json();
        const granted: number[] = await grantedRes.json();
        const roleRow = await roleRes.json();
        if (!cancelled) {
          setAllPermissions(perms);
          setGrantedIds(new Set(granted));
          setPages(pageJson.pages);
          setPagesReady(pageJson.ready);
          setRole({ code: roleRow.code, name: roleRow.name, description: roleRow.description ?? null, isActive: roleRow.isActive });
          setEssEnabled(roleRow.essServicesEnabled !== false);
          try {
            const hidden = roleRow.essServicesHidden ? JSON.parse(roleRow.essServicesHidden) : [];
            setEssHidden(new Set(Array.isArray(hidden) ? hidden : []));
          } catch {
            setEssHidden(new Set());
          }
        }
      })
      .catch((err) => {
        if (!cancelled) toast.error(err instanceof Error ? err.message : 'Failed to load');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [roleId, toast]);

  // What the role's permissions open today, shown until the role has a list of its own.
  const derived = useMemo<PageAccess>(() => {
    const modules = [...new Set(allPermissions.filter((p) => grantedIds.has(p.id)).map((p) => p.module))];
    const viewer: NavViewer = {
      isSuperAdmin: false,
      hasAdminAccess: modules.includes('admin'),
      hasHrAccess: grantedIds.size > 0,
      roleCode: role?.code ?? null,
      essServicesEnabled: true,
      essServicesHidden: [],
      isManager: true,
      isReportingManagerRole: looksLikeReportingManager(role),
      isInterviewer: true,
      disabledModules: [],
      permissionModules: modules,
    };
    const open = new Set<string>();
    // A team lead decides on these by the reporting line, not by a permission code.
    const managerPages = new Set<string>();
    for (const mod of navigationFor(viewer)) {
      for (const g of mod.groups) {
        for (const leaf of g.items) {
          if (!canSeeLeaf(leaf, viewer)) continue;
          const hrefs = (leaf.tabs?.length ? leaf.tabs.map((t) => t.href) : [leaf.href]).map(cleanPath);
          hrefs.forEach((h) => open.add(h));
          if (leaf.managerQueue || leaf.managerOnly) hrefs.forEach((h) => managerPages.add(h));
        }
      }
    }
    const out: PageAccess = {};
    for (const m of PAGE_MODULES) {
      for (const g of m.groups) {
        for (const p of g.pages) {
          if (!open.has(p.path)) {
            out[p.path] = 'NONE';
            continue;
          }
          const { edit } = pageCodes(p.path, allPermissions);
          out[p.path] = managerPages.has(p.path) || edit.length === 0 || edit.some((id) => grantedIds.has(id)) ? 'EDIT' : 'VIEW';
        }
      }
    }
    return out;
  }, [allPermissions, grantedIds, role]);

  const levels = pages ?? derived;
  // Company Admin always has every page; a database without the table can't store a list.
  const pagesLocked = !pagesReady || role?.code === 'company-admin';

  const groups = useMemo<ModuleGroup[]>(() => {
    const used = new Set<string>();
    const build = (key: string, label: string, pageGroups: PageGroup[], perms: Permission[]): ModuleGroup => {
      const paths = pageGroups.flatMap((g) => g.pages.map((p) => p.path));
      const openPages = paths.filter((p) => levels[p] && levels[p] !== 'NONE').length;
      const editPages = paths.filter((p) => levels[p] === 'EDIT').length;
      const grantedPerms = perms.filter((p) => grantedIds.has(p.id)).length;
      const full = editPages === paths.length && grantedPerms === perms.length;
      // With pages, the pages decide: a code granted for another module's page doesn't open this one.
      const none = paths.length > 0 ? openPages === 0 : grantedPerms === 0;
      return {
        key,
        label,
        description: paths.length
          ? `${openPages} of ${paths.length} pages open · ${editPages} with edit`
          : `${grantedPerms}/${perms.length} permissions`,
        pageGroups,
        paths,
        perms,
        state: none ? 'off' : full ? 'on' : 'partial',
      };
    };
    const out = PAGE_MODULES.map((m) => {
      const areas = MODULE_PERMISSION_AREAS[m.id] ?? [];
      areas.forEach((a) => used.add(a));
      return build(m.id, m.label, m.groups, allPermissions.filter((p) => areas.includes(p.module)));
    });
    for (const key of [...new Set(allPermissions.map((p) => p.module))].sort()) {
      if (!used.has(key)) out.push(build(key, titleize(key), [], allPermissions.filter((p) => p.module === key)));
    }
    return out;
  }, [allPermissions, grantedIds, levels]);

  const openCount = groups.filter((g) => g.state !== 'off').length + (essEnabled ? 1 : 0);
  // Which module card is expanded to show its pages.
  const [expandedModule, setExpandedModule] = useState<string | null>(null);
  // The permission codes under a module's pages stay folded until asked for.
  const [codesOpen, setCodesOpen] = useState<string | null>(null);

  const setLevels = (paths: string[], level: PageLevel) => {
    const next = changeLevels(levels, grantedIds, allPermissions, paths, level);
    setPages(next.pages);
    setGrantedIds(next.granted);
    setPagesDirty(true);
    setDirty(true);
  };

  // Employee profile tabs move no permission codes: they only narrow Employee Master.
  const setTabAccess = (keys: string[], level: PageLevel) => {
    setPages({ ...levels, ...Object.fromEntries(keys.map((k) => [k, level])) });
    setPagesDirty(true);
    setDirty(true);
  };

  const toggleGroup = (g: ModuleGroup) => {
    setDirty(true);
    // Fully on → close everything; off or partial → open everything.
    const open = g.state !== 'on';
    const base =
      g.paths.length > 0 && !pagesLocked && (pages !== null || g.perms.length === 0)
        ? changeLevels(levels, grantedIds, allPermissions, g.paths, open ? 'EDIT' : 'NONE')
        : null;
    const next = new Set(base ? base.granted : grantedIds);
    if (open) g.perms.forEach((p) => next.add(p.id));
    else {
      // A code another open module's pages still use stays.
      const keep = new Set<number>();
      if (base) {
        for (const [path, level] of Object.entries(base.pages)) {
          if (level === 'NONE') continue;
          const c = pageCodes(path, allPermissions);
          c.view.forEach((x) => keep.add(x));
          if (level === 'EDIT') c.edit.forEach((x) => keep.add(x));
        }
      }
      g.perms.forEach((p) => { if (!keep.has(p.id)) next.delete(p.id); });
    }
    if (base) {
      setPages(base.pages);
      setPagesDirty(true);
    }
    setGrantedIds(next);
  };

  const togglePermission = (id: number) => {
    setDirty(true);
    setGrantedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const clearPages = () => {
    setPages(null);
    setPagesDirty(true);
    setDirty(true);
  };

  const savePages = async (list: PageAccess | null) => {
    const res = await fetch(`/api/admin/roles/${roleId}/page-access`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pages: list }),
    });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Saving the page access failed');
  };

  const save = async () => {
    setSaving(true);
    try {
      // The page list goes first: it only narrows, so a save that stops half-way never leaves more open than asked.
      if (pagesDirty && pages) await savePages(pages);
      const res = await fetch(`/api/admin/roles/${roleId}/permissions`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ permissionIds: [...grantedIds] }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Save failed');
      if (role) {
        const roleRes = await fetch(`/api/admin/roles/${roleId}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...role, essServicesEnabled: essEnabled, essServicesHidden: [...essHidden] }),
        });
        if (!roleRes.ok) throw new Error((await roleRes.json().catch(() => ({}))).error ?? 'Saving the Services switch failed');
      }
      if (pagesDirty && !pages) await savePages(null);
      toast.success(`Module access saved for ${roleName}`);
      setDirty(false);
      setPagesDirty(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
            style={{ backgroundColor: 'color-mix(in srgb, var(--accent) 12%, transparent)', color: 'var(--accent)' }}
          >
            <Blocks size={16} />
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold leading-tight" style={{ color: 'var(--foreground)' }}>
              {roleName} Module Access
            </p>
            <p className="text-[11px] leading-tight" style={{ color: 'var(--text-muted)' }}>
              {pages ? 'Set per page: only the pages ticked below are open to this role' : 'Follows module permissions. Tick a page to set View and Edit per page'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {dirty && (
            <span
              className="rounded-full px-2.5 py-1 text-[11px] font-semibold"
              style={{ backgroundColor: '#fef3c7', color: '#92400e' }}
            >
              Unsaved changes
            </span>
          )}
          <span
            className="rounded-full px-2.5 py-1 text-[11px] font-semibold tabular-nums"
            style={{ backgroundColor: '#f1f5f9', color: '#475569' }}
          >
            {grantedIds.size} / {allPermissions.length} permissions
          </span>
          {pages && !pagesLocked && (
            <button
              type="button"
              onClick={clearPages}
              className="rounded-full border px-2.5 py-1 text-[11px] font-semibold transition hover:opacity-80"
              style={{ borderColor: 'var(--border-main)', color: 'var(--text-secondary)' }}
              title="Remove the per-page list: the role then follows its permission codes again"
            >
              Use module permissions
            </button>
          )}
          <span
            className="rounded-full px-3 py-1 text-xs font-semibold tabular-nums"
            style={{
              backgroundColor: openCount > 0 ? '#e0ecff' : '#f1f5f9',
              color: openCount > 0 ? '#1d4ed8' : '#64748b',
            }}
          >
            {openCount} / {groups.length + 1} open
          </span>
        </div>
      </div>

      {loading ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="h-[74px] animate-pulse rounded-xl border"
              style={{ borderColor: 'var(--border, #e2e8f0)', backgroundColor: 'color-mix(in srgb, var(--border, #e2e8f0) 35%, transparent)' }}
            />
          ))}
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {groups.map((g) => {
            const Icon = MODULE_ICONS[g.key.toLowerCase()] ?? Blocks;
            const on = g.state === 'on';
            const partial = g.state === 'partial';
            const expanded = expandedModule === g.key;
            const accent = moduleColor(g.key);
            return (
              <div
                key={g.key}
                className={`overflow-hidden rounded-xl border text-left transition-all duration-200 hover:shadow-md ${expanded ? 'sm:col-span-2 xl:col-span-3' : ''}`}
                style={{
                  borderColor: on ? `color-mix(in srgb, ${accent} 40%, var(--border, #e2e8f0))` : 'var(--border, #e2e8f0)',
                  backgroundColor: 'var(--card, #fff)',
                  opacity: on || partial ? 1 : 0.75,
                }}
              >
                {/* Module header — click expands the pages */}
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => setExpandedModule(expanded ? null : g.key)}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setExpandedModule(expanded ? null : g.key); } }}
                  className="flex cursor-pointer items-center gap-3 p-3.5"
                  style={{
                    backgroundColor: on ? `color-mix(in srgb, ${accent} 5%, transparent)` : 'transparent',
                    borderLeft: `3px solid ${on || partial ? accent : 'transparent'}`,
                  }}
                >
                  <span
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-colors"
                    style={{
                      backgroundColor: on || partial ? `color-mix(in srgb, ${accent} 14%, transparent)` : '#f1f5f9',
                      color: on || partial ? accent : '#94a3b8',
                    }}
                  >
                    <Icon size={17} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className="truncate text-sm font-semibold" style={{ color: 'var(--foreground)' }}>
                        {g.label}
                      </span>
                      <span
                        className="shrink-0 rounded-full px-1.5 py-px text-[10px] font-semibold"
                        style={
                          on
                            ? { backgroundColor: '#dcfce7', color: '#166534' }
                            : partial
                              ? { backgroundColor: '#fef3c7', color: '#92400e' }
                              : { backgroundColor: '#f1f5f9', color: '#64748b' }
                        }
                      >
                        {on ? 'On' : partial ? 'Partial' : 'Off'}
                      </span>
                    </span>
                    <span className="mt-0.5 block truncate text-xs" style={{ color: 'var(--text-muted)' }} title={g.description}>
                      {g.description}
                    </span>
                  </span>
                  <span
                    className="text-[10px] transition-transform duration-200"
                    style={{ color: 'var(--text-muted)', transform: expanded ? 'rotate(180deg)' : 'none' }}
                  >
                    ▼
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={on}
                    aria-label={`${g.label} ${on ? 'enabled' : partial ? 'partially enabled' : 'disabled'}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleGroup(g);
                    }}
                    className="relative shrink-0 rounded-full transition-colors duration-200"
                    style={{ backgroundColor: on ? accent : partial ? '#fbbf24' : '#cbd5e1', height: 22, width: 40 }}
                  >
                    <span
                      className="absolute top-[3px] h-4 w-4 rounded-full bg-white shadow transition-all duration-200"
                      style={{ left: on ? 'calc(100% - 19px)' : partial ? 12 : '3px' }}
                    />
                  </button>
                </div>

                {/* Expanded — submodules and pages with View / Edit, then the permission codes behind them */}
                {expanded && (
                  <div
                    className="space-y-3 border-t px-4 py-3.5"
                    style={{ borderColor: 'var(--border, #e2e8f0)', backgroundColor: `color-mix(in srgb, ${accent} 3%, transparent)` }}
                  >
                    {g.pageGroups.length > 0 && (
                      <PageAccessTable groups={g.pageGroups} levels={levels} disabled={pagesLocked} accent={accent} onChange={setLevels} onTabChange={setTabAccess} />
                    )}
                    {g.pageGroups.length > 0 && g.perms.length > 0 && (
                      <button
                        type="button"
                        aria-expanded={codesOpen === g.key}
                        onClick={() => setCodesOpen(codesOpen === g.key ? null : g.key)}
                        className="text-xs font-semibold hover:underline"
                        style={{ color: accent }}
                      >
                        {codesOpen === g.key ? 'Hide' : 'Show'} other permissions (approve, export, salary …) · {g.perms.filter((p) => grantedIds.has(p.id)).length}/{g.perms.length}
                      </button>
                    )}
                    {(g.pageGroups.length === 0 || codesOpen === g.key) && (
                      <>
                        {[...g.perms.reduce((m, p) => {
                          const k = p.submodule ?? '';
                          if (!m.has(k)) m.set(k, []);
                          m.get(k)!.push(p);
                          return m;
                        }, new Map<string, Permission[]>()).entries()].map(([sub, perms]) => (
                          <div key={sub || '(general)'}>
                            <p
                              className="mb-1.5 flex items-center gap-2 text-[10px] font-semibold uppercase tracking-wider"
                              style={{ color: accent }}
                            >
                              {sub ? titleize(sub) : 'General'}
                              <span className="font-normal normal-case tracking-normal" style={{ color: 'var(--text-muted)' }}>
                                {perms.filter((p) => grantedIds.has(p.id)).length}/{perms.length}
                              </span>
                            </p>
                            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                              {perms.map((p) => {
                                const granted = grantedIds.has(p.id);
                                return (
                                  <button
                                    key={p.id}
                                    type="button"
                                    onClick={() => togglePermission(p.id)}
                                    aria-pressed={granted}
                                    className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left transition hover:shadow-sm"
                                    style={{
                                      borderColor: granted ? `color-mix(in srgb, ${accent} 35%, var(--border, #e2e8f0))` : 'var(--border, #e2e8f0)',
                                      backgroundColor: granted ? `color-mix(in srgb, ${accent} 6%, var(--card, #fff))` : 'var(--card, #fff)',
                                    }}
                                    title={p.description ?? p.code}
                                  >
                                    <span className="min-w-0">
                                      <span className="block truncate text-xs font-medium" style={{ color: 'var(--foreground)' }}>
                                        {titleize(p.action)}
                                      </span>
                                      <span className="block truncate text-[10px]" style={{ color: 'var(--text-muted)' }}>
                                        {p.code}
                                      </span>
                                    </span>
                                    <span
                                      role="switch"
                                      aria-checked={granted}
                                      className="relative shrink-0 rounded-full transition-colors duration-200"
                                      style={{ backgroundColor: granted ? accent : '#cbd5e1', height: 18, width: 32 }}
                                    >
                                      <span
                                        className="absolute top-[2px] h-3.5 w-3.5 rounded-full bg-white shadow transition-all duration-200"
                                        style={{ left: granted ? 'calc(100% - 16px)' : '2px' }}
                                      />
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        ))}
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {/* ESS Services — not a permission module: it switches the employee
              self-service menu (leave, permission, OD, WFH ...) for this role. */}
          <div
            className={`overflow-hidden rounded-xl border text-left transition-all duration-200 hover:shadow-md ${essExpanded ? 'sm:col-span-2 xl:col-span-3' : ''}`}
            style={{
              borderColor: essEnabled ? 'color-mix(in srgb, #0ea5e9 40%, var(--border, #e2e8f0))' : 'var(--border, #e2e8f0)',
              backgroundColor: 'var(--card, #fff)',
              opacity: essEnabled ? 1 : 0.75,
            }}
          >
            <div
              role="button"
              tabIndex={0}
              onClick={() => setEssExpanded((v) => !v)}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setEssExpanded((v) => !v); } }}
              className="flex cursor-pointer items-center gap-3 p-3.5"
              style={{
                backgroundColor: essEnabled ? 'color-mix(in srgb, #0ea5e9 5%, transparent)' : 'transparent',
                borderLeft: `3px solid ${essEnabled ? '#0ea5e9' : 'transparent'}`,
              }}
            >
              <span
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-colors"
                style={{
                  backgroundColor: essEnabled ? 'color-mix(in srgb, #0ea5e9 14%, transparent)' : '#f1f5f9',
                  color: essEnabled ? '#0ea5e9' : '#94a3b8',
                }}
              >
                <ConciergeBell size={17} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5">
                  <span className="truncate text-sm font-semibold" style={{ color: 'var(--foreground)' }}>Services</span>
                  <span
                    className="shrink-0 rounded-full px-1.5 py-px text-[10px] font-semibold"
                    style={essEnabled ? { backgroundColor: '#dcfce7', color: '#166534' } : { backgroundColor: '#f1f5f9', color: '#64748b' }}
                  >
                    {essEnabled ? 'On' : 'Off'}
                  </span>
                </span>
                <span className="mt-0.5 block truncate text-xs" style={{ color: 'var(--text-muted)' }} title="Employee self-service menu: leave, permission, mis-punch, OD, WFH, comp-off, OT, trainings">
                  {SERVICES_ITEMS.length - essHidden.size}/{SERVICES_ITEMS.length} shown · Leave, Permission, OD, WFH, Comp-Off…
                </span>
              </span>
              <span
                className="text-[10px] transition-transform duration-200"
                style={{ color: 'var(--text-muted)', transform: essExpanded ? 'rotate(180deg)' : 'none' }}
              >
                ▼
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={essEnabled}
                aria-label={`Services ${essEnabled ? 'enabled' : 'disabled'}`}
                onClick={(e) => {
                  e.stopPropagation();
                  setEssEnabled((v) => !v);
                  setDirty(true);
                }}
                className="relative shrink-0 rounded-full transition-colors duration-200"
                style={{ backgroundColor: essEnabled ? '#0ea5e9' : '#cbd5e1', height: 22, width: 40 }}
              >
                <span
                  className="absolute top-[3px] h-4 w-4 rounded-full bg-white shadow transition-all duration-200"
                  style={{ left: essEnabled ? 'calc(100% - 19px)' : '3px' }}
                />
              </button>
            </div>

            {/* Expanded — every Services item gets its own toggle */}
            {essExpanded && (
              <div className="space-y-3 border-t px-4 py-3.5" style={{ borderColor: 'var(--border, #e2e8f0)', backgroundColor: 'color-mix(in srgb, #0ea5e9 3%, transparent)' }}>
                {[...new Set(SERVICES_ITEMS.map((i) => i.group))].map((group) => (
                  <div key={group}>
                    <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider" style={{ color: '#0ea5e9' }}>{group}</p>
                    <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                      {SERVICES_ITEMS.filter((i) => i.group === group).map((item) => {
                        const shown = !essHidden.has(item.href);
                        return (
                          <button
                            key={item.href}
                            type="button"
                            aria-pressed={shown}
                            onClick={() => {
                              setEssHidden((prev) => {
                                const next = new Set(prev);
                                if (next.has(item.href)) next.delete(item.href);
                                else next.add(item.href);
                                return next;
                              });
                              setDirty(true);
                            }}
                            className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left transition hover:shadow-sm"
                            style={{
                              borderColor: shown ? 'color-mix(in srgb, #0ea5e9 35%, var(--border, #e2e8f0))' : 'var(--border, #e2e8f0)',
                              backgroundColor: shown ? 'color-mix(in srgb, #0ea5e9 6%, var(--card, #fff))' : 'var(--card, #fff)',
                            }}
                          >
                            <span className="min-w-0">
                              <span className="block truncate text-xs font-medium" style={{ color: 'var(--foreground)' }}>{item.label}</span>
                              <span className="block truncate text-[10px]" style={{ color: 'var(--text-muted)' }}>{item.href}</span>
                            </span>
                            <span
                              role="switch"
                              aria-checked={shown}
                              className="relative shrink-0 rounded-full transition-colors duration-200"
                              style={{ backgroundColor: shown ? '#0ea5e9' : '#cbd5e1', height: 18, width: 32 }}
                            >
                              <span className="absolute top-[2px] h-3.5 w-3.5 rounded-full bg-white shadow transition-all duration-200" style={{ left: shown ? 'calc(100% - 16px)' : '2px' }} />
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Footer */}
      <div
        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3"
        style={{ borderColor: 'var(--border, #e2e8f0)', backgroundColor: 'color-mix(in srgb, var(--border, #e2e8f0) 20%, transparent)' }}
      >
        <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
          View opens a page; Edit also allows adding, changing and deciding on it. The permissions a page needs are granted with it.
          {' '}{role?.code === 'company-admin'
            ? 'Company Admin always has every page.'
            : !pagesReady
              ? 'Per-page access is not available yet: this database needs migration 20261125180000_role_page_access.'
              : 'Employee records a role can see still follow User Scopes.'}
        </p>
        <button
          onClick={save}
          disabled={loading || saving || !dirty}
          className="shrink-0 rounded-lg px-5 py-2 text-sm font-semibold text-white shadow-sm transition hover:opacity-90 disabled:opacity-50"
          style={{ backgroundColor: 'var(--accent)' }}
        >
          {saving ? 'Saving…' : 'Save Module Access'}
        </button>
      </div>
    </div>
  );
}
