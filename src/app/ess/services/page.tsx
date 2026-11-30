/**
 * Services home (ESS) — one screen for everything under the Services menu:
 * balances at the top, one tile per service the employee's role can see, and
 * the requests still moving through approval.
 *
 * Read-only and self-service. It reuses three existing feeds — the employee
 * dashboard (`/api/workforce/my-dashboard`), the approval history
 * (`/api/workforce/my-approval-history`) and the holiday calendar
 * (`/api/workforce/my-holidays`) — and the same role rules as the sidebar
 * (`navigationFor`), so a service an admin hid for the role has no tile here.
 */

'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  BookOpen,
  CalendarDays,
  CalendarOff,
  Clock,
  CreditCard,
  Fingerprint,
  Gift,
  HeartHandshake,
  History,
  Hourglass,
  IndianRupee,
  LayoutGrid,
  ListChecks,
  MapPin,
  Timer,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { EmptyState, PageHeader, SectionCard, StatusBadge, type BadgeTone } from '@/components/ui';
import { navigation, type NavLeaf } from '@/components/layout/navigation';
import { canSeeLeaf, navigationFor, type NavViewer } from '@/components/layout/navAccess';
import { fetchCurrentUser } from '@/lib/currentUser';
import { leaveShortName } from '@/lib/leave/leaveNames';
import fx from './services3d.module.css';
import {
  REQUEST_STATUS_LABEL,
  REQUEST_STATUS_TONE,
  RequestProgressInline,
  isOpenRequest,
  type RequestProgressRow,
} from '@/components/ess/RequestProgress';

// ── Feeds ────────────────────────────────────────────────────────────────────

interface LeaveBal {
  code: string;
  name: string;
  available: number;
  pendingApproval: number;
}

interface Dashboard {
  today: { inTime: string | null; outTime: string | null; shiftMaster: { code: string; name: string } | null } | null;
  month: { summary: { presentDays?: number; absentDays?: number } | null };
  leaveBalances: LeaveBal[];
  permission: { freeHoursPerMonth: number; pendingHours: number; remainingHours: number } | null;
  compOffBalance: { available: number; earned: number; used: number } | null;
  requests: Record<string, number>;
}

interface HistoryRow extends RequestProgressRow {
  module: string;
  moduleLabel: string;
  id: number;
  detail: string;
  period: string;
  reason: string | null;
}

interface Holiday {
  id: number;
  date: string;
  name: string;
}

// ── Formatting ───────────────────────────────────────────────────────────────

/** Decimal hours → "30 min" / "1h 30m", the same reading the Permission page uses. */
function hrs(hours: number): string {
  const total = Math.round(Number(hours) * 60);
  if (!Number.isFinite(total)) return '—';
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

/** 8.5 → "8.5", 3 → "3" — no trailing zeros on a balance. */
const num = (n: number) => Number(Number(n).toFixed(2)).toString();
const days = (n: number) => `${num(n)} ${Number(n) === 1 ? 'day' : 'days'}`;
const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
const shortDate = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });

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

// ── Tiles ────────────────────────────────────────────────────────────────────

type Tone = 'success' | 'warning' | 'danger' | 'info' | 'accent' | 'violet';

const TONE: Record<Tone, { bg: string; fg: string }> = {
  success: { bg: 'var(--color-success-bg)', fg: 'var(--color-success)' },
  warning: { bg: 'var(--color-warning-bg)', fg: 'var(--color-warning)' },
  danger: { bg: 'var(--color-danger-bg)', fg: 'var(--color-danger)' },
  info: { bg: 'var(--color-info-bg)', fg: 'var(--color-info)' },
  accent: { bg: 'var(--primary-light)', fg: 'var(--primary)' },
  violet: { bg: 'color-mix(in srgb, var(--primary) 12%, var(--bg-subtle))', fg: 'var(--primary-hover)' },
};

