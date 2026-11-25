/**
 * Administration > Role Permissions — what each role has today, read-only.
 * Every sidebar module is listed (expand the arrow for its pages) with, per
 * page, whether it shows in the role's menu and which actions the role's
 * permission codes grant on it.
 *
 * Menu visibility is computed with the rail's own rules (layout/navAccess),
 * so this page cannot drift from what the sidebar really shows. Grants are
 * still changed on Roles; this page only reports them.
 */

'use client';

import { Fragment, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Button, EmptyState, PageHeader, SectionCard, StatusBadge, TableSkeleton, useToast } from '@/components/ui';
import Icon from '@/components/layout/NavIcons';
import { navigation, type NavLeaf, type NavModule } from '@/components/layout/navigation';
import { canSeeLeaf, navigationFor, type NavViewer } from '@/components/layout/navAccess';
import { fetchCurrentUser } from '@/lib/currentUser';
import { looksLikeReportingManager } from '@/lib/dashboardRoleMatch';
import { APPROVAL_FLOWS, approvalPageFor, essPagesFor } from '@/lib/approvalFlows';
import { permissionAreaFor, type PermissionArea } from './pageAreas';
import type { PageAccess } from '@/lib/pageAccess/catalog';
import { levelFor } from '@/lib/pageAccess/catalog';

interface Role {
  id: number;
  code: string;
  name: string;
  isActive: boolean;
  essServicesEnabled?: boolean;
  essServicesHidden?: string | null;
  _count: { rolePermissions: number };
}

interface Permission {
  id: number;
  code: string;
  module: string;
  submodule: string | null;
  action: string;
  isActive?: boolean;
  description: string | null;
}

interface Company {
  disabledModules: string[];
  hrmsAttendancePunchEnabled: boolean;
  /** Approval flow code → LIVE / HOLD (Masters › Approval Chain); null if it couldn't be read. */
  flowStatuses: Record<string, string> | null;
}

const MAIN_ACTIONS = ['view', 'create', 'edit', 'delete', 'approve'] as const;

/**
 * Shown = always in this role's menu; manager / interviewer / approver = only
 * for a person who also manages a team / was assigned an interview / is that
 * approval flow's approver; hold = its approval flow is on Hold, so nobody sees it.
 */
type MenuState = 'shown' | 'manager' | 'interviewer' | 'approver' | 'hold' | 'hidden';

const MENU_BADGE: Record<MenuState, { tone: 'success' | 'info' | 'warning' | 'neutral'; label: string; title: string }> = {
  shown: { tone: 'success', label: 'Shown', title: 'In the sidebar for this role' },
  manager: { tone: 'info', label: 'If manager', title: 'Only for a person in this role who manages at least one employee' },
  interviewer: { tone: 'info', label: 'If interviewer', title: 'Only for a person in this role who has been assigned an interview' },
  approver: { tone: 'info', label: 'If approver', title: 'Only for an approver of this flow (Masters › Approval Chain) — Company Admin always sees it' },
  hold: { tone: 'warning', label: 'On hold', title: 'Hidden for everyone — its approval flow is on Hold in Masters › Approval Chain' },
  hidden: { tone: 'neutral', label: 'Hidden', title: 'Not in the sidebar for this role' },
};

/** The two Dashboard modules share a label; the HR one carries a catalog key. */
const moduleId = (mod: NavModule) => mod.key ?? mod.label;

const titleize = (s: string) => s.replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

const areaLabel = (area: PermissionArea) => (area.submodule ? `${area.module}.${area.submodule}` : area.module);

/** `${moduleId}|${href}` for every leaf the viewer's rail shows. */
function visibleLeaves(viewer: NavViewer): Set<string> {
  const out = new Set<string>();
  for (const mod of navigationFor(viewer)) {
    for (const group of mod.groups) {
      for (const leaf of group.items) {
        if (canSeeLeaf(leaf, viewer)) out.add(`${moduleId(mod)}|${leaf.href}`);
      }
    }
  }
  return out;
}

