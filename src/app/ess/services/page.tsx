/**
 * Services home (ESS) — one screen for everything under the Services menu:
 * today's punch status and balances at the top, one tile per service the
 * employee's role can see, and the requests still moving through approval.
 *
 * Read-only and self-service. It reuses three existing feeds — the employee
 * dashboard (`/api/workforce/my-dashboard`), the approval history
 * (`/api/workforce/my-approval-history`) and the holiday calendar
 * (`/api/workforce/my-holidays`) — and the same role rules as the sidebar
 * (`navigationFor`), so a service an admin hid for the role has no tile here.
 *
 * 2026-12-02: flat layout (white cards, tinted icons) replacing the 3D tiles:
 * punch status in the header, two-column tiles with a description and a fact +
 * action footer, and one "Requests Center" with Open / Recently decided tabs.
 * Every figure shown comes from the three feeds above — nothing is invented.
 */

'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  Award,
  BookOpen,
  CalendarDays,
  CalendarOff,
  Clock,
  CreditCard,
  Fingerprint,
  Gift,
  GraduationCap,
  HeartHandshake,
  History,
  Hourglass,
  IndianRupee,
  LayoutGrid,
  ListChecks,
  MapPin,
  Presentation,
  Timer,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { EmptyState, PageHeader, StatusBadge, type BadgeTone } from '@/components/ui';
import { navigation, type NavLeaf } from '@/components/layout/navigation';
import { canSeeLeaf, navigationFor, type NavViewer } from '@/components/layout/navAccess';
import { fetchCurrentUser } from '@/lib/currentUser';
import { leaveShortName } from '@/lib/leave/leaveNames';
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
/** Punch times from my-dashboard are stored as an IST wall clock in a UTC column — read them as-is, no browser-zone shift. */
const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });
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
  /** Holidays in the calendar this year (0 while loading or when none are set). */
  holidayCount: number;
}

interface TileStatus {
  /** Short figure beside the name ("1 day left"). */
  badge?: string;
  /** The fact on the left of the footer; `metaTone` colours it when it needs attention. */
  meta?: string;
  metaTone?: 'danger' | 'success';
  /** Replaces `meta` — a pending count, or today's punch. */
  chip?: { label: string; tone: BadgeTone };
  /** Red dot beside the name (not clocked in today). */
  dot?: boolean;
}

interface TileDef {
  group: 'leave' | 'attendance' | 'more';
  icon: LucideIcon;
  tone: Tone;
  /** What the page is for, in one or two lines. */
  desc: string;
  action: string;
  status: (c: Ctx) => TileStatus;
}

const pendingChip = (n: number | undefined): TileStatus['chip'] =>
  n && n > 0 ? { label: `${n} pending`, tone: 'warning' } : undefined;

