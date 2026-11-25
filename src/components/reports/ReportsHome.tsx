'use client';

/**
 * Reports home — the /reports landing the Reports module links to.
 *
 * Built straight from the Reports module in layout/navigation.ts (labels,
 * groups and each leaf's `description`) and filtered with the same
 * navAccess rules the sidebar applies, so the menu and this page always list
 * the same reports and a login only sees reports it can open.
 *
 * Layout (2026-11-14 redesign, after the Stitch "Reports hub" mock):
 *  - KPI row with real figures only: reports available, latest payroll
 *    month and whether it is final, statutory filing gaps (PF without UAN,
 *    ESI without IP number) and the viewer's favourites.
 *  - Quick access: the viewer's starred reports (or three common ones).
 *  - Toolbar: category pills incl. Favourites, search, cards / list view.
 *  - One section per report area.
 * Favourites, last-opened times and the view choice are per-browser
 * conveniences (localStorage); everything else is read-only.
 */

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import Icon, { type IconName } from '@/components/layout/NavIcons';
import type { NavGroup, NavLeaf } from '@/components/layout/navigation';
import { navigationFor, canSeeLeaf, type NavViewer } from '@/components/layout/navAccess';
import { fetchCurrentUser, type CurrentUser } from '@/lib/currentUser';
import { Button, CardSkeleton, EmptyState, KPICard, KPIGrid, MasterSearchInput, PageHeader, SectionCard, StatusBadge, StatusPillTabs } from '@/components/ui';
import { exportCsv } from '@/lib/exportCsv';

const REPORTS_HREF = '/reports';
const FAV_KEY = 'reports:favourites';
const RECENT_KEY = 'reports:recent';
const VIEW_KEY = 'reports:view';
const FAV_TAB = '__favourites';
/** Shown in Quick access until the viewer stars reports of their own. */
const DEFAULT_SPOTLIGHT = ['/reports/payroll/salary-statement', '/reports/payroll/bank-letters', '/reports/attendance-summary'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const FINAL = ['APPROVED', 'LOCKED', 'POSTED'];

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

/** One line under each area heading, so the area reads as the parent level. */
const GROUP_BLURB: Record<string, string> = {
  Employee: 'People records — directory, KYC, birthdays and headcount',
  Attendance: 'Days worked, leave, comp-off and overtime',
  Payroll: 'Monthly salary, payslips, bank letters and payroll checks',
  Performance: 'Goal-setting coverage by cycle',
  Statutory: 'PF, ESI, PT and LWF registers and filing files',
  Visitor: 'Gate passes and visitor movement',
  Business: 'Attrition, increments, budget and bonus',
  Finance: 'Accounting, cost, bank and tax views',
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
    pageAccess: u.pageAccess ?? null,
  };
}

function matches(item: NavLeaf, group: string, term: string) {
  if (!term) return true;
  // A combined report is found by any of the reports inside it too.
  const inside = (item.tabs ?? []).flatMap((t) => [t.label, t.short]);
  return [item.label, item.short, item.description, group, ...inside].some((s) => s?.toLowerCase().includes(term));
}

// ── Per-browser conveniences (never required for the page to work) ────────
function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function writeJson(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* private mode / blocked storage — the page still works */
  }
}

