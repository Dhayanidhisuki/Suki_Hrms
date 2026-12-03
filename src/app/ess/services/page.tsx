/**
 * Services home (ESS) — one screen for everything under the Services menu:
 * today at a glance, then every service the employee's role can see with
 * its live figure, and a sticky Requests Center for what is still moving
 * through approval.
 *
 * Read-only and self-service. It reuses existing feeds — the employee
 * dashboard (`/api/workforce/my-dashboard`), approval history
 * (`/api/workforce/my-approval-history`), holidays (`/api/workforce/my-holidays`)
 * and, only for cards the login can see, the learning / skills / trainings /
 * interviews / loans / benefits feeds their own pages already read. The same
 * role rules as the sidebar (`navigationFor`) decide which cards appear.
 *
 * 2026-12-03: rebuilt as a welcome panel (today's punch, reminders, round
 * quick actions), a row of number cards, the Leave card and one list per
 * section with a coloured icon tile and a live-fact pill per service, plus
 * the sticky Requests Center. Every figure shown comes from those feeds —
 * nothing is invented; a missing figure shows a plain hint instead.
 */

'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ArrowRight, CircleAlert } from 'lucide-react';
import { EmptyState, StatusBadge } from '@/components/ui';
import { navigation } from '@/components/layout/navigation';
import { canSeeLeaf, navigationFor, type NavViewer } from '@/components/layout/navAccess';
import { fetchCurrentUser } from '@/lib/currentUser';
import {
  REQUEST_STATUS_LABEL,
  REQUEST_STATUS_TONE,
  RequestProgressInline,
  isOpenRequest,
  type RequestProgressRow,
} from '@/components/ess/RequestProgress';
import {
  GROUPS,
  Hero,
  KpiRow,
  LeaveCard,
  ORDER,
  OWN_PANEL,
  PANEL,
  ROWS,
  ServiceList,
  Skel,
  dayMonth,
  lastMissedPunch,
  type CardCtx,
  type Dashboard,
  type GrowthData,
  type Holiday,
  type Reminder,
} from '@/components/ess/services/ServiceCards';

// ── Feeds ────────────────────────────────────────────────────────────────────

interface HistoryRow extends RequestProgressRow {
  module: string;
  moduleLabel: string;
  id: number;
  detail: string;
  period: string;
  reason: string | null;
}

const getJson = <T,>(url: string): Promise<T | null> =>
  fetch(url).then((r) => (r.ok ? (r.json() as Promise<T>) : null)).catch(() => null);

/**
 * The history feed's `period` is raw ("2026-09-23 → 2026-09-23", or a request
 * number). Dates become "23 Sep 2026" and a one-day range is shown once;
 * anything that is not a date is left exactly as it came.
 */
function prettyPeriod(period: string): string {
  const fmt = (d: string) =>
    new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const range = /^(\d{4}-\d{2}-\d{2})\s*→\s*(\d{4}-\d{2}-\d{2})$/.exec(period.trim());
  if (range) return range[1] === range[2] ? fmt(range[1]) : `${fmt(range[1])} → ${fmt(range[2])}`;
  return period.replace(/\d{4}-\d{2}-\d{2}/g, fmt);
}

/**
 * Request types the dashboard feed counts as pending but the approval-history
 * feed does not list — shown as one summary row each, linking to their page.
 */
const UNTRACKED: { key: string; label: string; href: string }[] = [
  { key: 'compOff', label: 'Comp-Off', href: '/ess/comp-off' },
  { key: 'shiftChange', label: 'Shift Change', href: '/ess/shift-change' },
  { key: 'loan', label: 'Loan', href: '/ess/loans' },
  { key: 'encashment', label: 'Leave Encashment', href: '/ess/leave-encashment' },
];

/** Pages reached from elsewhere on this screen instead of a card. */
const HEADER_LINKS = new Set(['/ess/services', '/ess/approval-history']);

/** Today as yyyy-mm-dd in the browser's zone. */
const localKey = (d = new Date()) => d.toLocaleDateString('en-CA');

// ── Growth feeds (only for cards this login can see) ─────────────────────────

const EMPTY_GROWTH: GrowthData = {
  learning: null,
  skills: null,
  training: undefined,
  interviews: null,
  loan: undefined,
  benefits: null,
};