interface Ctx {
  dash: Dashboard | null;
  nextHoliday: Holiday | null;
}

interface TileStatus {
  text?: string;
  chip?: { label: string; tone: BadgeTone };
}

interface TileDef {
  group: 'leave' | 'attendance' | 'more';
  icon: LucideIcon;
  tone: Tone;
  action: string;
  status: (c: Ctx) => TileStatus;
}

const pendingChip = (n: number | undefined): TileStatus['chip'] =>
  n && n > 0 ? { label: `${n} pending`, tone: 'warning' } : undefined;

const TILES: Record<string, TileDef> = {
  '/ess/leave': {
    group: 'leave', icon: CalendarOff, tone: 'success', action: 'Apply for leave',
    status: ({ dash }) => ({
      text: dash ? `${days(dash.leaveBalances.reduce((s, b) => s + b.available, 0))} left` : undefined,
      chip: pendingChip(dash?.requests.leave),
    }),
  },
  '/ess/permission': {
    group: 'leave', icon: Hourglass, tone: 'accent', action: 'Request permission',
    status: ({ dash }) => ({
      text: dash?.permission ? `${hrs(dash.permission.remainingHours)} left this month` : 'Short leave during the day, in hours',
      chip: pendingChip(dash?.requests.permission),
    }),
  },
  '/ess/comp-off': {
    group: 'leave', icon: Gift, tone: 'violet', action: 'View balance',
    status: ({ dash }) => ({
      text: dash?.compOffBalance ? `${days(dash.compOffBalance.available)} available` : 'Days earned for extra work',
      chip: pendingChip(dash?.requests.compOff),
    }),
  },
  '/ess/leave-encashment': {
    group: 'leave', icon: IndianRupee, tone: 'warning', action: 'Request encashment',
    status: ({ dash }) => ({ text: 'Encash unused leave', chip: pendingChip(dash?.requests.encashment) }),
  },
  '/ess/holiday-calendar': {
    group: 'leave', icon: CalendarDays, tone: 'info', action: 'View calendar',
    status: ({ nextHoliday }) => ({
      text: nextHoliday ? `Next: ${shortDate(nextHoliday.date)}, ${nextHoliday.name}` : 'Company holidays for the year',
    }),
  },
  '/ess/attendance': {
    group: 'attendance', icon: ListChecks, tone: 'info', action: 'View attendance',
    status: ({ dash }) => {
      const s = dash?.month?.summary;
      return { text: s?.presentDays != null ? `${num(s.presentDays)} present this month` : 'Your daily and monthly record' };
    },
  },
  '/ess/attendance-punch': {
    group: 'attendance', icon: Timer, tone: 'success', action: 'Open clock',
    status: ({ dash }) => {
      const t = dash?.today;
      if (t?.outTime) return { chip: { label: `Clocked out ${clock(t.outTime)}`, tone: 'neutral' } };
      if (t?.inTime) return { chip: { label: `Clocked in ${clock(t.inTime)}`, tone: 'success' } };
      return { text: dash ? 'Not clocked in today' : undefined };
    },
  },
  '/ess/mis-punch': {
    group: 'attendance', icon: Fingerprint, tone: 'danger', action: 'Raise a request',
    status: ({ dash }) => ({ text: 'Fix a missed or wrong punch', chip: pendingChip(dash?.requests.mispunch) }),
  },
  '/ess/ot-request': {
    group: 'attendance', icon: Clock, tone: 'warning', action: 'Claim overtime',
    status: ({ dash }) => ({ text: 'Overtime your punches do not show', chip: pendingChip(dash?.requests.otRequest) }),
  },
  '/ess/shift-change': {
    group: 'attendance', icon: ArrowLeftRight, tone: 'accent', action: 'View requests',
    status: ({ dash }) => ({
      text: dash?.today?.shiftMaster ? `Today: ${dash.today.shiftMaster.name}` : 'Your shift change requests',
      chip: pendingChip(dash?.requests.shiftChange),
    }),
  },
  '/ess/remote-field': {
    group: 'attendance', icon: MapPin, tone: 'violet', action: 'Open',
    status: ({ dash }) => ({
      text: 'Work from home, on-duty and site visits',
      chip: pendingChip((dash?.requests.wfh ?? 0) + (dash?.requests.onDuty ?? 0)),
    }),
  },
  '/ess/loans': {
    group: 'more', icon: CreditCard, tone: 'success', action: 'View loans',
    status: ({ dash }) => ({ text: 'Loans and salary advances', chip: pendingChip(dash?.requests.loan) }),
  },
  '/ess/benefits': {
    group: 'more', icon: HeartHandshake, tone: 'danger', action: 'View benefits',
    status: () => ({ text: 'Your benefits and claims' }),
  },
  '/ess/my-trainings': {
    group: 'more', icon: BookOpen, tone: 'info', action: 'Open trainings',
    status: () => ({ text: 'Assigned trainings and assessments' }),
  },
  '/ess/my-interviews': {
    group: 'more', icon: Users, tone: 'accent', action: 'Open interviews',
    status: () => ({ text: 'Interviews assigned to you' }),
  },
};