function lastOpenedLabel(ts?: number) {
  if (!ts) return 'Not opened yet';
  const mins = Math.round((Date.now() - ts) / 60000);
  if (mins < 1) return 'Opened just now';
  if (mins < 60) return `Opened ${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `Opened ${hrs} h ago`;
  return `Opened ${new Date(ts).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}`;
}

interface PayrollRunLite { id: number; year: number; month: number; status: string }
interface Insights {
  latest: PayrollRunLite | null;
  latestFinal: PayrollRunLite | null;
  pfGaps: number | null;
  esiGaps: number | null;
}

// ── Pieces ─────────────────────────────────────────────────────────────────
function StarButton({ on, onToggle, label }: { on: boolean; onToggle: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onToggle();
      }}
      aria-pressed={on}
      aria-label={on ? `Remove ${label} from favourites` : `Add ${label} to favourites`}
      title={on ? 'Remove from favourites' : 'Add to favourites'}
      className="shrink-0 rounded-md p-1 transition-colors hover:bg-[var(--bg-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
    >
      <Icon
        name="star"
        size={16}
        style={{ color: on ? 'var(--color-warning)' : 'var(--text-muted)', fill: on ? 'var(--color-warning)' : 'none' }}
      />
    </button>
  );
}

function IconChip({ name, size = 'md' }: { name: IconName; size?: 'md' | 'lg' }) {
  const box = size === 'lg' ? 'h-11 w-11 rounded-xl' : 'h-9 w-9 rounded-lg';
  return (
    <span
      className={`flex shrink-0 items-center justify-center ${box}`}
      style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}
    >
      <Icon name={name} size={size === 'lg' ? 20 : 17} />
    </span>
  );
}

function SpotlightCard({
  item, group, fav, lastOpened, onToggleFav, onOpen,
}: {
  item: NavLeaf; group: string; fav: boolean; lastOpened?: number; onToggleFav: () => void; onOpen: () => void;
}) {
  return (
    <div
      className="flex h-full flex-col rounded-xl border p-4 transition-all duration-150 hover:-translate-y-px hover:shadow-sm"
      style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}
    >
      <div className="flex items-start gap-3">
        <IconChip name={GROUP_ICONS[group] ?? 'reports'} size="lg" />
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold leading-snug" style={{ color: 'var(--text-primary)' }}>{item.label}</div>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            <StatusBadge tone="accent" size="xs">{group}</StatusBadge>
            {fav && <StatusBadge tone="warning" size="xs">Favourite</StatusBadge>}
          </div>
        </div>
        <StarButton on={fav} onToggle={onToggleFav} label={item.label} />
      </div>
      {item.description && (
        <p className="mt-3 line-clamp-2 text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>{item.description}</p>
      )}
      <div className="mt-auto flex items-center justify-between gap-3 border-t pt-3" style={{ borderColor: 'var(--border-light, var(--border-main))', marginTop: '0.875rem' }}>
        <span className="flex items-center gap-1.5 text-xs" style={{ color: 'var(--text-muted)' }}>
          <Icon name="clock" size={13} />
          {lastOpenedLabel(lastOpened)}
        </span>
        <Link
          href={item.href}
          onClick={onOpen}
          className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-white transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] focus-visible:ring-offset-2"
          style={{ backgroundColor: 'var(--primary)' }}
        >
          Open report
          <Icon name="chevron" size={14} />
        </Link>
      </div>
    </div>
  );
}

function ReportTile({ item, fav, onToggleFav, onOpen }: { item: NavLeaf; fav: boolean; onToggleFav: () => void; onOpen: () => void }) {
  return (
    <Link
      href={item.href}
      onClick={onOpen}
      className="group flex h-full min-h-[96px] flex-col rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] p-4 transition-all duration-150 hover:-translate-y-px hover:border-[var(--primary)] hover:bg-[var(--primary-light)] hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
    >
      {/* Title row: name on the left, actions pinned top-right on every tile */}
      <span className="flex items-start gap-2">
        <span
          className="min-w-0 flex-1 text-sm font-semibold leading-snug text-[var(--text-primary)] transition-colors group-hover:text-[var(--primary)]"
        >
          {item.label}
        </span>
        <span className="-mr-1 -mt-1 flex shrink-0 items-center">
          <StarButton on={fav} onToggle={onToggleFav} label={item.label} />
          <span className="flex h-7 w-6 items-center justify-center">
            <Icon
              name="chevron"
              size={16}
              className="transition-transform duration-150 group-hover:translate-x-0.5"
              style={{ color: 'var(--primary)' }}
            />
          </span>
        </span>
      </span>
      {item.description && (
        <span className="mt-1.5 line-clamp-2 text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
          {item.description}
        </span>
      )}
      {/* A combined report: the views it opens with, as on its button strip. */}
      {item.tabs && item.tabs.length > 1 && (
        <span className="mt-2.5 flex flex-wrap gap-1.5">
          {item.tabs.map((t) => (
            <span
              key={t.href}
              className="rounded-full border px-2 py-0.5 text-[11px] font-medium"
              style={{ borderColor: 'var(--border-main)', color: 'var(--text-secondary)', backgroundColor: 'var(--bg-card)' }}
            >
              {t.short ?? t.label}
            </span>
          ))}
        </span>
      )}
    </Link>
  );
}

function ReportRow({ item, fav, lastOpened, onToggleFav, onOpen }: { item: NavLeaf; fav: boolean; lastOpened?: number; onToggleFav: () => void; onOpen: () => void }) {
  return (
    <Link
      href={item.href}
      onClick={onOpen}
      className="group flex items-center gap-3 px-3 py-2.5 transition-colors hover:bg-[var(--bg-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--primary)]"
    >
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{item.label}</span>
        {item.description && (
          <span className="block truncate text-xs" style={{ color: 'var(--text-muted)' }}>{item.description}</span>
        )}
      </span>
      <span className="hidden shrink-0 text-xs sm:block" style={{ color: 'var(--text-muted)' }}>{lastOpenedLabel(lastOpened)}</span>
      <StarButton on={fav} onToggle={onToggleFav} label={item.label} />
      <Icon name="chevron" size={16} className="shrink-0 transition-transform group-hover:translate-x-0.5" style={{ color: 'var(--primary)' }} />
    </Link>
  );
}

// ── Page ───────────────────────────────────────────────────────────────────
/**
 * `folder` (a Reports group label, e.g. "Payroll") turns the home into that
 * area's folder page: only its reports, no KPI row, quick access or category
 * pills. The sidebar's folder links open these (src/app/reports/<folder>).
 */
export default function ReportsHome({ folder }: { folder?: string }) {
  const [viewer, setViewer] = useState<NavViewer | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [favs, setFavs] = useState<string[]>([]);
  const [recent, setRecent] = useState<Record<string, number>>({});
  const [view, setView] = useState<'cards' | 'list'>('cards');
  const [insights, setInsights] = useState<Insights | null>(null);

  const router = useRouter();

  // localStorage only exists in the browser — read it after mount, deferred out
  // of the effect's synchronous pass (react-hooks/set-state-in-effect).
  useEffect(() => {
    queueMicrotask(() => {
      setFavs(readJson<string[]>(FAV_KEY, []));
      setRecent(readJson<Record<string, number>>(RECENT_KEY, {}));
      setView(readJson<'cards' | 'list'>(VIEW_KEY, 'cards') === 'list' ? 'list' : 'cards');
    });
  }, []);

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

  // Payroll + statutory figures for the KPI row. A login without payroll
  // access gets a 403 here and those two cards are simply left out.
  useEffect(() => {
    if (folder) return; // the KPI row is on the All Reports home only
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/payroll/runs');
        if (!res.ok) return;
        const j = await res.json();
        const runs: PayrollRunLite[] = (j.data ?? j ?? []).slice().sort((a: PayrollRunLite, b: PayrollRunLite) => b.year * 12 + b.month - (a.year * 12 + a.month));
        const latest = runs[0] ?? null;
        const latestFinal = runs.find((r) => FINAL.includes(r.status)) ?? null;
        let pfGaps: number | null = null;
        let esiGaps: number | null = null;
        if (latestFinal) {
          const [pf, esi] = await Promise.all(
            ['pf', 'esi'].map((t) => fetch(`/api/reports/statutory/${t}?runId=${latestFinal.id}`).then((r) => (r.ok ? r.json() : null)).catch(() => null)),
          );
          pfGaps = pf ? pf.filingGaps?.employees?.length ?? 0 : null;
          esiGaps = esi ? esi.filingGaps?.employees?.length ?? 0 : null;
        }
        if (!cancelled) setInsights({ latest, latestFinal, pfGaps, esiGaps });
      } catch {
        /* figures are optional */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [folder]);

  const toggleFav = useCallback((href: string) => {
    setFavs((prev) => {
      const next = prev.includes(href) ? prev.filter((h) => h !== href) : [...prev, href];
      writeJson(FAV_KEY, next);
      return next;
    });
  }, []);
  const markOpened = useCallback((href: string) => {
    setRecent((prev) => {
      const next = { ...prev, [href]: Date.now() };
      writeJson(RECENT_KEY, next);
      return next;
    });
  }, []);
  const switchView = (v: 'cards' | 'list') => {
    setView(v);
    writeJson(VIEW_KEY, v);
  };

  // The Reports module exactly as this login's sidebar shows it, minus the
  // Overview link back to this page.
  const groups: NavGroup[] = useMemo(() => {
    if (!loaded) return [];
    const mod = navigationFor(viewer).find((m) => m.href === REPORTS_HREF);
    return (mod?.groups ?? [])
      .filter((g) => !folder || g.label === folder)
      .map((g) => ({ ...g, items: g.items.filter((i) => i.href !== REPORTS_HREF && canSeeLeaf(i, viewer)) }))
      .filter((g) => g.items.length > 0);
  }, [viewer, loaded, folder]);

  const groupOf = useMemo(() => {
    const m = new Map<string, { item: NavLeaf; group: string }>();
    for (const g of groups) for (const i of g.items) if (!m.has(i.href)) m.set(i.href, { item: i, group: g.label });
    return m;
  }, [groups]);

  const term = query.trim().toLowerCase();
  const searched = useMemo(
    () =>
      groups
        .map((g) => ({ ...g, items: g.items.filter((i) => matches(i, g.label, term)) }))
        .filter((g) => g.items.length > 0),
    [groups, term],
  );

  const favSet = useMemo(() => new Set(favs.filter((h) => groupOf.has(h))), [favs, groupOf]);
  const favMatched = searched.reduce((n, g) => n + g.items.filter((i) => favSet.has(i.href)).length, 0);

  // A category that drops out (search or access) falls back to All.
  const activeCategory =
    category === FAV_TAB ? (favMatched > 0 ? FAV_TAB : 'all')
      : category !== 'all' && searched.some((g) => g.label === category) ? category : 'all';
  const shown =
    activeCategory === 'all' ? searched
      : activeCategory === FAV_TAB
        ? searched.map((g) => ({ ...g, items: g.items.filter((i) => favSet.has(i.href)) })).filter((g) => g.items.length > 0)
        : searched.filter((g) => g.label === activeCategory);
  const total = groups.reduce((n, g) => n + g.items.length, 0);
  const matched = searched.reduce((n, g) => n + g.items.length, 0);

  const pills = [
    { value: 'all', label: 'All', count: matched },
    ...(favSet.size > 0 ? [{ value: FAV_TAB, label: 'Favourites', count: favMatched }] : []),
    ...searched.map((g) => ({ value: g.label, label: g.label, count: g.items.length })),
  ];

  // Quick access: the viewer's own favourites first, else three common reports.
  const spotlight = useMemo(() => {
    const own = favs.filter((h) => groupOf.has(h));
    // Favourites first; any free slots of the three are filled with common reports.
    const picks = [...own, ...DEFAULT_SPOTLIGHT.filter((h) => groupOf.has(h) && !own.includes(h))].slice(0, 3);
    return picks.map((h) => groupOf.get(h)!);
  }, [favs, groupOf]);
  const spotlightIsOwn = favs.some((h) => groupOf.has(h));

  const exportList = () => {
    exportCsv('reports-catalogue.csv', groups.flatMap((g) => g.items.map((i) => ({
      Area: g.label, Report: i.label, Description: i.description ?? '', Link: i.href, Favourite: favSet.has(i.href) ? 'Yes' : '',
    }))));
  };

  // KPI figures
  const runLabel = (r: PayrollRunLite | null) => (r ? `${MONTHS[r.month - 1]} ${r.year}` : '—');
  const latestIsFinal = !!insights?.latest && FINAL.includes(insights.latest.status);
  const gapsKnown = insights && (insights.pfGaps !== null || insights.esiGaps !== null);
  const gapTotal = (insights?.pfGaps ?? 0) + (insights?.esiGaps ?? 0);

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Reports"
        title={folder ? `${folder} reports` : 'Reports'}
        description={
          folder
            ? GROUP_BLURB[folder] ?? `Reports in the ${folder} area.`
            : 'Every report you can open, grouped by area. Star the ones you use most to keep them at the top.'
        }
        actions={
          <>
            {folder && (
              <Link
                href={REPORTS_HREF}
                className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
                style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)', backgroundColor: 'var(--bg-card)' }}
              >
                <Icon name="reports" size={14} />
                All reports
              </Link>
            )}
            {total > 0 && (
              <Button variant="secondary" size="sm" onClick={exportList}>
                <Icon name="download" size={15} />
                Export list
              </Button>
            )}
          </>
        }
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
            description={
              folder
                ? `There are no ${folder} reports for your role. Open All reports to see what you can use.`
                : "Your role doesn't include any report area yet. Ask an administrator for Employee, Workforce or Payroll access."
            }
          />
        </SectionCard>
      ) : (
        <>
          {/* ── KPI row ─────────────────────────────────────────────── */}
          {!folder && <KPIGrid columns={insights?.latest ? 4 : 2}>
            <KPICard
              label="Reports available"
              value={String(total)}
              tone="info"
              icon={<Icon name="reports" />}
              badge={`${groups.length} areas`}
              subtitle="Only the reports your role can open"
            />
            {insights?.latest && (
              <KPICard
                label="Latest payroll month"
                value={runLabel(insights.latest)}
                tone={latestIsFinal ? 'success' : 'warning'}
                icon={<Icon name="payroll" />}
                badge={insights.latest.status.charAt(0) + insights.latest.status.slice(1).toLowerCase()}
                subtitle={
                  latestIsFinal
                    ? 'Final — safe to pay and file'
                    : `Not approved yet${insights.latestFinal ? ` · last final: ${runLabel(insights.latestFinal)}` : ''}`
                }
                subtitleTone={latestIsFinal ? undefined : 'warning'}
              />
            )}
            {insights?.latest && (
              <KPICard
                label={`Filing gaps · ${runLabel(insights.latestFinal)}`}
                value={gapsKnown ? String(gapTotal) : '—'}
                tone={!gapsKnown ? 'info' : gapTotal > 0 ? 'warning' : 'success'}
                highlight={!!gapsKnown && gapTotal > 0}
                wrapFooter
                icon={<Icon name="compliance" />}
                subtitle={
                  !gapsKnown
                    ? 'No final payroll month yet'
                    : gapTotal > 0
                      ? `${insights.pfGaps ?? 0} PF without UAN · ${insights.esiGaps ?? 0} ESI without IP no.`
                      : 'Everyone can go into ECR and ESI files'
                }
                action={gapsKnown && gapTotal > 0 ? { label: 'Open PF register', onClick: () => router.push('/reports/statutory/pf') } : undefined}
              />
            )}
            <KPICard
              label="Your favourites"
              value={String(favSet.size)}
              tone="accent"
              icon={<Icon name="star" />}
              subtitle={favSet.size > 0 ? 'Pinned in Quick access below' : 'Tap ☆ on any report to pin it'}
            />
          </KPIGrid>}

          {/* ── Quick access ────────────────────────────────────────── */}
          {!folder && spotlight.length > 0 && !term && (
            <SectionCard
              title={
                <>
                  <Icon name="star" size={16} style={{ color: 'var(--color-warning)', fill: 'var(--color-warning)' }} />
                  Quick access
                </>
              }
              description={spotlightIsOwn ? 'Your starred reports first, then common ones' : 'Common reports — star your own to pin them here'}
            >
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {spotlight.map(({ item, group }) => (
                  <SpotlightCard
                    key={item.href}
                    item={item}
                    group={group}
                    fav={favSet.has(item.href)}
                    lastOpened={recent[item.href]}
                    onToggleFav={() => toggleFav(item.href)}
                    onOpen={() => markOpened(item.href)}
                  />
                ))}
              </div>
            </SectionCard>
          )}

          {/* ── Toolbar ─────────────────────────────────────────────── */}
          <div
            className="flex flex-col gap-3 rounded-xl border p-3 lg:flex-row lg:items-center"
            style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}
          >
            <div className="min-w-0 flex-1">
              {folder ? (
                <span className="px-1 text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                  {matched} of {total} {total === 1 ? 'report' : 'reports'}
                </span>
              ) : (
                <StatusPillTabs items={pills} value={activeCategory} onChange={setCategory} idPrefix="reports-category" />
              )}
            </div>
            <div className="flex items-center gap-2">
              <MasterSearchInput
                id="reports-search"
                value={query}
                onChange={setQuery}
                placeholder={`Search ${total} reports`}
                widthClass="w-full lg:w-64"
              />
              <div className="flex shrink-0 overflow-hidden rounded-lg border" style={{ borderColor: 'var(--border-main)' }} role="group" aria-label="View">
                {(['cards', 'list'] as const).map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => switchView(v)}
                    aria-pressed={view === v}
                    className="px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--primary)]"
                    style={view === v
                      ? { backgroundColor: 'var(--primary)', color: '#fff' }
                      : { backgroundColor: 'var(--bg-card)', color: 'var(--text-secondary)' }}
                  >
                    {v === 'cards' ? 'Cards' : 'List'}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* ── Report areas ────────────────────────────────────────── */}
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
                  <span className="flex items-center gap-3">
                    <IconChip name={GROUP_ICONS[group.label] ?? 'reports'} size="lg" />
                    <span className="flex flex-col">
                      <span className="text-base font-semibold leading-tight" style={{ color: 'var(--text-primary)' }}>{group.label}</span>
                      {GROUP_BLURB[group.label] && (
                        <span className="mt-0.5 text-xs font-normal" style={{ color: 'var(--text-muted)' }}>{GROUP_BLURB[group.label]}</span>
                      )}
                    </span>
                  </span>
                }
                actions={
                  <StatusBadge tone="accent" size="xs">
                    {group.items.length} {group.items.length === 1 ? 'report' : 'reports'}
                  </StatusBadge>
                }
                flush={view === 'list'}
              >
                {view === 'cards' ? (
                  <>
                    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                      {group.items.filter((i) => !i.secondary).map((item) => (
                        <ReportTile
                          key={item.href}
                          item={item}
                          fav={favSet.has(item.href)}
                          onToggleFav={() => toggleFav(item.href)}
                          onOpen={() => markOpened(item.href)}
                        />
                      ))}
                    </div>
                    {/* Reports that don't belong to one of the area's main reports. */}
                    {group.items.some((i) => i.secondary) && (
                      <>
                        {group.items.some((i) => !i.secondary) && (
                          <div className="mb-2 mt-5 text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                            More {group.label.toLowerCase()} reports
                          </div>
                        )}
                        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                          {group.items.filter((i) => i.secondary).map((item) => (
                            <ReportTile
                              key={item.href}
                              item={item}
                              fav={favSet.has(item.href)}
                              onToggleFav={() => toggleFav(item.href)}
                              onOpen={() => markOpened(item.href)}
                            />
                          ))}
                        </div>
                      </>
                    )}
                  </>
                ) : (
                  <div className="divide-y" style={{ borderColor: 'var(--border-main)' }}>
                    {group.items.map((item) => (
                      <ReportRow
                        key={item.href}
                        item={item}
                        fav={favSet.has(item.href)}
                        lastOpened={recent[item.href]}
                        onToggleFav={() => toggleFav(item.href)}
                        onOpen={() => markOpened(item.href)}
                      />
                    ))}
                  </div>
                )}
              </SectionCard>
            ))
          )}
        </>
      )}
    </div>
  );
}