function useGrowth(visible: Set<string>, ready: boolean): GrowthData {
  const [g, setG] = useState<GrowthData>(EMPTY_GROWTH);
  const want = (href: string) => ready && visible.has(href);
  const wantLearning = want('/ess/learning') || want('/ess/my-courses');
  const wantSkills = want('/ess/my-skills');
  const wantTraining = want('/ess/my-trainings');
  const wantInterviews = want('/ess/my-interviews');
  const wantLoans = want('/ess/loans');
  const wantBenefits = want('/ess/benefits');

  useEffect(() => {
    if (!wantLearning) return;
    let off = false;
    type Home = {
      overallPct: number;
      nextStep: { title: string; pct: number } | null;
      courses: { title: string; pct: number }[];
      cards?: { activeCourses: number; skillsTotal: number; skillGaps: number };
    };
    void getJson<Home>('/api/my-learning/home').then((h) => {
      if (off) return;
      setG((p) => ({
        ...p,
        learning: h
          ? { overallPct: Number(h.overallPct) || 0, nextStep: h.nextStep, courses: h.courses ?? [], cards: h.cards }
          : { overallPct: 0, nextStep: null, courses: [] },
      }));
    });
    return () => {
      off = true;
    };
  }, [wantLearning]);

  useEffect(() => {
    if (!wantSkills) return;
    let off = false;
    type Skills = {
      skills: { name: string; gap: number; current: number; expired: boolean }[];
      otherSkills: { name: string; current: number; expired: boolean }[];
    };
    void getJson<Skills>('/api/my-skills').then((s) => {
      if (off) return;
      const req = s?.skills ?? [];
      const met = [
        ...req.filter((r) => r.gap <= 0 && r.current > 0 && !r.expired).map((r) => r.name),
        ...(s?.otherSkills ?? []).filter((r) => r.current > 0 && !r.expired).map((r) => r.name),
      ];
      setG((p) => ({ ...p, skills: { met, total: req.length } }));
    });
    return () => {
      off = true;
    };
  }, [wantSkills]);

  useEffect(() => {
    if (!wantTraining) return;
    let off = false;
    type Tr = {
      data?: {
        upcoming?: { schedule: { scheduledDate: string | null; startTime: string | null; trainingProgram?: { name: string } | null } | null }[];
      };
    };
    void getJson<Tr>('/api/my-trainings').then((t) => {
      if (off) return;
      const next = (t?.data?.upcoming ?? [])
        .map((u) => u.schedule)
        .filter((s): s is NonNullable<typeof s> & { scheduledDate: string } => !!s?.scheduledDate)
        .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate))[0];
      setG((p) => ({
        ...p,
        training: next ? { title: next.trainingProgram?.name ?? 'Training session', date: next.scheduledDate, startTime: next.startTime } : null,
      }));
    });
    return () => {
      off = true;
    };
  }, [wantTraining]);

  useEffect(() => {
    if (!wantInterviews) return;
    let off = false;
    type Iv = { data?: { scheduledDate: string; startTime: string | null }[]; pagination?: { total: number } };
    void getJson<Iv>('/api/recruitment/interview-schedules?mine=1&status=Scheduled&page=1&limit=50').then((r) => {
      if (off) return;
      const today = localKey();
      const next = (r?.data ?? [])
        .filter((x) => x.scheduledDate?.slice(0, 10) >= today)
        .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate))[0];
      setG((p) => ({
        ...p,
        interviews: { count: r?.pagination?.total ?? 0, next: next ? { date: next.scheduledDate, startTime: next.startTime } : null },
      }));
    });
    return () => {
      off = true;
    };
  }, [wantInterviews]);

  useEffect(() => {
    if (!wantLoans) return;
    let off = false;
    type Ln = { data?: { status: string; principal: string | number; outstandingBalance: string | number; loanType?: { name: string } | null }[] };
    void getJson<Ln>('/api/workforce/my-loans').then((r) => {
      if (off) return;
      const live = (r?.data ?? []).find((l) => ['active', 'disbursed', 'approved'].includes(l.status));
      setG((p) => ({
        ...p,
        loan: live
          ? { name: live.loanType?.name ?? 'Loan', principal: Number(live.principal) || 0, outstanding: Number(live.outstandingBalance) || 0 }
          : null,
      }));
    });
    return () => {
      off = true;
    };
  }, [wantLoans]);

  useEffect(() => {
    if (!wantBenefits) return;
    let off = false;
    void getJson<{ data?: { name: string }[] }>('/api/workforce/my-benefits').then((r) => {
      if (off) return;
      setG((p) => ({ ...p, benefits: (r?.data ?? []).map((b) => b.name) }));
    });
    return () => {
      off = true;
    };
  }, [wantBenefits]);

  return g;
}

// ── Requests Center ──────────────────────────────────────────────────────────