function parseHidden(raw: string | null | undefined): string[] {
  try {
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function GrantCell({ perm, granted }: { perm: Permission | undefined; granted: boolean }) {
  if (!perm) {
    return <span style={{ color: 'var(--text-muted)' }} title="This page has no such action">—</span>;
  }
  return (
    <span
      className="inline-flex h-6 w-6 items-center justify-center rounded-md"
      style={granted ? { backgroundColor: 'var(--color-success-bg)', color: 'var(--color-success)' } : { backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' }}
      title={`${perm.code} — ${granted ? 'granted' : 'not granted'}`}
      aria-label={`${perm.code} ${granted ? 'granted' : 'not granted'}`}
    >
      <Icon name={granted ? 'check' : 'close'} size={granted ? 15 : 13} strokeWidth={granted ? 2.4 : 2} />
    </span>
  );
}

export default function RolePermissionsPage() {
  const toast = useToast();
  const [roles, setRoles] = useState<Role[]>([]);
  const [catalog, setCatalog] = useState<Permission[]>([]);
  const [company, setCompany] = useState<Company>({ disabledModules: [], hrmsAttendancePunchEnabled: false, flowStatuses: null });
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  // Granted ids, tagged with the role they belong to so a role switch shows
  // the skeleton until that role's own grants arrive.
  const [grantsOf, setGrantsOf] = useState<{ roleId: number; ids: Set<number>; pages: PageAccess | null } | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      fetch('/api/admin/roles?limit=500'),
      fetch('/api/admin/permissions'),
      fetchCurrentUser(),
      // Optional: without masters.definition.view the Hold column just isn't applied.
      fetch('/api/masters/approval-chain/status').then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ])
      .then(async ([rolesRes, permsRes, me, flows]) => {
        if (!rolesRes.ok || !permsRes.ok) throw new Error('Failed to load roles and permissions');
        const roleRows: Role[] = (await rolesRes.json()).data ?? [];
        const perms: Permission[] = await permsRes.json();
        if (cancelled) return;
        const sorted = [...roleRows].sort((a, b) => a.id - b.id);
        setRoles(sorted);
        setCatalog(perms.filter((p) => p.isActive !== false));
        setCompany({
          disabledModules: me?.disabledModules ?? [],
          hrmsAttendancePunchEnabled: !!me?.hrmsAttendancePunchEnabled,
          flowStatuses: flows?.statuses ?? null,
        });
        setSelectedId((cur) => cur ?? sorted[0]?.id ?? null);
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
  }, [toast]);

  useEffect(() => {
    if (selectedId === null) return;
    let cancelled = false;
    Promise.all([fetch(`/api/admin/roles/${selectedId}/permissions`), fetch(`/api/admin/roles/${selectedId}/page-access`)])
      .then(async ([res, pagesRes]) => {
        if (!res.ok || !pagesRes.ok) throw new Error('Failed to load this role’s permissions');
        const ids: number[] = await res.json();
        const { pages } = (await pagesRes.json()) as { pages: PageAccess | null };
        if (!cancelled) setGrantsOf({ roleId: selectedId, ids: new Set(ids), pages });
      })
      .catch((err) => {
        if (!cancelled) toast.error(err instanceof Error ? err.message : 'Failed to load');
      });
    return () => {
      cancelled = true;
    };
  }, [selectedId, toast]);

  const role = roles.find((r) => r.id === selectedId) ?? null;
  const granted = grantsOf && grantsOf.roleId === selectedId ? grantsOf.ids : null;
  const pageAccess = grantsOf && grantsOf.roleId === selectedId && role?.code !== 'company-admin' ? grantsOf.pages : null;

  // A grant only applies while both the permission and the role are active —
  // the same rule hasPermission() applies server-side.
  const effective = useMemo(() => {
    if (!granted || !role?.isActive) return new Set<number>();
    return new Set(catalog.filter((p) => granted.has(p.id)).map((p) => p.id));
  }, [granted, role, catalog]);

  const menu = useMemo(() => {
    if (!role || !granted) return null;
    const permissionModules = [...new Set(catalog.filter((p) => effective.has(p.id)).map((p) => p.module))];
    const viewer: NavViewer = {
      isSuperAdmin: false,
      hasAdminAccess: permissionModules.includes('admin'),
      hasHrAccess: effective.size > 0,
      roleCode: role.code,
      essServicesEnabled: role.essServicesEnabled !== false,
      essServicesHidden: parseHidden(role.essServicesHidden),
      isManager: false,
      isReportingManagerRole: looksLikeReportingManager(role),
      isInterviewer: false,
      disabledModules: company.disabledModules,
      permissionModules,
      hrmsAttendancePunchEnabled: company.hrmsAttendancePunchEnabled,
      pageAccess,
    };
    return {
      base: visibleLeaves(viewer),
      asManager: visibleLeaves({ ...viewer, isManager: true }),
      asInterviewer: visibleLeaves({ ...viewer, isInterviewer: true }),
    };
  }, [role, granted, effective, catalog, company, pageAccess]);

  // Masters › Approval Chain, as the sidebar applies it (lib/approvalFlowAccess
  // hiddenPathsFor): an ESS page is hidden while its flow is on Hold; an
  // approval page is hidden unless a Live flow behind it lets the person in —
  // Company Admin always, anyone else only as that flow's approver.
  const flowGate = useMemo(() => {
    if (!company.flowStatuses) return null;
    const holdEss = new Set<string>();
    const approvalLive = new Map<string, boolean>();
    for (const f of APPROVAL_FLOWS) {
      const live = company.flowStatuses[f.code] !== 'HOLD';
      if (!live) for (const p of essPagesFor(f.code)) holdEss.add(p);
      const page = approvalPageFor(f.code);
      if (page) approvalLive.set(page, (approvalLive.get(page) ?? false) || live);
    }
    return { holdEss, approvalLive };
  }, [company.flowStatuses]);

  const menuState = (mod: NavModule, leaf: NavLeaf): MenuState => {
    const key = `${moduleId(mod)}|${leaf.href}`;
    if (!menu) return 'hidden';
    const state: MenuState = menu.base.has(key)
      ? 'shown'
      : menu.asManager.has(key)
        ? 'manager'
        : menu.asInterviewer.has(key)
          ? 'interviewer'
          : 'hidden';
    if (state === 'hidden' || !flowGate) return state;
    if (flowGate.holdEss.has(leaf.href)) return 'hold';
    const live = flowGate.approvalLive.get(leaf.href);
    if (live === false) return 'hold';
    if (live === true && role?.code !== 'company-admin') return 'approver';
    return state;
  };

  const areaPerms = (area: PermissionArea | null) =>
    area ? catalog.filter((p) => p.module === area.module && (p.submodule ?? null) === area.submodule) : [];

  const modules = useMemo(() => navigation.filter((m) => m.label !== 'Superadmin'), []);
  const allExpanded = expanded.size === modules.length;

  const toggle = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const headCell = 'px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wider';

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Administration · User & Access"
        title="Role Permissions"
        description="Every module and page, with what each role can see and do today. Read-only — grants are changed on Roles."
        actions={
          <Link href="/admin/roles" className="text-sm font-medium" style={{ color: 'var(--primary)' }}>
            Change grants on Roles →
          </Link>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[260px_minmax(0,1fr)]">
        <SectionCard title="Select Role" count={roles.length} flush>
          {loading ? (
            <div className="p-4"><TableSkeleton rows={5} /></div>
          ) : roles.length === 0 ? (
            <EmptyState compact title="No roles" description="Create a role on the Roles page first." />
          ) : (
            <ul className="p-2">
              {roles.map((r) => {
                const active = r.id === selectedId;
                return (
                  <li key={r.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedId(r.id)}
                      aria-pressed={active}
                      className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
                      style={active ? { backgroundColor: 'var(--primary-light)' } : undefined}
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold" style={{ color: active ? 'var(--primary)' : 'var(--text-primary)' }}>
                          {r.name}
                        </span>
                        <span className="block truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>{r.code}</span>
                      </span>
                      {r.isActive ? (
                        <StatusBadge tone={r._count.rolePermissions > 0 ? 'accent' : 'neutral'} title="Permission codes granted">
                          {r._count.rolePermissions > 0 ? r._count.rolePermissions : 'ESS'}
                        </StatusBadge>
                      ) : (
                        <StatusBadge tone="danger">Inactive</StatusBadge>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </SectionCard>

        <SectionCard
          title={role ? `${role.name} — Permissions` : 'Permissions'}
          description={
            role
              ? effective.size === 0
                ? 'No permission codes — an employee (self-service) login. HR modules stay hidden.'
                : `${effective.size} of ${catalog.length} permission codes granted.`
              : undefined
          }
          actions={
            <Button variant="ghost" size="sm" onClick={() => setExpanded(allExpanded ? new Set() : new Set(modules.map(moduleId)))}>
              {allExpanded ? 'Collapse all' : 'Expand all'}
            </Button>
          }
          flush
        >
          {role && !role.isActive && (
            <p className="border-b px-4 py-2.5 text-xs" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--color-warning-bg)', color: 'var(--color-warning-text, var(--color-warning))' }}>
              This role is inactive, so none of its grants apply — it is shown as having no access.
            </p>
          )}
          {loading || (role && !granted) ? (
            <div className="p-4"><TableSkeleton rows={10} /></div>
          ) : !role ? (
            <EmptyState compact title="Select a role" description="Pick a role on the left to see its menu and permissions." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[920px] text-sm">
                <thead>
                  <tr className="border-b" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}>
                    <th className={`${headCell} text-left`}>Module / Page</th>
                    <th className={`${headCell} text-left`}>Menu</th>
                    {MAIN_ACTIONS.map((a) => (
                      <th key={a} className={`${headCell} text-center`}>{a}</th>
                    ))}
                    <th className={`${headCell} text-left`}>Other</th>
                  </tr>
                </thead>
                <tbody>
                  {modules.map((mod) => {
                    const id = moduleId(mod);
                    const open = expanded.has(id);
                    // A combined sidebar link (`tabs`) is listed as each of its pages, so
                    // no page drops out of view; each takes the link's menu state.
                    const leaves = mod.groups.flatMap((g) =>
                      g.items.flatMap((leaf) =>
                        leaf.tabs?.length
                          ? leaf.tabs.map((t) => ({ group: g.label, leaf, label: t.label, href: t.href, tabOf: leaf.label }))
                          : [{ group: g.label, leaf, label: leaf.label, href: leaf.href, tabOf: null as string | null }]
                      )
                    );
                    const states = leaves.map(({ leaf }) => menuState(mod, leaf));
                    const shown = states.filter((s) => s === 'shown').length;
                    const modPerms = [...new Map(leaves.flatMap(({ href }) => areaPerms(permissionAreaFor(href))).map((p) => [p.id, p])).values()];
                    const modGranted = modPerms.filter((p) => effective.has(p.id)).length;
                    const isEss = mod.href.startsWith('/ess') || mod.href === '/notifications';
                    return (
                      <Fragment key={id}>
                        <tr
                          className="cursor-pointer border-b transition-colors hover:bg-[var(--bg-hover)]"
                          style={{ borderColor: 'var(--border-main)', backgroundColor: open ? 'var(--bg-subtle)' : undefined }}
                          onClick={() => toggle(id)}
                        >
                          <td className="px-3 py-2.5">
                            <button
                              type="button"
                              aria-expanded={open}
                              aria-label={`${open ? 'Collapse' : 'Expand'} ${mod.label}`}
                              onClick={(e) => { e.stopPropagation(); toggle(id); }}
                              className="flex items-center gap-2 text-left"
                            >
                              <Icon name="chevron" size={15} className="shrink-0 transition-transform duration-150" style={{ color: 'var(--text-muted)', transform: open ? 'rotate(90deg)' : 'none' }} />
                              <Icon name={mod.icon} size={16} className="shrink-0" style={{ color: 'var(--primary)' }} />
                              <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>{mod.label}</span>
                              {isEss && <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>· self-service</span>}
                              <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{leaves.length} pages</span>
                            </button>
                          </td>
                          <td className="px-3 py-2.5">
                            {shown === 0 ? (
                              <StatusBadge tone="neutral">Hidden</StatusBadge>
                            ) : (
                              <StatusBadge tone={shown === leaves.length ? 'success' : 'warning'}>
                                {shown === leaves.length ? 'All shown' : `${shown} of ${leaves.length}`}
                              </StatusBadge>
                            )}
                          </td>
                          <td colSpan={MAIN_ACTIONS.length + 1} className="px-3 py-2.5 text-xs" style={{ color: 'var(--text-muted)' }}>
                            {modPerms.length === 0 ? 'No permission codes — menu rule only' : `${modGranted} of ${modPerms.length} permission codes granted`}
                          </td>
                        </tr>
                        {open &&
                          leaves.map(({ group, label, href, tabOf }, i) => {
                            const area = permissionAreaFor(href);
                            const perms = areaPerms(area);
                            const others = perms.filter((p) => !(MAIN_ACTIONS as readonly string[]).includes(p.action));
                            const state = states[i];
                            const badge = MENU_BADGE[state];
                            const newGroup = i === 0 || leaves[i - 1].group !== group;
                            return (
                              <Fragment key={`${id}|${href}|${label}`}>
                                {newGroup && (
                                  <tr style={{ backgroundColor: 'var(--bg-card)' }}>
                                    <td colSpan={MAIN_ACTIONS.length + 3} className="px-3 pb-1 pt-3 pl-12 text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--primary)' }}>
                                      {group}
                                    </td>
                                  </tr>
                                )}
                                <tr className="border-b" style={{ borderColor: 'var(--border-main)' }}>
                                  <td className="py-2 pl-12 pr-3">
                                    <span className="block" style={{ color: 'var(--text-primary)' }}>
                                      {label}
                                      {tabOf && <span className="ml-1.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>· tab in {tabOf}</span>}
                                    </span>
                                    <span className="block font-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>
                                      {href}{area ? ` · ${areaLabel(area)}` : ''}
                                    </span>
                                  </td>
                                  <td className="px-3 py-2">
                                    <StatusBadge tone={badge.tone} title={badge.title}>{badge.label}</StatusBadge>
                                    {pageAccess && levelFor(href, pageAccess) === 'VIEW' && (
                                      <StatusBadge tone="warning" title="Set to View on Roles: can open, cannot change">View only</StatusBadge>
                                    )}
                                    {pageAccess && levelFor(href, pageAccess) === 'NONE' && state !== 'hidden' && (
                                      <StatusBadge tone="neutral" title="Closed on Roles for this role">Closed</StatusBadge>
                                    )}
                                  </td>
                                  {perms.length === 0 ? (
                                    <td colSpan={MAIN_ACTIONS.length + 1} className="px-3 py-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                                      Menu only — no permission code guards this page yet
                                    </td>
                                  ) : (
                                    <>
                                      {MAIN_ACTIONS.map((a) => {
                                        const perm = perms.find((p) => p.action === a);
                                        return (
                                          <td key={a} className="px-3 py-2 text-center">
                                            <GrantCell perm={perm} granted={!!perm && effective.has(perm.id)} />
                                          </td>
                                        );
                                      })}
                                      <td className="px-3 py-2">
                                        <div className="flex flex-wrap gap-1">
                                          {others.length === 0 ? (
                                            <span style={{ color: 'var(--text-muted)' }}>—</span>
                                          ) : (
                                            others.map((p) => (
                                              <StatusBadge key={p.id} tone={effective.has(p.id) ? 'success' : 'neutral'} title={`${p.code} — ${effective.has(p.id) ? 'granted' : 'not granted'}`}>
                                                {titleize(p.action)}
                                              </StatusBadge>
                                            ))
                                          )}
                                        </div>
                                      </td>
                                    </>
                                  )}
                                </tr>
                              </Fragment>
                            );
                          })}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>
      </div>

      <SectionCard title="How to read this">
        <ul className="space-y-1.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
          <li><strong>Menu</strong> — whether the page shows in this role&rsquo;s sidebar, using the sidebar&rsquo;s own rules. &ldquo;If manager&rdquo; / &ldquo;If interviewer&rdquo; pages appear only for a person who also manages a team or was assigned an interview.</li>
          <li><strong>View … Approve, Other</strong> — the permission codes for the page&rsquo;s area (shown under the page path). A tick is granted, a cross is not, a dash means the page has no such action.</li>
          <li><strong>Menu only</strong> — no permission code guards the page today; anyone whose menu shows it can use it.</li>
          <li>Pages sharing an area share their codes — granting <span className="font-mono">workforce.attendance.edit</span> covers every attendance page at once.</li>
          <li><strong>On hold</strong> — Masters &rsaquo; Approval Chain has the page&rsquo;s flow on Hold, so nobody sees it. <strong>If approver</strong> — while Live, an approval page shows only to that flow&rsquo;s approvers (and Company Admin).</li>
        </ul>
      </SectionCard>
    </div>
  );
}