const TILES: Record<string, TileDef> = {
  '/ess/leave': {
    group: 'leave', icon: CalendarOff, tone: 'success', action: 'Apply for leave',
    desc: 'Check your balances, see your leave history, and apply for leave.',
    status: ({ dash }) => {
      const left = dash ? dash.leaveBalances.reduce((s, b) => s + b.available, 0) : null;
      const types = dash
        ? dash.leaveBalances.filter((b) => b.available > 0).slice(0, 3).map((b) => `${leaveShortName(b)}: ${num(b.available)}`)
        : [];
      return {
        badge: left != null ? `${days(left)} left` : undefined,
        meta: types.length ? types.join(' · ') : undefined,
        chip: pendingChip(dash?.requests.leave),
      };
    },
  },
  '/ess/permission': {
    group: 'leave', icon: Hourglass, tone: 'accent', action: 'Request permission',
    desc: 'Short time off during the working day, counted in hours.',
    status: ({ dash }) => ({
      badge: dash?.permission ? `${hrs(dash.permission.remainingHours)} left` : undefined,
      meta: dash?.permission ? `Of ${hrs(dash.permission.freeHoursPerMonth)} this month` : undefined,
      chip: pendingChip(dash?.requests.permission),
    }),
  },
  '/ess/comp-off': {
    group: 'leave', icon: Gift, tone: 'warning', action: 'View balance',
    desc: 'Days earned for working on a weekly off or a holiday, and how you used them.',
    status: ({ dash }) => ({
      meta: dash?.compOffBalance ? `${days(dash.compOffBalance.available)} available` : undefined,
      chip: pendingChip(dash?.requests.compOff),
    }),
  },
  '/ess/leave-encashment': {
    group: 'leave', icon: IndianRupee, tone: 'violet', action: 'Request encashment',
    desc: 'Turn unused leave into pay, where your leave type allows it.',
    status: ({ dash }) => ({ chip: pendingChip(dash?.requests.encashment) }),
  },
  '/ess/holiday-calendar': {
    group: 'leave', icon: CalendarDays, tone: 'info', action: 'View calendar',
    desc: 'Company holidays for the year.',
    status: ({ nextHoliday, holidayCount }) => ({
      meta: nextHoliday
        ? `Next: ${shortDate(nextHoliday.date)}`
        : holidayCount > 0
          ? `${holidayCount} this year`
          : undefined,
    }),
  },
  '/ess/attendance': {
    group: 'attendance', icon: ListChecks, tone: 'info', action: 'View attendance',
    desc: 'Your daily punches, working hours and monthly record.',
    status: ({ dash }) => {
      const s = dash?.month?.summary;
      return { meta: s?.presentDays != null ? `${num(s.presentDays)} present this month` : undefined };
    },
  },
  '/ess/attendance-punch': {
    group: 'attendance', icon: Timer, tone: 'success', action: 'Open clock',
    desc: 'Clock in and out from here when your role allows it.',
    status: ({ dash }) => {
      const t = dash?.today;
      if (t?.outTime) return { chip: { label: `Clocked out ${clock(t.outTime)}`, tone: 'neutral' } };
      if (t?.inTime) return { chip: { label: `Clocked in ${clock(t.inTime)}`, tone: 'success' } };
      return dash ? { meta: 'Not clocked in today', metaTone: 'danger', dot: true } : {};
    },
  },
  '/ess/mis-punch': {
    group: 'attendance', icon: Fingerprint, tone: 'danger', action: 'Raise a request',
    desc: 'Fix a missed or wrong punch on a past day.',
    status: ({ dash }) => ({ chip: pendingChip(dash?.requests.mispunch) }),
  },
  '/ess/ot-request': {
    group: 'attendance', icon: Clock, tone: 'warning', action: 'Claim overtime',
    desc: 'Claim overtime that your punches do not show.',
    status: ({ dash }) => ({ chip: pendingChip(dash?.requests.otRequest) }),
  },
  '/ess/shift-change': {
    group: 'attendance', icon: ArrowLeftRight, tone: 'accent', action: 'View requests',
    desc: 'Ask to work a different shift on a day.',
    status: ({ dash }) => ({
      meta: dash?.today?.shiftMaster ? `Today: ${dash.today.shiftMaster.name}` : undefined,
      chip: pendingChip(dash?.requests.shiftChange),
    }),
  },
  '/ess/remote-field': {
    group: 'attendance', icon: MapPin, tone: 'success', action: 'Apply WFH / OD',
    desc: 'Work from home, on-duty travel and site visits.',
    status: ({ dash }) => ({ chip: pendingChip((dash?.requests.wfh ?? 0) + (dash?.requests.onDuty ?? 0)) }),
  },
  '/ess/learning': {
    group: 'more', icon: GraduationCap, tone: 'success', action: 'Open learning',
    desc: 'Your next step, learning paths, and what is due.',
    status: () => ({}),
  },
  '/ess/my-skills': {
    group: 'more', icon: Award, tone: 'accent', action: 'View skills',
    desc: 'Your skill levels against what your job needs.',
    status: () => ({}),
  },
  '/ess/my-trainings': {
    group: 'more', icon: Presentation, tone: 'info', action: 'Open trainings',
    desc: 'Classroom trainings you are nominated for, and their assessments.',
    status: () => ({}),
  },
  '/ess/my-courses': {
    group: 'more', icon: BookOpen, tone: 'info', action: 'Open courses',
    desc: 'Online courses assigned to you or chosen by you.',
    status: () => ({}),
  },
  '/ess/my-interviews': {
    group: 'more', icon: Users, tone: 'accent', action: 'Open interviews',
    desc: 'Interviews you are asked to take.',
    status: () => ({}),
  },
  '/ess/loans': {
    group: 'more', icon: CreditCard, tone: 'success', action: 'View loans',
    desc: 'Loans and salary advances, and what is left to repay.',
    status: ({ dash }) => ({ chip: pendingChip(dash?.requests.loan) }),
  },
  '/ess/benefits': {
    group: 'more', icon: HeartHandshake, tone: 'danger', action: 'View benefits',
    desc: 'Your benefits and claims.',
    status: () => ({}),
  },
};

