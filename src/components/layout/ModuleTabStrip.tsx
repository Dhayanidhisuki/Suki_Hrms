'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { navigation, type NavLeaf, type NavTab } from '@/components/layout/navigation';
import { fetchCurrentUser } from '@/lib/currentUser';
import { levelFor, type PageAccess } from '@/lib/pageAccess/catalog';

const isOn = (pathname: string, tab: NavTab) =>
  pathname === tab.href || (!tab.exact && pathname.startsWith(`${tab.href}/`));

/**
 * The combined link (one with `tabs`) that owns this page, if any. The most
 * specific matching tab wins, so /employees/activity belongs to its own tab
 * and never to a shorter /employees one.
 */
function combinedLinkFor(moduleKey: string, pathname: string): { module: string; group: string; leaf: NavLeaf } | null {
  const mod = navigation.find((m) => m.key === moduleKey);
  let best: { module: string; group: string; leaf: NavLeaf; len: number } | null = null;
  for (const group of mod?.groups ?? []) {
    for (const leaf of group.items) {
      for (const tab of leaf.tabs ?? []) {
        if (isOn(pathname, tab) && (!best || tab.href.length > best.len)) {
          best = { module: mod!.label, group: group.label, leaf, len: tab.href.length };
        }
      }
    }
  }
  return best;
}

/**
 * Tab strip for a combined sidebar link (Statutory Rates → PF · ESI · LWF ·
 * Deduction Rates; Promotion & Designation → Promotion · Designation Change ·
 * their letters). Rendered once by a module's segment layout above every
 * page; each tab is a plain link to that page's existing URL, so the pages,
 * their APIs and permissions are untouched. Pages that are their own sidebar
 * link (or not in the menu, like an employee profile) render nothing here.
 */
export default function ModuleTabStrip({ moduleKey }: { moduleKey: string }) {
  const pathname = usePathname() ?? '';
  // Tabs the role's page list closes are left out, as in the sidebar.
  const [access, setAccess] = useState<PageAccess | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetchCurrentUser().then((me) => {
      if (!cancelled) setAccess(me?.pageAccess ?? null);
    });
    return () => { cancelled = true; };
  }, []);
  const hit = combinedLinkFor(moduleKey, pathname);
  if (!hit?.leaf.tabs || hit.leaf.tabsInPage) return null;
  const tabs = access ? hit.leaf.tabs.filter((t) => levelFor(t.href, access) !== 'NONE') : hit.leaf.tabs;

  return (
    // No heading line of its own: each page already shows one ("Employees ·
    // Profile"), and a second one above the tabs read as a doubled header.
    <nav data-tour-auto="module-tabs" aria-label={`${hit.leaf.label} pages`} className="mb-4">
      <div className="flex flex-wrap items-center gap-1 border-b" style={{ borderColor: 'var(--border-main)' }}>
        {tabs.map((tab) => {
          const active = isOn(pathname, tab);
          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={active ? 'page' : undefined}
              className="whitespace-nowrap px-4 py-2 text-sm font-medium transition hover:text-[var(--text-primary)]"
              style={{
                color: active ? 'var(--primary)' : 'var(--text-muted)',
                borderBottom: active ? '2px solid var(--primary)' : '2px solid transparent',
                marginBottom: '-1px',
              }}
            >
              {tab.short ?? tab.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
