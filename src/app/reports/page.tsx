'use client';

/**
 * Reports home — the /reports landing the Reports module links to.
 *
 * Built straight from the Reports module in layout/navigation.ts (labels,
 * groups and each leaf's `description`) and filtered with the same
 * navAccess rules the sidebar applies, so the menu and this page always list
 * the same reports and a login only sees reports it can open. Read-only; no
 * API of its own beyond the shared /api/auth/me fetch.
 */

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import Icon, { type IconName } from '@/components/layout/NavIcons';
import type { NavGroup, NavLeaf } from '@/components/layout/navigation';
import { navigationFor, canSeeLeaf, type NavViewer } from '@/components/layout/navAccess';
import { fetchCurrentUser, type CurrentUser } from '@/lib/currentUser';
import { Button, CardSkeleton, EmptyState, MasterSearchInput, PageHeader, SectionCard, StatusPillTabs } from '@/components/ui';

const REPORTS_HREF = '/reports';

/** Category glyphs; a group without one falls back to the module's icon. */
const GROUP_ICONS: Record<string, IconName> = {
  Employee: 'employee',
  Attendance: 'attendance',
  Payroll: 'payroll',
  Performance: 'award',
  Statutory: 'compliance',
  Visitor: 'visitor',
  Business: 'trend-up',
  Finance: 'currency',
};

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
  };
}

function matches(item: NavLeaf, group: string, term: string) {
  if (!term) return true;
  return [item.label, item.short, item.description, group].some((s) => s?.toLowerCase().includes(term));
}

function ReportTile({ item }: { item: NavLeaf }) {
  return (
    <Link
      href={item.href}
      className="group flex h-full items-start gap-3 rounded-xl border p-3.5 transition-all duration-150 hover:-translate-y-px hover:bg-[var(--bg-hover)] hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
      style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}
    >
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold leading-snug" style={{ color: 'var(--text-primary)' }}>
          {item.label}
        </span>
        {item.description && (
          <span className="mt-1 block text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
            {item.description}
          </span>
        )}
      </span>
      <Icon
        name="chevron"
        size={16}
        className="mt-0.5 shrink-0 transition-transform duration-150 group-hover:translate-x-0.5"
        style={{ color: 'var(--primary)' }}
      />
    </Link>
  );
}

export default function ReportsHomePage() {
  const [viewer, setViewer] = useState<NavViewer | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');

  useEffect(() => {
    let cancelled = false;
    fetchCurrentUser()
      .then((u) => {
        if (!cancelled) setViewer(u ? toViewer(u) : null);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // The Reports module exactly as this login's sidebar shows it, minus the
  // Overview link back to this page.
  const groups: NavGroup[] = useMemo(() => {
    if (!loaded) return [];
    const mod = navigationFor(viewer).find((m) => m.href === REPORTS_HREF);
    return (mod?.groups ?? [])
      .map((g) => ({ ...g, items: g.items.filter((i) => i.href !== REPORTS_HREF && canSeeLeaf(i, viewer)) }))
      .filter((g) => g.items.length > 0);
  }, [viewer, loaded]);

  const term = query.trim().toLowerCase();
  const searched = useMemo(
    () =>
      groups
        .map((g) => ({ ...g, items: g.items.filter((i) => matches(i, g.label, term)) }))
        .filter((g) => g.items.length > 0),
    [groups, term],
  );

  // A category that drops out (search or access) falls back to All.
  const activeCategory = category !== 'all' && searched.some((g) => g.label === category) ? category : 'all';
  const shown = activeCategory === 'all' ? searched : searched.filter((g) => g.label === activeCategory);
  const total = groups.reduce((n, g) => n + g.items.length, 0);
  const matched = searched.reduce((n, g) => n + g.items.length, 0);

  const pills = [
    { value: 'all', label: 'All', count: matched },
    ...searched.map((g) => ({ value: g.label, label: g.label, count: g.items.length })),
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Reports"
        title="Reports"
        description="Every report you can open, grouped by area. Search by name or by what the report shows."
      />

      {!loaded ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <CardSkeleton key={i} />
          ))}
        </div>
      ) : total === 0 ? (
        <SectionCard>
          <EmptyState
            icon={<Icon name="reports" size={24} />}
            title="No reports available"
            description="Your role doesn't include any report area yet. Ask an administrator for Employee, Workforce or Payroll access."
          />
        </SectionCard>
      ) : (
        <>
          <div className="flex flex-col gap-3 md:flex-row md:items-center">
            <MasterSearchInput
              id="reports-search"
              value={query}
              onChange={setQuery}
              placeholder={`Search ${total} reports`}
              widthClass="w-full md:w-72"
            />
            <div className="min-w-0 flex-1">
              <StatusPillTabs items={pills} value={activeCategory} onChange={setCategory} idPrefix="reports-category" />
            </div>
          </div>

          {shown.length === 0 ? (
            <SectionCard>
              <EmptyState
                icon={<Icon name="search" size={24} />}
                title={`No reports match “${query.trim()}”`}
                description="Try a shorter word, or search for what the report shows — for example “bank”, “OT” or “TDS”."
                action={
                  <Button variant="secondary" size="sm" onClick={() => setQuery('')}>
                    Clear search
                  </Button>
                }
              />
            </SectionCard>
          ) : (
            shown.map((group) => (
              <SectionCard
                key={group.label}
                title={
                  <>
                    <Icon name={GROUP_ICONS[group.label] ?? 'reports'} size={16} style={{ color: 'var(--primary)' }} />
                    {group.label}
                  </>
                }
                count={group.items.length}
              >
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {group.items.map((item) => (
                    <ReportTile key={item.href} item={item} />
                  ))}
                </div>
              </SectionCard>
            ))
          )}
        </>
      )}
    </div>
  );
}