const FALLBACK_TILE: TileDef = { group: 'more', icon: LayoutGrid, tone: 'accent', desc: '', action: 'Open', status: () => ({}) };

const GROUPS: { key: TileDef['group']; title: string }[] = [
  { key: 'leave', title: 'Leave and time off' },
  { key: 'attendance', title: 'Attendance' },
  { key: 'more', title: 'Loans, benefits and learning' },
];

/**
 * Columns by the width of the left column (container query), not the screen:
 * balance cards 2 → 4, tiles 1 → 2 with the same gaps, so two tiles always sit
 * under four balance cards.
 */
const COLS_BALANCE = 'grid grid-cols-2 gap-3 @2xl:grid-cols-4 @4xl:gap-4';
const COLS_TILES = 'grid grid-cols-1 gap-3 @xl:grid-cols-2 @4xl:gap-4';

/** Pages reached from the header instead of a tile. */
const HEADER_LINKS = new Set(['/ess/services', '/ess/approval-history']);
const PUNCH_HREF = '/ess/attendance-punch';

const CARD = 'rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] shadow-sm';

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

/** Today's punch, with the way to the clock — sits in the page header. */
function PunchStatus({ dash, loading, canPunch }: { dash: Dashboard | null; loading: boolean; canPunch: boolean }) {
  if (loading || !dash) return null;
  const t = dash.today;
  const state = t?.outTime
    ? { label: `Clocked out ${clock(t.outTime)}`, color: 'var(--text-secondary)', dot: 'var(--text-muted)', button: 'Open clock' }
    : t?.inTime
      ? { label: `Clocked in ${clock(t.inTime)}`, color: 'var(--color-success)', dot: 'var(--color-success)', button: 'Punch out' }
      : { label: 'Not clocked in', color: 'var(--color-danger)', dot: 'var(--color-danger)', button: 'Punch in' };
  const today = new Date().toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
  return (
    <div className={`flex items-center gap-3 py-1.5 pl-3.5 pr-1.5 ${CARD}`}>
      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: state.dot }} aria-hidden />
      <div className="min-w-0 leading-tight">
        <p className="text-sm font-semibold" style={{ color: state.color }}>{state.label}</p>
        <p className="truncate text-xs" style={{ color: 'var(--text-muted)' }}>
          {t?.shiftMaster ? `Shift: ${t.shiftMaster.name}` : today}
        </p>
      </div>
      {canPunch && (
        <Link
          href={PUNCH_HREF}
          className="inline-flex h-9 shrink-0 items-center gap-2 rounded-xl px-3.5 text-sm font-semibold transition-colors hover:bg-[var(--primary-hover)]"
          style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-foreground, #fff)' }}
        >
          <Fingerprint className="h-4 w-4" aria-hidden />
          {state.button}
        </Link>
      )}
    </div>
  );
}