const FALLBACK_TILE: TileDef = { group: 'more', icon: LayoutGrid, tone: 'accent', action: 'Open', status: () => ({}) };

const GROUPS: { key: TileDef['group']; title: string }[] = [
  { key: 'leave', title: 'Leave and time off' },
  { key: 'attendance', title: 'Attendance' },
  { key: 'more', title: 'Loans, benefits and learning' },
];

/**
 * The page's one set of columns, by the width of the left column (container
 * query): the balance cards go 2 → 4 and the tiles 1 → 2 → 4 with the same
 * gaps, so a tile always starts and ends under a balance card.
 */
const COLS_BALANCE = 'grid grid-cols-2 gap-3 @2xl:grid-cols-4 @4xl:gap-4';
const COLS_TILES = 'grid grid-cols-1 gap-3 @md:grid-cols-2 @2xl:grid-cols-4 @4xl:gap-4';

/** Pages reached from the header instead of a tile. */
const HEADER_LINKS = new Set(['/ess/services', '/ess/approval-history']);

// ── 3D effects (this page only; styles in services3d.module.css) ─────────────

const MAX_TILT_DEG = 7;

/** Tilt a tile toward the mouse and move its glare. Touch has no hover, so it is skipped. */
function tiltTowardPointer(e: PointerEvent<HTMLElement>) {
  if (e.pointerType !== 'mouse') return;
  const el = e.currentTarget;
  const r = el.getBoundingClientRect();
  const x = (e.clientX - r.left) / r.width;
  const y = (e.clientY - r.top) / r.height;
  el.style.setProperty('--ry', `${((x - 0.5) * 2 * MAX_TILT_DEG).toFixed(2)}deg`);
  el.style.setProperty('--rx', `${((0.5 - y) * 2 * MAX_TILT_DEG).toFixed(2)}deg`);
  el.style.setProperty('--mx', `${(x * 100).toFixed(1)}%`);
  el.style.setProperty('--my', `${(y * 100).toFixed(1)}%`);
}

function resetTilt(e: PointerEvent<HTMLElement>) {
  e.currentTarget.style.setProperty('--rx', '0deg');
  e.currentTarget.style.setProperty('--ry', '0deg');
}

