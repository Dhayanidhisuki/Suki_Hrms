'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { REPORTS_MODULE_KEY, reportFolderHref, type NavLeaf, type NavTab } from '@/components/layout/navigation';
import { canSeeLeaf, navigationFor, type NavViewer } from '@/components/layout/navAccess';
import { fetchCurrentUser, type CurrentUser } from '@/lib/currentUser';
import Icon from '@/components/layout/NavIcons';

const isOn = (pathname: string, tab: NavTab) => pathname === tab.href || (!tab.exact && pathname.startsWith(`${tab.href}/`));

/** Same mapping the sidebar makes from /api/auth/me. */
function toViewer(u: CurrentUser): NavViewer {
  return {
    isSuperAdmin: u.isSuperAdmin,
    hasAdminAccess: u.hasAdminAccess,
    hasHrAccess: !!u.hasHrAccess,
    roleCode: u.roleCode,
    essServicesEnabled: u.essServicesEnabled !== false,
    essServicesHidden: u.essServicesHidden ?? [],
    isManager: !!u.isManager,
    isReportingManagerRole: !!u.isReportingManagerRole,
    isInterviewer: !!u.isInterviewer,
    disabledModules: u.disabledModules ?? [],
    permissionModules: u.permissionModules ?? [],
    hrmsAttendancePunchEnabled: !!u.hrmsAttendancePunchEnabled,
    pageAccess: u.pageAccess ?? null,
  };
}

/**
 * Buttons above a combined report (a Reports menu entry with `tabs`, e.g.
 * Payroll > OT Report → OT · Justification · OT & Incentive Register). Each
 * button is a plain link to that report's existing page, so the pages, their
 * APIs and permissions are untouched.
 *
 * Unlike ModuleTabStrip this reads the menu the signed-in login actually gets:
 * an employee opening "My OT" (the same OT page, from ESS) has no Reports
 * module, so no buttons to reports they cannot open are shown.
 */
export default function ReportTabStrip() {
  const pathname = usePathname() ?? '';
  const [viewer, setViewer] = useState<NavViewer | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchCurrentUser()
      .then((u) => {
        if (!cancelled && u) setViewer(toViewer(u));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  if (!viewer) return null;
  const mod = navigationFor(viewer).find((m) => m.key === REPORTS_MODULE_KEY);
  if (!mod) return null;

  let hit: { group: string; leaf: NavLeaf; len: number } | null = null;
  for (const group of mod.groups) {
    for (const leaf of group.items) {
      if (!canSeeLeaf(leaf, viewer)) continue;
      for (const tab of leaf.tabs ?? []) {
        if (isOn(pathname, tab) && (!hit || tab.href.length > hit.len)) hit = { group: group.label, leaf, len: tab.href.length };
      }
    }
  }
  if (!hit?.leaf.tabs || hit.leaf.tabs.length < 2) return null;

  return (
    <nav aria-label={`${hit.leaf.label} views`} className="mb-4 flex flex-wrap items-center gap-2 print:hidden">
      <Link
        href={reportFolderHref(hit.group)}
        className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
        style={{ color: 'var(--text-secondary)' }}
        title={`Back to ${hit.group} reports`}
      >
        <Icon name="reports" size={14} />
        {hit.group}
      </Link>
      <span aria-hidden className="text-xs" style={{ color: 'var(--text-muted)' }}>/</span>
      {hit.leaf.tabs.map((tab) => {
        const active = isOn(pathname, tab);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? 'page' : undefined}
            className="whitespace-nowrap rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
            style={
              active
                ? { backgroundColor: 'var(--primary)', borderColor: 'var(--primary)', color: '#fff' }
                : { backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-main)', color: 'var(--text-secondary)' }
            }
          >
            {tab.short ?? tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