/** Flat balance card: the figure on the left, a tinted icon on the right. */
function BalanceCard({
  label,
  icon: Icon,
  tone,
  count,
  format,
  suffix,
  subtitle,
}: {
  label: string;
  icon: LucideIcon;
  tone: Tone;
  /** null while loading or when there is nothing to show (renders a dash). */
  count: number | null;
  format: (n: number) => string;
  suffix?: (n: number) => string;
  /** One line, or several short chips (one per leave type). */
  subtitle?: string | string[];
}) {
  const shown = useCountUp(count);
  const c = TONE[tone];
  return (
    <div className={`flex items-center justify-between gap-3 p-4 ${CARD}`}>
      <div className="min-w-0">
        <p className="text-xs font-medium sm:text-[13px]" style={{ color: 'var(--text-secondary)' }}>{label}</p>
        <p className="mt-1.5 text-[26px] font-semibold leading-none tracking-tight" style={{ color: 'var(--text-primary)' }}>
          {shown == null || count == null ? '—' : format(shown)}
          {count != null && suffix && (
            <span className="ml-1.5 text-xs font-medium" style={{ color: 'var(--text-muted)' }}>{suffix(count)}</span>
          )}
        </p>
        {Array.isArray(subtitle) ? (
          <ul className="mt-2 flex min-h-5 flex-wrap gap-1.5">
            {subtitle.map((line) => (
              <li
                key={line}
                className="whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-medium"
                style={{ backgroundColor: c.bg, color: c.fg }}
              >
                {line}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 min-h-5 truncate text-xs" style={{ color: 'var(--text-muted)' }} title={subtitle}>
            {subtitle}
          </p>
        )}
      </div>
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl" style={{ backgroundColor: c.bg, color: c.fg }}>
        <Icon className="h-5 w-5" aria-hidden />
      </span>
    </div>
  );
}

function ServiceTile({ leaf, def, ctx, loading, wide }: { leaf: NavLeaf; def: TileDef; ctx: Ctx; loading: boolean; wide: boolean }) {
  const Icon = def.icon;
  const tone = TONE[def.tone];
  const status = def.status(ctx);
  return (
    <Link
      href={leaf.href}
      className={`group flex flex-col p-4 transition duration-150 hover:-translate-y-0.5 hover:border-[var(--primary)] hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 motion-reduce:transform-none ${CARD} ${wide ? '@xl:col-span-2' : ''}`}
      style={{ outlineColor: 'var(--primary)' }}
    >
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl" style={{ backgroundColor: tone.bg, color: tone.fg }}>
          <Icon className="h-5 w-5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[15px] font-semibold leading-snug" style={{ color: 'var(--text-primary)' }}>
            {leaf.label}
            {status.badge && (
              <span className="whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-medium" style={{ backgroundColor: tone.bg, color: tone.fg }}>
                {status.badge}
              </span>
            )}
            {status.dot && <span className="h-2 w-2 rounded-full" style={{ backgroundColor: 'var(--color-danger)' }} aria-hidden />}
          </p>
          {def.desc && (
            <p className="mt-1 line-clamp-2 text-[13px] leading-snug" style={{ color: 'var(--text-secondary)' }}>
              {def.desc}
            </p>
          )}
        </div>
      </div>
      {/* Fact on the left, action on the right; pinned to the bottom so every
          tile in a row ends on the same line. */}
      <div className="mt-auto pt-3">
        <div className="flex items-center justify-between gap-3 border-t pt-3 text-xs" style={{ borderColor: 'var(--border-light)' }}>
          <span className="min-w-0 truncate" style={{ color: status.metaTone ? `var(--color-${status.metaTone})` : 'var(--text-muted)' }}>
            {status.chip ? (
              <StatusBadge tone={status.chip.tone} dot>{status.chip.label}</StatusBadge>
            ) : status.meta ? (
              status.meta
            ) : loading ? (
              <span className="block h-3 w-24 animate-pulse rounded" style={{ backgroundColor: 'var(--bg-subtle)' }} />
            ) : null}
          </span>
          <span className="inline-flex shrink-0 items-center gap-1.5 font-semibold" style={{ color: 'var(--primary)' }}>
            {def.action}
            <ArrowRight className="h-4 w-4 transition-transform duration-150 group-hover:translate-x-0.5" aria-hidden />
          </span>
        </div>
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

type RequestTab = 'open' | 'decided';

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
  const [tab, setTab] = useState<RequestTab>('open');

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

  const ctx: Ctx = { dash, nextHoliday, holidayCount: holidays.length };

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

  const canPunch = leaves.some((l) => l.href === PUNCH_HREF);
  const canSeeHolidays = leaves.some((l) => l.href === '/ess/holiday-calendar');
  const openCount = open.length + untrackedTotal;
  const tabs: { key: RequestTab; label: string; count: number | null }[] = [
    { key: 'open', label: 'Open requests', count: loading || history === null ? null : openCount },
    { key: 'decided', label: 'Recently decided', count: loading || history === null ? null : decided.length },
  ];

  return (
    // Capped and centred: on a very wide monitor the page keeps its shape
    // instead of stretching every card across the screen.
    <div className="mx-auto w-full max-w-[1440px] space-y-5">
      <PageHeader
        eyebrow="Self Service"
        title="My Services"
        description="Apply, check your balances, and follow every request in one place."
        actions={
          <div className="flex flex-wrap items-center justify-end gap-2.5">
            <PunchStatus dash={dash} loading={loading} canPunch={canPunch} />
            <Link
              href="/ess/approval-history"
              className="inline-flex h-10 items-center gap-2 rounded-xl border px-4 text-sm font-semibold transition-colors hover:bg-[var(--bg-hover)]"
              style={{ borderColor: 'var(--border-main)', color: 'var(--text-secondary)', backgroundColor: 'var(--bg-card)' }}
            >
              <History className="h-4 w-4" aria-hidden />
              Approval history
            </Link>
          </div>
        }
      />

      {/* Left: balances and the service tiles. Right: requests and the next
          holiday, beside the tiles on wide screens and below them otherwise. */}
      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="@container min-w-0 space-y-6">
          {/* Two per row on phones (the shared KPIGrid stacks one per row, which
              pushed every service tile below the first screen). */}
          <div className={COLS_BALANCE}>
            <BalanceCard
              label="Waiting for approval"
              icon={Clock}
              tone="warning"
              count={loading || !dash ? null : waiting}
              format={(n) => String(Math.round(n))}
              suffix={(n) => (n === 1 ? 'request' : 'requests')}
              subtitle={loading || !dash ? undefined : waiting === 0 ? 'Nothing pending' : 'Still in review'}
            />
            <BalanceCard
              label="Leave balance"
              icon={CalendarOff}
              tone="success"
              count={loading || !dash ? null : leaveTotal}
              format={(n) => num(Math.round(n * 2) / 2)}
              suffix={(n) => (n === 1 ? 'day available' : 'days available')}
              subtitle={leaveSplit.length ? leaveSplit : undefined}
            />
            <BalanceCard
              label="Permission left"
              icon={Hourglass}
              tone="accent"
              count={loading || !dash?.permission ? null : dash.permission.remainingHours}
              format={(n) => hrs(n)}
              subtitle={
                loading || !dash ? undefined : dash.permission ? `Of ${hrs(dash.permission.freeHoursPerMonth)} this month` : 'Not enabled for you'
              }
            />
            <BalanceCard
              label="Comp-off available"
              icon={Gift}
              tone="info"
              count={loading || !dash ? null : (dash.compOffBalance?.available ?? 0)}
              format={(n) => num(Math.round(n * 2) / 2)}
              suffix={(n) => (n === 1 ? 'day' : 'days')}
              subtitle={
                loading || !dash
                  ? undefined
                  : dash.compOffBalance
                    ? `Earned ${num(dash.compOffBalance.earned)} · Used ${num(dash.compOffBalance.used)}`
                    : 'None earned yet'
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
                <h2 className="mb-3 flex items-center gap-2.5 text-lg font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
                  {group.title}
                  <span
                    className="rounded-full px-2.5 text-[11px] font-medium leading-5"
                    style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
                  >
                    {items.length} {items.length === 1 ? 'service' : 'services'}
                  </span>
                </h2>
                <div className={COLS_TILES}>
                  {items.map((leaf, i) => (
                    <ServiceTile
                      key={leaf.href}
                      leaf={leaf}
                      def={TILES[leaf.href] ?? FALLBACK_TILE}
                      ctx={ctx}
                      loading={loading}
                      // An odd one out takes the whole row instead of leaving a gap beside it.
                      wide={items.length % 2 === 1 && i === items.length - 1}
                    />
                  ))}
                </div>
              </section>
            );
          })}
        </div>

        <div className="space-y-5">
          <section className={`p-4 ${CARD}`} aria-label="Requests Center">
            <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>Requests Center</h2>
            <div role="tablist" aria-label="Requests" className="mt-3 grid grid-cols-2 gap-1 rounded-xl p-1" style={{ backgroundColor: 'var(--bg-subtle)' }}>
              {tabs.map((t) => {
                const on = tab === t.key;
                return (
                  <button
                    key={t.key}
                    type="button"
                    role="tab"
                    aria-selected={on}
                    onClick={() => setTab(t.key)}
                    className={`rounded-lg px-2 py-1.5 text-xs font-semibold leading-tight transition-colors ${on ? 'shadow-sm' : 'hover:bg-[var(--bg-hover)]'}`}
                    style={{
                      backgroundColor: on ? 'var(--bg-card)' : 'transparent',
                      color: on ? 'var(--text-primary)' : 'var(--text-secondary)',
                    }}
                  >
                    {t.label}
                    {t.count != null && <span className="ml-1 font-medium" style={{ color: 'var(--text-muted)' }}>({t.count})</span>}
                  </button>
                );
              })}
            </div>

            <div role="tabpanel" className="mt-4">
              {loading ? (
                <PanelSkeleton />
              ) : history === null ? (
                <EmptyState mascot compact title="Requests not available" description="Your requests could not be loaded right now." />
              ) : tab === 'open' ? (
                open.length + untracked.length === 0 ? (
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
                )
              ) : decided.length === 0 ? (
                <EmptyState compact title="No decisions yet" description="Approved and rejected requests show here." />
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
            </div>

            <div className="mt-4 flex items-center justify-between gap-2 border-t pt-3 text-xs" style={{ borderColor: 'var(--border-light)' }}>
              <span style={{ color: 'var(--text-muted)' }}>
                {!loading && tab === 'open' && open.length > 5 ? `Showing 5 of ${open.length}` : 'Every request and its steps'}
              </span>
              <Link href="/ess/approval-history" className="inline-flex shrink-0 items-center gap-1.5 font-semibold" style={{ color: 'var(--primary)' }}>
                Approval history
                <ArrowRight className="h-4 w-4" aria-hidden />
              </Link>
            </div>
          </section>

          {nextHoliday && (
            <section className={`p-4 ${CARD}`} aria-label="Upcoming holiday">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>Upcoming holiday</h2>
                {daysToHoliday != null && (
                  <span className="rounded-full px-2.5 text-[11px] font-semibold leading-5" style={{ backgroundColor: 'var(--color-info-bg)', color: 'var(--color-info)' }}>
                    {daysToHoliday === 0 ? 'Today' : daysToHoliday === 1 ? 'Tomorrow' : `In ${daysToHoliday} days`}
                  </span>
                )}
              </div>
              <div className="mt-3 flex items-center gap-3">
                <div
                  className="grid h-14 w-14 shrink-0 place-items-center rounded-xl text-center leading-none"
                  style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}
                >
                  <div>
                    <div className="text-[10px] font-semibold uppercase tracking-wider">
                      {new Date(nextHoliday.date).toLocaleDateString('en-IN', { month: 'short', timeZone: 'UTC' })}
                    </div>
                    <div className="mt-0.5 text-lg font-bold">{new Date(nextHoliday.date).toLocaleDateString('en-IN', { day: 'numeric', timeZone: 'UTC' })}</div>
                  </div>
                </div>
                <div className="min-w-0">
                  <p className="truncate text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>{nextHoliday.name}</p>
                  <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                    {new Date(nextHoliday.date).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })}
                  </p>
                </div>
              </div>
              {canSeeHolidays && (
                <div className="mt-3 flex justify-end border-t pt-3 text-xs" style={{ borderColor: 'var(--border-light)' }}>
                  <Link href="/ess/holiday-calendar" className="inline-flex items-center gap-1.5 font-semibold" style={{ color: 'var(--primary)' }}>
                    View calendar
                    <ArrowRight className="h-4 w-4" aria-hidden />
                  </Link>
                </div>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