/** Counts up to `target` once it is known; jumps straight there for reduced motion. */
function useCountUp(target: number | null, ms = 700): number | null {
  const [shown, setShown] = useState<number | null>(null);
  useEffect(() => {
    if (target == null) return;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let raf = 0;
    const start = performance.now();
    const step = (now: number) => {
      const t = still ? 1 : Math.min(1, (now - start) / ms);
      setShown(target * (1 - Math.pow(1 - t, 3)));
      if (t < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return target == null ? null : shown;
}

/** Glass balance card with a glowing corner and a number that counts up. */
function BalanceCard({
  label,
  icon: Icon,
  color,
  count,
  format,
  suffix,
  subtitle,
}: {
  label: string;
  icon: LucideIcon;
  color: string;
  /** null while loading or when there is nothing to show (renders a dash). */
  count: number | null;
  format: (n: number) => string;
  suffix?: (n: number) => string;
  /** One line, or several (one per leave type) shown under each other. */
  subtitle?: string | string[];
}) {
  const shown = useCountUp(count);
  return (
    <div className={fx.glass} style={{ '--c': color } as CSSProperties}>
      <div className="relative flex items-start justify-between gap-2">
        <p className="text-xs font-medium sm:text-sm" style={{ color: 'var(--text-secondary)' }}>{label}</p>
        <span className={fx.badge}>
          <Icon className="h-5 w-5" aria-hidden />
        </span>
      </div>
      <p className="relative mt-1 text-2xl font-bold tracking-tight sm:text-[28px]" style={{ color: 'var(--text-primary)' }}>
        {shown == null || count == null ? '—' : format(shown)}
        {count != null && suffix && (
          <span className="ml-1.5 text-sm font-medium" style={{ color: 'var(--text-muted)' }}>{suffix(count)}</span>
        )}
      </p>
      {Array.isArray(subtitle) ? (
        // Side by side ("CL: 11   CO: 1   EL: 15"), wrapping only when the card is narrow.
        <ul className="relative mt-0.5 flex min-h-4 flex-wrap gap-x-3 gap-y-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>
          {subtitle.map((line) => (
            <li key={line} className="whitespace-nowrap">
              {line}
            </li>
          ))}
        </ul>
      ) : (
        <p className="relative mt-0.5 min-h-4 truncate text-xs" style={{ color: 'var(--text-muted)' }} title={subtitle}>
          {subtitle}
        </p>
      )}
    </div>
  );
}

function ServiceTile({ leaf, def, ctx, loading }: { leaf: NavLeaf; def: TileDef; ctx: Ctx; loading: boolean }) {
  const Icon = def.icon;
  const tone = TONE[def.tone];
  const status = def.status(ctx);
  return (
    <Link
      href={leaf.href}
      className={`group ${fx.tile} focus-visible:outline-2 focus-visible:outline-offset-2`}
      style={{ '--c': tone.fg } as CSSProperties}
      onPointerMove={tiltTowardPointer}
      onPointerLeave={resetTilt}
    >
      {/* Icon beside the name and its status line; the action sits on the
          bottom edge so every tile in a row ends on the same line. */}
      <div className="flex items-start gap-2.5">
        <span className={fx.badge}>
          <Icon className="h-[18px] w-[18px]" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className={`line-clamp-2 text-[13.5px] font-semibold leading-snug ${fx.raised}`} style={{ color: 'var(--text-primary)' }}>
            {leaf.label}
          </p>
          <div className={`mt-0.5 min-h-4 text-xs ${fx.raisedSoft}`} style={{ color: 'var(--text-muted)' }}>
            {loading && !status.text && !status.chip ? (
              <span className="block h-3 w-24 animate-pulse rounded" style={{ backgroundColor: 'var(--bg-subtle)' }} />
            ) : (
              status.text && <span className="line-clamp-2">{status.text}</span>
            )}
          </div>
        </div>
      </div>
      {/* Chips get the tile's full width: beside the icon, a long one
          ("Clocked out 11:30 pm") was cut off on narrow tiles. */}
      {status.chip && (
        <div className={`-mt-1 flex ${fx.raisedSoft}`}>
          <StatusBadge tone={status.chip.tone} dot>{status.chip.label}</StatusBadge>
        </div>
      )}
      <div
        className="mt-auto flex items-center justify-between gap-2 border-t pt-2 text-xs font-semibold"
        style={{ borderColor: 'var(--border-light)', color: 'var(--primary)' }}
      >
        {def.action}
        <ArrowRight className="h-4 w-4 transition-transform duration-150 group-hover:translate-x-0.5" aria-hidden />
      </div>
    </Link>
  );
}

// ── Side panels ──────────────────────────────────────────────────────────────

function RequestRow({ row, children }: { row: HistoryRow; children?: ReactNode }) {
  return (
    <li className="border-t py-3 first:border-t-0 first:pt-0 last:pb-0" style={{ borderColor: 'var(--border-light)' }}>
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
          {row.moduleLabel}
          {row.detail ? <span className="font-normal" style={{ color: 'var(--text-secondary)' }}> · {row.detail}</span> : null}
        </p>
        <StatusBadge tone={REQUEST_STATUS_TONE[row.status] ?? 'neutral'} dot>
          {REQUEST_STATUS_LABEL[row.status] ?? row.status}
        </StatusBadge>
      </div>
      <p className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>{prettyPeriod(row.period)}</p>
      {children}
    </li>
  );
}

function PanelSkeleton() {
  return (
    <div className="space-y-3">
      {[0, 1].map((i) => (
        <div key={i} className="space-y-2">
          <div className="h-3.5 w-3/4 animate-pulse rounded" style={{ backgroundColor: 'var(--bg-subtle)' }} />
          <div className="h-3 w-1/2 animate-pulse rounded" style={{ backgroundColor: 'var(--bg-subtle)' }} />
        </div>
      ))}
    </div>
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

  useEffect(() => {
    let cancelled = false;
    const now = new Date();
    const getJson = <T,>(url: string): Promise<T | null> =>
      fetch(url).then((r) => (r.ok ? (r.json() as Promise<T>) : null)).catch(() => null);

    void Promise.all([
      fetchCurrentUser(),
      getJson<Dashboard>(`/api/workforce/my-dashboard?year=${now.getFullYear()}&month=${now.getMonth() + 1}`),
      getJson<{ data: HistoryRow[] }>('/api/workforce/my-approval-history'),
      getJson<{ holidays: Holiday[] }>(`/api/workforce/my-holidays?year=${now.getFullYear()}`),
      getJson<{ hidden?: string[] }>('/api/approvals/flow-access'),
    ]).then(([user, d, h, hol, flow]) => {
      if (cancelled) return;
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
  }, []);

  // The same list the sidebar shows for this login — until the login is known,
  // fall back to the full Services menu so the tiles do not pop in late.
  const leaves = useMemo(() => {
    const source = me ? navigationFor(me) : navigation;
    const services = source.find((m) => m.label === 'Services');
    return (services?.groups ?? [])
      .flatMap((g) => g.items)
      .filter((i) => !HEADER_LINKS.has(i.href) && !flowHidden.has(i.href) && (!me || canSeeLeaf(i, me)));
  }, [me, flowHidden]);

  const nextHoliday = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    return holidays.filter((h) => h.date.slice(0, 10) >= today).sort((a, b) => a.date.localeCompare(b.date))[0] ?? null;
  }, [holidays]);

  const ctx: Ctx = { dash, nextHoliday };

  const open = useMemo(() => (history ?? []).filter((r) => isOpenRequest(r.status)), [history]);
  // Pending requests of types the history feed has no rows for.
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

  // One number for the card and the list: the requests listed on the right plus
  // the types that list cannot show. Falls back to the dashboard feed's own
  // total when the history could not be read.
  const waiting = !dash
    ? 0
    : history
      ? open.length + untrackedTotal
      : Object.values(dash.requests).reduce((s, n) => s + (Number(n) || 0), 0);
  const leaveTotal = dash ? dash.leaveBalances.reduce((s, b) => s + b.available, 0) : 0;
  const leaveSplit = dash
    ? dash.leaveBalances.filter((b) => b.available > 0).slice(0, 4).map((b) => `${leaveShortName(b)}: ${num(b.available)}`)
    : [];
  const daysToHoliday = nextHoliday
    ? Math.round((Date.parse(nextHoliday.date.slice(0, 10)) - Date.parse(new Date().toISOString().slice(0, 10))) / 86_400_000)
    : null;

  return (
    // Capped and centred: on a very wide monitor the page keeps its shape
    // instead of stretching every card across the screen.
    <div className="mx-auto w-full max-w-[1440px] space-y-5">
      <PageHeader
        eyebrow="Self Service"
        title="My Services"
        description="Apply, check your balances, and follow every request in one place."
        actions={
          <Link
            href="/ess/approval-history"
            className="inline-flex h-9 items-center gap-2 rounded-full border px-4 text-sm font-semibold transition-colors hover:bg-[var(--bg-hover)]"
            style={{ borderColor: 'var(--border-main)', color: 'var(--text-secondary)', backgroundColor: 'var(--bg-card)' }}
          >
            <History className="h-4 w-4" aria-hidden />
            Approval history
          </Link>
        }
      />

      {/* One grid for the whole page: the balance cards and every row of tiles
          share the same columns (2 → 4, by the width of this column, not the
          screen), so their edges line up; requests sit in a rail on the right. */}
      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="@container min-w-0 space-y-5">
      {/* Two per row on phones (the shared KPIGrid stacks one per row, which
          pushed every service tile below the first screen). */}
      <div className={COLS_BALANCE}>
        <BalanceCard
          label="Waiting for approval"
          icon={Clock}
          color="var(--color-warning)"
          count={loading || !dash ? null : waiting}
          format={(n) => String(Math.round(n))}
          suffix={(n) => (n === 1 ? 'request' : 'requests')}
          subtitle={loading || !dash ? undefined : waiting === 0 ? 'Nothing pending' : 'Across all your requests'}
        />
        <BalanceCard
          label="Leave balance"
          icon={CalendarOff}
          color="var(--color-success)"
          count={loading || !dash ? null : leaveTotal}
          format={(n) => num(Math.round(n * 2) / 2)}
          suffix={(n) => (n === 1 ? 'day' : 'days')}
          subtitle={leaveSplit.length ? leaveSplit : undefined}
        />
        <BalanceCard
          label="Permission left"
          icon={Hourglass}
          color="var(--primary)"
          count={loading || !dash?.permission ? null : dash.permission.remainingHours}
          format={(n) => hrs(n)}
          subtitle={
            loading || !dash ? undefined : dash.permission ? `of ${hrs(dash.permission.freeHoursPerMonth)} this month` : 'Not enabled for you'
          }
        />
        <BalanceCard
          label="Comp-off available"
          icon={Gift}
          color="var(--color-info)"
          count={loading || !dash?.compOffBalance ? null : dash.compOffBalance.available}
          format={(n) => num(Math.round(n * 2) / 2)}
          suffix={(n) => (n === 1 ? 'day' : 'days')}
          subtitle={
            loading || !dash?.compOffBalance
              ? undefined
              : `Earned ${num(dash.compOffBalance.earned)} · Used ${num(dash.compOffBalance.used)}`
          }
        />
      </div>

      {failed && (
        <p className="rounded-xl border px-4 py-3 text-sm" style={{ borderColor: 'var(--border-main)', color: 'var(--text-muted)', backgroundColor: 'var(--bg-subtle)' }}>
          Your balances could not be loaded right now. The services below still open as usual.
        </p>
      )}

          {GROUPS.map((group) => {
            const items = leaves.filter((l) => (TILES[l.href] ?? FALLBACK_TILE).group === group.key);
            if (items.length === 0) return null;
            return (
              <section key={group.key}>
                <h2 className="mb-2.5 flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                  {group.title}
                  <span
                    className="rounded-full px-2 text-[11px] font-medium leading-5"
                    style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' }}
                  >
                    {items.length}
                  </span>
                </h2>
                <div className={COLS_TILES}>
                  {items.map((leaf) => (
                    <ServiceTile key={leaf.href} leaf={leaf} def={TILES[leaf.href] ?? FALLBACK_TILE} ctx={ctx} loading={loading} />
                  ))}
                </div>
              </section>
            );
          })}
        </div>

        {/* Rail: requests and the next holiday, beside the tiles on wide screens. */}
        <div className="space-y-5">
          <SectionCard title="Your open requests" count={loading || history === null ? undefined : open.length + untrackedTotal}>
            {loading ? (
              <PanelSkeleton />
            ) : history === null ? (
              <EmptyState mascot compact title="Requests not available" description="Your requests could not be loaded right now." />
            ) : open.length + untracked.length === 0 ? (
              <EmptyState mascot compact title="No requests waiting" description="Anything you apply for shows here until it is decided." />
            ) : (
              <ul>
                {open.slice(0, 5).map((row) => (
                  <RequestRow key={`${row.module}-${row.id}`} row={row}>
                    <div className="mt-2.5">
                      <RequestProgressInline row={row} />
                    </div>
                  </RequestRow>
                ))}
                {untracked.map((u) => (
                  <li key={u.key} className="border-t py-3 first:border-t-0 first:pt-0 last:pb-0" style={{ borderColor: 'var(--border-light)' }}>
                    <Link href={u.href} className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{u.label}</span>
                      <span className="flex items-center gap-2">
                        <StatusBadge tone="warning" dot>{u.count} pending</StatusBadge>
                        <ArrowRight className="h-4 w-4" style={{ color: 'var(--primary)' }} aria-hidden />
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            {!loading && open.length > 5 && (
              <Link href="/ess/approval-history" className="mt-3 block text-center text-xs font-semibold" style={{ color: 'var(--primary)' }}>
                View all {open.length}
              </Link>
            )}
          </SectionCard>

          <SectionCard title="Recently decided">
            {loading ? (
              <PanelSkeleton />
            ) : history === null ? (
              <EmptyState mascot compact title="Decisions not available" description="Your requests could not be loaded right now." />
            ) : decided.length === 0 ? (
              <EmptyState mascot compact title="No decisions yet" description="Approved and rejected requests show here." />
            ) : (
              <ul>
                {decided.map((row) => {
                  const why = row.hrRejectionReason ?? row.managerRejectionReason;
                  return (
                    <RequestRow key={`${row.module}-${row.id}`} row={row}>
                      {row.status === 'rejected' && why && (
                        <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
                          Reason: {why}
                        </p>
                      )}
                    </RequestRow>
                  );
                })}
              </ul>
            )}
          </SectionCard>

          {nextHoliday && (
            <SectionCard title="Next holiday">
              <div className="flex items-center gap-3">
                <div
                  className="grid h-14 w-14 shrink-0 place-items-center rounded-xl text-center leading-none"
                  style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}
                >
                  <div>
                    <div className="text-lg font-bold">{new Date(nextHoliday.date).toLocaleDateString('en-IN', { day: 'numeric', timeZone: 'UTC' })}</div>
                    <div className="mt-0.5 text-[10px] font-semibold uppercase tracking-wider">
                      {new Date(nextHoliday.date).toLocaleDateString('en-IN', { month: 'short', timeZone: 'UTC' })}
                    </div>
                  </div>
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{nextHoliday.name}</p>
                  <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                    {new Date(nextHoliday.date).toLocaleDateString('en-IN', { weekday: 'long', timeZone: 'UTC' })}
                    {daysToHoliday != null && (daysToHoliday === 0 ? ' · today' : daysToHoliday === 1 ? ' · tomorrow' : ` · in ${daysToHoliday} days`)}
                  </p>
                </div>
              </div>
            </SectionCard>
          )}
        </div>
      </div>
    </div>
  );
}