function RequestCard({ row, children }: { row: HistoryRow; children?: ReactNode }) {
  return (
    <li className="rounded-xl border p-3 sm:p-4" style={{ borderColor: 'var(--border-light)' }}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>
            {row.moduleLabel}
            {row.detail ? <span className="font-medium" style={{ color: 'var(--text-secondary)' }}> · {row.detail}</span> : null}
          </p>
          <p className="mt-0.5 text-xs font-medium tabular-nums" style={{ color: 'var(--text-muted)' }}>{prettyPeriod(row.period)}</p>
        </div>
        <StatusBadge tone={REQUEST_STATUS_TONE[row.status] ?? 'neutral'} dot>
          {REQUEST_STATUS_LABEL[row.status] ?? row.status}
        </StatusBadge>
      </div>
      {children}
    </li>
  );
}

function PanelSkeleton() {
  return (
    <div className="space-y-3">
      {[0, 1].map((i) => (
        <div key={i} className="space-y-2 rounded-xl border p-4" style={{ borderColor: 'var(--border-light)' }}>
          <Skel className="h-3.5 w-3/4" />
          <Skel className="h-3 w-1/2" />
          <Skel className="h-4 w-full" />
        </div>
      ))}
    </div>
  );
}

type RequestTab = 'open' | 'decided';

