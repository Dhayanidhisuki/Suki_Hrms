/**
 * Per-page View / Edit for a role: which pages can be set, and what a set
 * list allows. Pure (navigation data only), shared by the sidebar, the Roles
 * screen and proxy.ts.
 *
 * A role with no list (null) follows its module permissions, as it always
 * has. A list only narrows: the permission codes still apply underneath.
 * Once a role has a list, a page missing from it (added later) is closed.
 */

import { leafHrefs, navigation, type NavLeaf, type NavModule } from '@/components/layout/navigation';

export type PageLevel = 'NONE' | 'VIEW' | 'EDIT';
export type PageAccess = Record<string, PageLevel>;

/** A person's own screens are never set per page; Services has its own switches on the role. */
const OWN_MODULES = new Set(['Superadmin', 'Services', 'Profile', 'Visitors', 'Notifications']);

/** Path only, decoded the way the router decodes it, without doubled or trailing slashes. */
export const cleanPath = (href: string) => {
  let p = href.split(/[?#]/)[0];
  try {
    p = decodeURIComponent(p);
  } catch {
    /* malformed escape: the router refuses it too */
  }
  p = p.replace(/\/{2,}/g, '/').replace(/\/+$/, '');
  return p === '' ? '/' : p;
};

const isOwnPath = (path: string) => path === '/ess' || path.startsWith('/ess/') || path === '/profile' || path.startsWith('/profile/');

export function isManagedModule(mod: NavModule): boolean {
  return !OWN_MODULES.has(mod.label) && !isOwnPath(mod.href);
}

export function isManagedLeaf(leaf: NavLeaf): boolean {
  // hrAlso: HR works this manager screen for everyone, so it is set like any other page.
  return (!leaf.selfService || !!leaf.hrAlso) && !isOwnPath(cleanPath(leaf.href));
}

/** A person's own screens, wherever they live (My Goals, My OT …): never set per page. */
const OWN_PATHS: ReadonlySet<string> = new Set(
  navigation.flatMap((mod) =>
    mod.groups.flatMap((g) => g.items.filter((leaf) => !isManagedModule(mod) || !isManagedLeaf(leaf)).flatMap((leaf) => leafHrefs(leaf).map(cleanPath))),
  ),
);

export interface PageRow {
  path: string;
  label: string;
  /** Combined sidebar link this tab belongs to. */
  parent?: string;
}
export interface PageGroup {
  label: string;
  pages: PageRow[];
}
export interface PageModule {
  id: string;
  label: string;
  groups: PageGroup[];
}

function buildModules(): PageModule[] {
  const seen = new Set<string>();
  const out: PageModule[] = [];
  for (const mod of navigation) {
    if (!isManagedModule(mod)) continue;
    const groups: PageGroup[] = [];
    for (const g of mod.groups) {
      const pages: PageRow[] = [];
      for (const leaf of g.items) {
        if (!isManagedLeaf(leaf)) continue;
        const rows: PageRow[] = leaf.tabs?.length
          ? leaf.tabs.map((t) => ({ path: cleanPath(t.href), label: t.label, parent: leaf.label }))
          : [{ path: cleanPath(leaf.href), label: leaf.label }];
        for (const r of rows) {
          if (seen.has(r.path) || OWN_PATHS.has(r.path)) continue;
          seen.add(r.path);
          pages.push(r);
        }
      }
      if (pages.length) groups.push({ label: g.label, pages });
    }
    if (groups.length) out.push({ id: mod.key ?? mod.label, label: mod.label, groups });
  }
  return out;
}

export const PAGE_MODULES: readonly PageModule[] = buildModules();
export const MANAGED_PATHS: ReadonlySet<string> = new Set(PAGE_MODULES.flatMap((m) => m.groups.flatMap((g) => g.pages.map((p) => p.path))));

const byLength = (a: string, b: string) => b.length - a.length;
const PATHS_LONGEST_FIRST = [...MANAGED_PATHS].filter((p) => p !== '/').sort(byLength);
const OWN_LONGEST_FIRST = [...OWN_PATHS].sort(byLength);
const firstSegment = (p: string) => p.split('/')[1] ?? '';
const MANAGED_SEGMENTS = new Set(PATHS_LONGEST_FIRST.map(firstSegment));
const RANK: Record<PageLevel, number> = { NONE: 0, VIEW: 1, EDIT: 2 };

/** Level of a page path under a list. null = not a page a list controls. */
export function levelFor(path: string, access: PageAccess): PageLevel | null {
  if (path === '*') return null; // the shell around every page
  const p = cleanPath(path);
  if (isOwnPath(p)) return null;
  if (p === '/') return MANAGED_PATHS.has('/') ? (access['/'] ?? 'NONE') : null;
  const holds = (x: string) => p === x || p.startsWith(`${x}/`);
  const owner = PATHS_LONGEST_FIRST.find(holds);
  const own = OWN_LONGEST_FIRST.find(holds);
  if (own && (!owner || own.length >= owner.length)) return null;
  if (owner) return access[owner] ?? 'NONE';
  // A screen of a managed module with no menu link of its own can't be ticked, so it is only as
  // open as the module's most closed page.
  const seg = firstSegment(p);
  if (!MANAGED_SEGMENTS.has(seg)) return null;
  let lowest: PageLevel = 'EDIT';
  for (const x of PATHS_LONGEST_FIRST) {
    if (firstSegment(x) !== seg) continue;
    const l = access[x] ?? 'NONE';
    if (RANK[l] < RANK[lowest]) lowest = l;
  }
  return lowest;
}

/** Drops the sidebar entries a list closes. */
export function applyPageAccess(mods: NavModule[], access: PageAccess | null | undefined): NavModule[] {
  if (!access) return mods;
  const open = (href: string) => levelFor(href, access) !== 'NONE';
  return mods
    .map((mod) => {
      if (!isManagedModule(mod)) return mod;
      const groups = mod.groups
        .map((g) => ({
          ...g,
          items: g.items.flatMap((leaf) => {
            if (!isManagedLeaf(leaf)) return [leaf];
            if (!leaf.tabs?.length) return open(leaf.href) ? [leaf] : [];
            const tabs = leaf.tabs.filter((t) => open(t.href));
            if (tabs.length === 0) return [];
            return [{ ...leaf, tabs, href: tabs.some((t) => t.href === leaf.href) ? leaf.href : tabs[0].href }];
          }),
        }))
        .filter((g) => g.items.length > 0);
      const first = groups[0]?.items[0];
      // A module home that is not itself an open page could redirect to a closed one.
      const homeOpen = MANAGED_PATHS.has(cleanPath(mod.href)) && open(mod.href);
      return { ...mod, groups, href: first && !homeOpen ? leafHrefs(first)[0] : mod.href };
    })
    .filter((mod) => mod.groups.length > 0);
}