function RequestsCenter({ loading, history, dash }: { loading: boolean; history: HistoryRow[] | null; dash: Dashboard | null }) {
  const [tab, setTab] = useState<RequestTab>('open');
  const open = useMemo(() => (history ?? []).filter((r) => isOpenRequest(r.status)), [history]);
  const untracked = UNTRACKED.map((u) => ({ ...u, count: Number(dash?.requests[u.key]) || 0 })).filter((u) => u.count > 0);
  const untrackedTotal = untracked.reduce((s, u) => s + u.count, 0);
  const decided = useMemo(
    () =>
      (history ?? [])
        .filter((r) => r.status === 'approved' || r.status === 'rejected')
        .sort((a, b) => (b.hrActionAt ?? b.managerActionAt ?? b.appliedAt).localeCompare(a.hrActionAt ?? a.managerActionAt ?? a.appliedAt))
        .slice(0, 3),
    [history],
  );
  const known = !loading && history !== null;
  const tabs: { key: RequestTab; label: string; count: number | null }[] = [
    { key: 'open', label: 'Open', count: known ? open.length + untrackedTotal : null },
    { key: 'decided', label: 'Recently decided', count: known ? decided.length : null },
  ];

  return (
    <aside
      aria-labelledby="req-heading"
      className={`flex w-full flex-col gap-3 p-4 sm:gap-4 sm:p-5 ${PANEL}`}
    >
      <h2 id="req-heading" className="text-base font-bold tracking-tight" style={{ color: 'var(--text-primary)' }}>
        Requests Center
      </h2>

      <div role="tablist" aria-label="Requests filter" className="grid w-full max-w-md grid-cols-2 gap-1 rounded-xl p-1" style={{ backgroundColor: 'var(--bg-subtle)' }}>
        {tabs.map((t) => {
          const on = tab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => setTab(t.key)}
              className={`min-h-10 rounded-lg px-2 text-xs font-semibold transition-colors ${on ? 'shadow-sm' : 'hover:text-[var(--text-primary)]'}`}
              style={{ backgroundColor: on ? 'var(--bg-card)' : 'transparent', color: on ? 'var(--text-primary)' : 'var(--text-muted)' }}
            >
              {t.label}
              {t.count != null && <span className="ml-1 tabular-nums">({t.count})</span>}
            </button>
          );
        })}
      </div>

      <div role="tabpanel">
        {loading ? (
          <PanelSkeleton />
        ) : history === null ? (
          <EmptyState mascot compact title="Requests not available" description="Your requests could not be loaded right now." />
        ) : tab === 'open' ? (
          open.length + untracked.length === 0 ? (
            <EmptyState mascot compact title="No open requests. You're all set." description="Anything you apply for shows here until it is decided." />
          ) : (
            <ul className="grid grid-cols-1 items-start gap-3 @3xl:grid-cols-2 @6xl:grid-cols-3">
              {open.slice(0, 5).map((row) => (
                <RequestCard key={`${row.module}-${row.id}`} row={row}>
                  <div className="mt-3">
                    <RequestProgressInline row={row} />
                  </div>
                </RequestCard>
              ))}
              {untracked.map((u) => (
                <li key={u.key}>
                  <Link
                    href={u.href}
                    className="flex items-center justify-between gap-2 rounded-xl border p-4 transition-colors hover:border-[var(--primary)]"
                    style={{ borderColor: 'var(--border-light)' }}
                  >
                    <span className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>{u.label}</span>
                    <span className="flex items-center gap-2">
                      <StatusBadge tone="warning" dot>{u.count} pending</StatusBadge>
                      <ArrowRight className="h-4 w-4" style={{ color: 'var(--primary)' }} aria-hidden />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )
        ) : decided.length === 0 ? (
          <EmptyState compact title="No decisions yet" description="Approved and rejected requests show here." />
        ) : (
          <ul className="grid grid-cols-1 items-start gap-3 @3xl:grid-cols-2 @6xl:grid-cols-3">
            {decided.map((row) => {
              const why = row.hrRejectionReason ?? row.managerRejectionReason;
              const by = row.hrActionBy ?? row.managerActionBy;
              return (
                <RequestCard key={`${row.module}-${row.id}`} row={row}>
                  {row.status === 'rejected' && why ? (
                    <p className="mt-2.5 rounded-lg px-3 py-2 text-xs font-semibold" style={{ backgroundColor: 'var(--color-danger-bg)', color: 'var(--color-danger)' }}>
                      {why}
                    </p>
                  ) : by ? (
                    <p className="mt-1.5 text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
                      {row.status === 'approved' ? 'Approved' : 'Decided'} by {by}
                    </p>
                  ) : null}
                </RequestCard>
              );
            })}
          </ul>
        )}
      </div>

      <div className="flex items-center justify-between gap-2 border-t pt-3 text-xs" style={{ borderColor: 'var(--border-light)' }}>
        <span className="font-medium" style={{ color: 'var(--text-muted)' }}>
          {!loading && tab === 'open' && open.length > 5 ? `Showing 5 of ${open.length}` : 'All past approvals'}
        </span>
        <Link href="/ess/approval-history" className="inline-flex shrink-0 items-center gap-1 font-bold hover:underline" style={{ color: 'var(--primary)' }}>
          Approval history
          <ArrowRight className="h-4 w-4" aria-hidden />
        </Link>
      </div>
    </aside>
  );
}

// ── Page ─────────────────────────────────────────────────────────────────────

export default function EssServicesHomePage() {
  const [me, setMe] = useState<NavViewer | null>(null);
  // Pages a flow on Hold hides (Masters > Approval Chain) — same rule as the sidebar.
  const [flowHidden, setFlowHidden] = useState<Set<string>>(new Set());
  const [dash, setDash] = useState<Dashboard | null>(null);
  const [history, setHistory] = useState<HistoryRow[] | null>(null);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [todayKey, setTodayKey] = useState(() => localKey());
  // Bumped by Retry on the error banner to read the feeds again.
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const now = new Date();

    void Promise.all([
      fetchCurrentUser(),
      getJson<Dashboard>(`/api/workforce/my-dashboard?year=${now.getFullYear()}&month=${now.getMonth() + 1}`),
      getJson<{ data: HistoryRow[] }>('/api/workforce/my-approval-history'),
      getJson<{ holidays: Holiday[] }>(`/api/workforce/my-holidays?year=${now.getFullYear()}`),
      getJson<{ hidden?: string[] }>('/api/approvals/flow-access'),
    ]).then(([user, d, h, hol, flow]) => {
      if (cancelled) return;
      setTodayKey(localKey(now));
      // Same defaults the sidebar applies to the login feed.
      setMe(
        user && {
          isSuperAdmin: user.isSuperAdmin,
          hasAdminAccess: user.hasAdminAccess,
          hasHrAccess: !!user.hasHrAccess,
          roleCode: user.roleCode,
          essServicesEnabled: user.essServicesEnabled !== false,
          essServicesHidden: user.essServicesHidden ?? [],
          isManager: !!user.isManager,
          isReportingManagerRole: !!user.isReportingManagerRole,
          isInterviewer: !!user.isInterviewer,
          disabledModules: user.disabledModules ?? [],
          permissionModules: user.permissionModules ?? [],
          hrmsAttendancePunchEnabled: !!user.hrmsAttendancePunchEnabled,
        },
      );
      setFlowHidden(new Set(flow?.hidden ?? []));
      setDash(d);
      setHistory(h?.data ?? null);
      setHolidays(hol?.holidays ?? []);
      setFailed(!d);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  // The same list the sidebar shows for this login — until the login is known,
  // fall back to the full Services menu so the cards do not pop in late.
  const leaves = useMemo(() => {
    const source = me ? navigationFor(me) : navigation;
    const services = source.find((m) => m.label === 'Services');
    return (services?.groups ?? [])
      .flatMap((g) => g.items)
      .filter((i) => !HEADER_LINKS.has(i.href) && !flowHidden.has(i.href) && (!me || canSeeLeaf(i, me)));
  }, [me, flowHidden]);

  // Every Services page this login can open (in-card shortcuts check this).
  const visible = useMemo(() => new Set(leaves.map((l) => l.href)), [leaves]);
  const growth = useGrowth(visible, !!me);

  const ctx: CardCtx = {
    dash,
    loading,
    holidays,
    growth,
    todayKey,
    canPunch: visible.has('/ess/attendance-punch'),
    visible,
  };

  const rank = (href: string) => {
    const i = ORDER.indexOf(href);
    return i === -1 ? ORDER.length : i;
  };

  // Reminders in the welcome panel: only things the feeds actually report,
  // each linking straight to where it is fixed.
  const reminders: Reminder[] = [];
  if (dash) {
    const t = dash.today;
    const dayOff = t && ['WeeklyOff', 'Holiday', 'Leave'].includes(t.status);
    if (ctx.canPunch && !t?.inTime && !dayOff) {
      reminders.push({ key: 'punch', text: 'Not clocked in today.', cta: 'Punch in', href: '/ess/attendance-punch' });
    }
    const missed = lastMissedPunch(dash, todayKey);
    if (missed && visible.has('/ess/mis-punch')) {
      reminders.push({
        key: 'missed',
        text: `Missed ${missed.inTime ? 'out' : 'in'} punch on ${dayMonth(missed.date)}.`,
        cta: 'Fix it',
        href: '/ess/mis-punch',
      });
    }
  }
  const acted = (r: HistoryRow) => r.hrActionAt ?? r.managerActionAt ?? r.appliedAt;
  const rejected = (history ?? []).filter((r) => r.status === 'rejected').sort((a, b) => acted(b).localeCompare(acted(a)))[0];
  // Only a recent rejection (last 14 days) — an old one is history, not a to-do.
  if (rejected && Date.parse(todayKey) - Date.parse(acted(rejected).slice(0, 10)) < 14 * 86_400_000) {
    reminders.push({ key: 'rejected', text: `${rejected.moduleLabel} request was rejected.`, cta: 'View', href: '/ess/approval-history' });
  }

  // The same number the Requests Center shows on its Open tab.
  const openRequests =
    loading || !dash
      ? null
      : (history ?? []).filter((r) => isOpenRequest(r.status)).length +
        UNTRACKED.reduce((sum, u) => sum + (Number(dash.requests[u.key]) || 0), 0);

  const lists = GROUPS.map((g) => ({
    ...g,
    items: leaves
      .filter((l) => !OWN_PANEL.has(l.href) && (ROWS[l.href]?.group ?? 'more') === g.key)
      .sort((a, b) => rank(a.href) - rank(b.href))
      .map((l) => ({ href: l.href, label: l.label })),
  })).filter((g) => g.items.length > 0);
  const showLeave = visible.has('/ess/leave');

  return (
    // Capped and centred: on a very wide monitor the page keeps its shape
    // instead of stretching every card across the screen.
    <div className="mx-auto w-full max-w-[1440px]">
      {/* One column: welcome panel, numbers, services, then the Requests Center last. */}
      <div className="@container min-w-0 space-y-3.5 sm:space-y-5">
          <Hero c={ctx} reminders={reminders} />

          {failed && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3"
              style={{ backgroundColor: 'var(--color-danger-bg)', borderColor: 'var(--color-danger)', color: 'var(--color-danger)' }}
            >
              <span className="flex items-center gap-2.5 text-sm font-semibold">
                <CircleAlert className="h-5 w-5 shrink-0" aria-hidden />
                Couldn&apos;t load your balances. Services still open as usual.
              </span>
              <button
                type="button"
                onClick={() => {
                  setLoading(true);
                  setFailed(false);
                  setAttempt((n) => n + 1);
                }}
                className="min-h-11 rounded-xl border px-4 text-sm font-bold"
                style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--color-danger)' }}
              >
                Retry
              </button>
            </div>
          )}

          <KpiRow c={ctx} openRequests={openRequests} />

          <h2 className="pt-1 text-lg font-semibold tracking-tight sm:text-xl" style={{ color: 'var(--text-primary)' }}>
            My Services
          </h2>

          <div className="grid grid-cols-1 items-start gap-3.5 sm:gap-5 @3xl:grid-cols-2">
            {showLeave && <LeaveCard c={ctx} />}
            {lists.map((g) => (
              <ServiceList key={g.key} title={g.title} icon={g.icon} items={g.items} c={ctx} />
            ))}
          </div>

        <RequestsCenter loading={loading} history={history} dash={dash} />
      </div>
    </div>
  );
}
