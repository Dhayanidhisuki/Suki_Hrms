'use client';

/**
 * Building blocks of the ESS Services home (`/ess/services`): a blue welcome
 * panel with today's punch and round quick actions, a row of number cards,
 * the Leave card (mini calendar + balances) and the service lists — one row
 * per service with a coloured icon tile and a live-fact pill.
 *
 * Presentational only: every figure arrives as props from the page, which
 * reads existing self-service feeds. A card never invents a number — when a
 * figure is not available it shows a plain hint instead.
 */

import Link from 'next/link';
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  Award,
  BellRing,
  BookOpen,
  CalendarCheck,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  CircleAlert,
  Clock,
  CreditCard,
  Fingerprint,
  Gift,
  GraduationCap,
  HeartHandshake,
  Hourglass,
  Inbox,
  IndianRupee,
  LayoutGrid,
  ListChecks,
  MapPin,
  PartyPopper,
  Presentation,
  UserRound,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { dayStatus } from '@/lib/attendanceDayStatus';
import { leaveShortName } from '@/lib/leave/leaveNames';

// ── Data the page hands in ───────────────────────────────────────────────────

export interface LeaveBal {
  code: string;
  name: string;
  available: number;
  total: number;
  used: number;
  pendingApproval: number;
}

/**
 * Leave balances as the Leave page shows them. Comp-Off is spent from its own
 * running ledger (CompOffBalance), not from LeaveBalance, so a COMPOFF
 * LeaveBalance row never goes down when a comp-off is taken. Swap its numbers
 * for the ledger's, or Services counts used comp-offs as still left.
 */
export function leaveRows(d: Pick<Dashboard, 'leaveBalances' | 'compOffBalance'> | null | undefined): LeaveBal[] {
  if (!d) return [];
  return d.leaveBalances.map((b) =>
    b.code.toUpperCase() === 'COMPOFF'
      ? d.compOffBalance
        ? { ...b, available: d.compOffBalance.available, total: d.compOffBalance.earned, used: d.compOffBalance.used }
        : { ...b, available: 0 }
      : b,
  );
}

export interface DayRow {
  date: string;
  status: string;
  inTime: string | null;
  outTime: string | null;
  workingMinutes: number;
  earlyOutMinutes: number;
  otMinutesCalculated: number;
  otMinutesApproved: number | null;
  requestLabel: string | null;
}

export interface Dashboard {
  profile?: { firstName: string | null; name?: string | null; photoPath?: string | null } | null;
  today: (DayRow & { shiftMaster: { code: string; name: string } | null }) | null;
  month: { days: DayRow[]; summary: { presentDays?: number; absentDays?: number } | null };
  leaveBalances: LeaveBal[];
  permission: { freeHoursPerMonth: number; pendingHours: number; usedHours: number; remainingHours: number } | null;
  compOffBalance: { available: number; earned: number; used: number } | null;
  requests: Record<string, number>;
  serviceRecords?: {
    wfh?: { approvedDaysYear: number; pendingNow: number };
    onDuty?: { approvedDaysYear: number; pendingNow: number };
    ot?: { approvedHoursYear: number; pendingNow: number };
  };
}

export interface Holiday {
  id: number;
  date: string;
  name: string;
}

/** Optional feeds for the "Growth & more" cards — null / undefined while loading. */
export interface GrowthData {
  learning: {
    overallPct: number;
    nextStep: { title: string; pct: number } | null;
    courses: { title: string; pct: number }[];
    cards?: { activeCourses: number; skillsTotal: number; skillGaps: number };
  } | null;
  skills: { met: string[]; total: number } | null;
  training: { title: string; date: string; startTime: string | null } | null | undefined;
  interviews: { count: number; next: { date: string; startTime: string | null } | null } | null;
  loan: { name: string; outstanding: number; principal: number } | null | undefined;
  benefits: string[] | null;
}

export interface CardCtx {
  dash: Dashboard | null;
  loading: boolean;
  holidays: Holiday[];
  growth: GrowthData;
  /** Today as yyyy-mm-dd in the browser's zone. */
  todayKey: string;
  canPunch: boolean;
  /** Service pages this login can open. */
  visible: Set<string>;
}

// ── Formatting ───────────────────────────────────────────────────────────────

/** Decimal hours → "30 min" / "1h 30m". */
export function hrs(hours: number): string {
  const total = Math.round(Number(hours) * 60);
  if (!Number.isFinite(total)) return '—';
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}
export const num = (n: number) => Number(Number(n).toFixed(2)).toString();
export const days = (n: number) => `${num(n)} ${Number(n) === 1 ? 'day' : 'days'}`;
/** Punch times are an IST wall clock stored in a UTC column — read them as-is. */
export const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });
export const dayMonth = (iso: string) =>
  new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
const pct = (part: number, whole: number) => (whole > 0 ? Math.max(0, Math.min(100, (part / whole) * 100)) : 0);

/** The latest past day this month with an in-punch or out-punch missing. */
export function lastMissedPunch(dash: Dashboard | null, todayKey: string): DayRow | null {
  return (
    [...(dash?.month.days ?? [])]
      .filter((d) => d.date.slice(0, 10) < todayKey && (dayStatus(d) === 'missing-punch' || !!d.inTime !== !!d.outTime))
      .sort((a, b) => b.date.localeCompare(a.date))[0] ?? null
  );
}

// ── Tones (shared tokens only) ───────────────────────────────────────────────

export type Tone = 'accent' | 'success' | 'warning' | 'danger' | 'info' | 'violet';

export const TONE: Record<Tone, { bg: string; fg: string }> = {
  accent: { bg: 'var(--primary-light)', fg: 'var(--primary)' },
  success: { bg: 'var(--color-success-bg)', fg: 'var(--color-success)' },
  warning: { bg: 'var(--color-warning-bg)', fg: 'var(--color-warning)' },
  danger: { bg: 'var(--color-danger-bg)', fg: 'var(--color-danger)' },
  info: { bg: 'var(--color-info-bg)', fg: 'var(--color-info)' },
  violet: { bg: 'color-mix(in srgb, var(--primary) 12%, var(--bg-subtle))', fg: 'var(--primary-hover)' },
};

// ── Building blocks ──────────────────────────────────────────────────────────

/** Soft white panel — large radius, light shadow, no heavy outline. */
export const PANEL = 'rounded-3xl bg-[var(--bg-card)] shadow-[0_1px_2px_rgb(15_23_42/0.04),0_8px_24px_-12px_rgb(15_23_42/0.12)] ring-1 ring-[var(--border-light)]';

const CARD = `flex flex-col justify-between gap-3 p-4 sm:gap-4 sm:p-5 ${PANEL}`;

const FOCUS = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]';

/** Rounded-square tinted tile behind an icon. */
function IconTile({ icon: Icon, tone, small }: { icon: LucideIcon; tone: Tone; small?: boolean }) {
  const t = TONE[tone];
  return (
    <span
      className={`grid shrink-0 place-items-center ${small ? 'h-10 w-10 rounded-xl' : 'h-10 w-10 rounded-xl sm:h-12 sm:w-12 sm:rounded-2xl'}`}
      style={{ backgroundColor: t.bg, color: t.fg }}
    >
      <Icon className={small ? 'h-5 w-5' : 'h-5 w-5 sm:h-[22px] sm:w-[22px]'} aria-hidden />
    </span>
  );
}

export function Skel({ className }: { className: string }) {
  return <span className={`block animate-pulse rounded ${className}`} style={{ backgroundColor: 'var(--bg-subtle)' }} />;
}

function Metric({ children }: { children: ReactNode }) {
  return (
    <span className="min-w-0 truncate text-[22px] font-bold leading-7 tracking-tight tabular-nums" style={{ color: 'var(--text-primary)' }}>
      {children}
    </span>
  );
}

function PrimaryAction({ href, label }: { href: string; label: string; trailing?: boolean }) {
  return (
    <Link
      href={href}
      className={`inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full px-6 text-sm font-bold transition-colors duration-150 bg-[var(--primary)] text-[var(--primary-foreground,#fff)] hover:bg-[var(--primary-hover)] ${FOCUS}`}
    >
      {label}
      <ArrowRight className="h-[18px] w-[18px]" aria-hidden />
    </Link>
  );
}

function Head({ icon, tone, title, sub, aside }: { icon: LucideIcon; tone: Tone; title: string; sub?: ReactNode; aside?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <div className="flex min-w-0 items-center gap-3">
        <IconTile icon={icon} tone={tone} small />
        <div className="min-w-0">
          <h3 className="text-base font-bold leading-snug tracking-tight" style={{ color: 'var(--text-primary)' }}>{title}</h3>
          {sub && <p className="text-sm leading-snug" style={{ color: 'var(--text-muted)' }}>{sub}</p>}
        </div>
      </div>
      {aside}
    </div>
  );
}

/** Outlined status pill — the live fact at the end of a service row. */
function FactPill({ children, tone }: { children: ReactNode; tone?: Tone }) {
  const t = tone ? TONE[tone] : null;
  return (
    <span
      className="max-w-[7.5rem] shrink-0 truncate rounded-full border px-2.5 py-1 text-[11px] font-semibold tabular-nums sm:max-w-[11rem] sm:px-3 sm:text-xs"
      style={
        t
          ? { backgroundColor: t.bg, color: t.fg, borderColor: `color-mix(in srgb, ${t.fg} 35%, transparent)` }
          : { backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)', borderColor: 'var(--border-main)' }
      }
    >
      {children}
    </span>
  );
}

// ── Hero: welcome, today's punch and quick actions ───────────────────────────

/** Ticks every second once mounted (nothing on the server render). */
function useNow(): Date | null {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    const tick = () => setNow(new Date());
    const first = window.setTimeout(tick, 0);
    const id = window.setInterval(tick, 1000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(id);
    };
  }, []);
  return now;
}

/** "now" as an IST wall clock in a UTC Date, to compare with punch times. */
const istWall = (d: Date) => d.getTime() + 330 * 60_000;

export interface Reminder {
  key: string;
  text: string;
  cta: string;
  href: string;
}

const GLASS = 'border border-white/25 bg-white/10 backdrop-blur-sm';

const QUICK: { href: string; label: string; icon: LucideIcon }[] = [
  { href: '/ess/leave', label: 'Apply Leave', icon: CalendarCheck },
  { href: '/ess/permission', label: 'Permission', icon: Hourglass },
  { href: '/ess/mis-punch', label: 'Fix Punch', icon: CircleAlert },
  { href: '/ess/ot-request', label: 'Claim OT', icon: Clock },
  { href: '/ess/remote-field', label: 'WFH / OD', icon: MapPin },
  { href: '/ess/comp-off', label: 'Comp-Off', icon: Gift },
  { href: '/ess/holiday-calendar', label: 'Holidays', icon: PartyPopper },
];

/** Analog clock face in white on the blue panel; hands follow the live time. */
function ClockFace({ now }: { now: Date | null }) {
  const h = now ? (now.getHours() % 12) + now.getMinutes() / 60 : 10;
  const m = now ? now.getMinutes() + now.getSeconds() / 60 : 10;
  const sec = now ? now.getSeconds() : 0;
  const hand = (deg: number, len: number, width: number, opacity = 1) => (
    <line
      x1="36"
      y1="36"
      x2="36"
      y2={36 - len}
      stroke="white"
      strokeOpacity={opacity}
      strokeWidth={width}
      strokeLinecap="round"
      transform={`rotate(${deg} 36 36)`}
    />
  );
  return (
    <svg viewBox="0 0 72 72" className="h-12 w-12 shrink-0 sm:h-[72px] sm:w-[72px]" role="img" aria-label="Clock">
      <circle cx="36" cy="36" r="34" fill="white" fillOpacity="0.12" stroke="white" strokeOpacity="0.55" strokeWidth="2" />
      {Array.from({ length: 12 }, (_, i) => (
        <line
          key={i}
          x1="36"
          y1="6"
          x2="36"
          y2={i % 3 === 0 ? 12 : 9}
          stroke="white"
          strokeOpacity={i % 3 === 0 ? 0.9 : 0.5}
          strokeWidth={i % 3 === 0 ? 2 : 1.5}
          strokeLinecap="round"
          transform={`rotate(${i * 30} 36 36)`}
        />
      ))}
      {hand(h * 30, 15, 3.5)}
      {hand(m * 6, 23, 2.5)}
      {now && hand(sec * 6, 26, 1, 0.7)}
      <circle cx="36" cy="36" r="2.5" fill="white" />
    </svg>
  );
}

export function Hero({ c, reminders }: { c: CardCtx; reminders: Reminder[] }) {
  const now = useNow();
  const t = c.dash?.today;
  const state = t?.outTime ? 'out' : t?.inTime ? 'in' : 'none';
  const workedMin = !t
    ? 0
    : t.outTime
      ? t.workingMinutes || Math.max(0, (Date.parse(t.outTime) - Date.parse(t.inTime ?? t.outTime)) / 60_000)
      : t.inTime && now
        ? Math.max(0, (istWall(now) - Date.parse(t.inTime)) / 60_000)
        : 0;
  const hour = now?.getHours() ?? 9;
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const profile = c.dash?.profile;
  const name = profile?.firstName;
  const initials = (profile?.name ?? name ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');
  const line = c.loading
    ? '\u00a0'
    : !c.dash
      ? 'Your services are ready below.'
      : state === 'in'
        ? 'You are clocked in. Have a good shift.'
        : state === 'out'
          ? 'You have clocked out for the day.'
          : 'You have not clocked in yet today.';
  const actions = [
    ...(c.canPunch
      ? [{ href: '/ess/attendance-punch', label: state === 'in' ? 'Punch Out' : state === 'out' ? 'Open Clock' : 'Punch In', icon: Fingerprint, strong: true }]
      : []),
    ...QUICK.filter((q) => c.visible.has(q.href)).map((q) => ({ ...q, strong: false })),
  ].slice(0, 7);
  return (
    <section
      aria-label="Today"
      className="relative overflow-hidden rounded-3xl p-4 text-white shadow-[0_18px_40px_-18px_var(--primary)] sm:p-6"
      style={{ backgroundImage: 'linear-gradient(135deg, var(--primary), var(--primary-hover))' }}
    >
      {/* Soft light shapes, decoration only. */}
      <span className="pointer-events-none absolute -right-16 -top-24 h-64 w-64 rounded-full bg-white/10" aria-hidden />
      <span className="pointer-events-none absolute -bottom-28 right-40 h-56 w-56 rounded-full bg-white/5" aria-hidden />

      <div className="relative flex flex-wrap items-center gap-2 sm:gap-2.5">
        {profile?.photoPath ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={profile.photoPath} alt={profile.name ?? name ?? 'You'} className="h-10 w-10 rounded-full object-cover ring-2 ring-white/70 sm:h-12 sm:w-12" />
        ) : (
          <span className="grid h-10 w-10 place-items-center rounded-full bg-white text-sm font-bold text-[var(--primary)] ring-2 ring-white/70 sm:h-12 sm:w-12 sm:text-base" aria-hidden>
            {initials || <UserRound className="h-6 w-6" />}
          </span>
        )}
        <span className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-semibold tabular-nums sm:h-10 sm:gap-2 sm:px-4 sm:text-sm ${GLASS}`}>
          <CalendarDays className="h-4 w-4" aria-hidden />
          {now ? now.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }) : ' '}
        </span>
        {t?.shiftMaster && (
          <span className={`inline-flex h-8 max-w-[9rem] items-center truncate rounded-full px-3 text-xs font-semibold sm:h-10 sm:max-w-[14rem] sm:px-4 sm:text-sm ${GLASS}`}>
            {t.shiftMaster.name}
          </span>
        )}
      </div>

      <div className="relative mt-4 flex flex-wrap items-center justify-between gap-x-8 gap-y-3.5 sm:mt-5 sm:gap-y-5">
        <div className="min-w-0">
          <h1 className="text-[22px] font-semibold leading-tight tracking-tight sm:text-[32px]">
            {greet}
            {name ? `, ${name}` : ''}.
          </h1>
          <p className="mt-0.5 text-sm text-white/75 sm:mt-1 sm:text-base">{line}</p>
        </div>

        <div className="grid w-full grid-cols-[auto_minmax(0,1fr)] items-stretch gap-2.5 sm:flex sm:w-auto sm:flex-wrap sm:gap-3">
          {/* Live clock: analog face with the time beside it. */}
          <div className={`flex items-center gap-2.5 rounded-2xl px-3 py-2.5 sm:gap-3.5 sm:px-4 sm:py-3 ${GLASS}`}>
            <ClockFace now={now} />
            <div>
              <p className="hidden text-xs font-semibold uppercase tracking-wider text-white/70 sm:block">Time now</p>
              <p className="whitespace-nowrap text-base font-semibold leading-6 tracking-tight tabular-nums sm:text-2xl sm:leading-8">
                {now ? now.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true }).toUpperCase() : '\u00a0'}
              </p>
              <p className="text-[11px] font-medium tabular-nums text-white/70 sm:text-xs">
                {now ? `${String(now.getSeconds()).padStart(2, '0')} sec` : '\u00a0'}
              </p>
            </div>
          </div>

          {/* Hours worked today, on a track from clock-in to clock-out. */}
          <div className={`flex min-w-0 flex-1 flex-col justify-between gap-2 rounded-2xl px-3 py-2.5 sm:min-w-[15rem] sm:gap-2.5 sm:px-4 sm:py-3 ${GLASS}`}>
            <div className="flex items-end justify-between gap-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-white/70 sm:text-xs">Worked today</p>
                <p className="text-lg font-semibold leading-6 tracking-tight tabular-nums sm:text-2xl sm:leading-8">
                  {c.loading ? '\u00a0' : state === 'none' ? '0h' : hrs(workedMin / 60)}
                </p>
              </div>
              <span
                className={`mb-0.5 inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-bold sm:mb-1 sm:gap-1.5 sm:px-2.5 sm:py-1 sm:text-xs ${
                  state === 'in' ? 'bg-white text-[var(--primary)]' : 'bg-white/15 text-white'
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full bg-current ${state === 'in' ? 'animate-pulse' : ''}`} aria-hidden />
                {state === 'in' ? 'On the clock' : state === 'out' ? 'Day done' : 'Not started'}
              </span>
            </div>
            <div>
              <div className="flex items-center" aria-hidden>
                <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${state === 'none' ? 'border-2 border-white/60' : 'bg-white'}`} />
                <span className={`h-1 flex-1 ${state === 'none' ? 'border-t-2 border-dashed border-white/40' : state === 'in' ? 'bg-gradient-to-r from-white to-white/30' : 'bg-white'}`} />
                <span
                  className={`h-2.5 w-2.5 shrink-0 rounded-full ${state === 'out' ? 'bg-white' : state === 'in' ? 'animate-pulse bg-white' : 'border-2 border-white/60'}`}
                />
              </div>
              <div className="mt-1 flex justify-between gap-2 whitespace-nowrap text-[11px] font-semibold tabular-nums text-white/85 sm:mt-1.5 sm:gap-4 sm:text-xs">
                <span>In {t?.inTime ? clock(t.inTime) : '—'}</span>
                <span>{state === 'in' ? 'Now' : `Out ${t?.outTime ? clock(t.outTime) : '—'}`}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="relative mt-4 flex flex-wrap items-end justify-between gap-x-6 gap-y-3.5 sm:mt-6 sm:gap-y-5">
        <div className="flex min-w-0 flex-col gap-2">
          {reminders.length === 0 && !c.loading && (
            <p className="inline-flex items-center gap-2 text-sm font-medium text-white/85">
              <CheckCircle2 className="h-[18px] w-[18px]" aria-hidden />
              Nothing needs your attention today.
            </p>
          )}
          {reminders.slice(0, 3).map((r) => (
            <Link key={r.key} href={r.href} className="group inline-flex w-fit max-w-full items-center gap-2 text-sm font-medium text-white/90 hover:text-white">
              <BellRing className="h-[18px] w-[18px] shrink-0" aria-hidden />
              <span className="truncate">{r.text}</span>
              <span className="shrink-0 font-bold underline underline-offset-4">{r.cta}</span>
            </Link>
          ))}
        </div>

        <nav aria-label="Quick actions" className="-mx-4 flex w-[calc(100%+2rem)] gap-x-1.5 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:w-auto sm:max-w-full sm:flex-wrap sm:gap-x-4 sm:gap-y-3 sm:overflow-visible sm:px-0 sm:pb-0">
          {actions.map((a) => (
            <Link key={a.href} href={a.href} className="group flex w-16 shrink-0 flex-col items-center gap-1.5 text-center focus-visible:outline-none sm:w-[72px] sm:gap-2">
              <span
                className={`grid h-12 w-12 place-items-center rounded-full sm:h-14 sm:w-14 transition duration-150 group-hover:-translate-y-0.5 group-focus-visible:ring-2 group-focus-visible:ring-white motion-reduce:transform-none ${
                  a.strong ? 'bg-white text-[var(--primary)] shadow-lg' : `${GLASS} group-hover:bg-white/20`
                }`}
              >
                <a.icon className="h-5 w-5 sm:h-6 sm:w-6" aria-hidden />
              </span>
              <span className="text-[11px] font-semibold leading-tight text-white/90 sm:text-xs">{a.label}</span>
            </Link>
          ))}
        </nav>
      </div>
    </section>
  );
}

// ── Number cards ─────────────────────────────────────────────────────────────

function Kpi({ title, href, icon: Icon, value, note, noteTone, loading }: { title: string; href: string; icon: LucideIcon; value: string; note?: string; noteTone?: Tone; loading: boolean }) {
  return (
    <Link href={href} className={`group flex flex-col gap-2.5 p-3 sm:gap-4 sm:p-4 last:odd:col-span-2 @2xl:last:odd:col-span-1 transition duration-150 hover:-translate-y-0.5 hover:ring-[var(--primary)] motion-reduce:transform-none ${PANEL} ${FOCUS}`}>
      <span className="flex items-center justify-between gap-2 text-[13px] font-semibold sm:text-[15px]" style={{ color: 'var(--text-primary)' }}>
        <span className="truncate">{title}</span>
        <ChevronRight className="h-4 w-4 shrink-0 transition-transform group-hover:translate-x-0.5" style={{ color: 'var(--text-muted)' }} aria-hidden />
      </span>
      <span className="flex items-end justify-between gap-2">
        <span className="flex min-w-0 items-center gap-2">
          <Icon className="h-5 w-5 shrink-0 sm:h-6 sm:w-6" style={{ color: 'var(--text-primary)' }} aria-hidden />
          {loading ? (
            <Skel className="h-8 w-16" />
          ) : (
            <span className="truncate text-2xl font-semibold leading-7 tracking-tight tabular-nums sm:text-[30px] sm:leading-8" style={{ color: 'var(--text-primary)' }}>{value}</span>
          )}
        </span>
        {note && !loading && (
          <span className="shrink-0 pb-0.5 text-[11px] font-semibold sm:text-xs" style={{ color: TONE[noteTone ?? 'success'].fg }}>{note}</span>
        )}
      </span>
    </Link>
  );
}

export function KpiRow({ c, openRequests }: { c: CardCtx; openRequests: number | null }) {
  const d = c.dash;
  const left = leaveRows(d).reduce((s, b) => s + b.available, 0);
  const monthDays = d?.month.days ?? [];
  const counted = monthDays.filter((x) => x.date.slice(0, 10) <= c.todayKey && !['weekly-off', 'holiday', 'none'].includes(dayStatus(x))).length;
  const present = d?.month.summary?.presentDays;
  const pend = (n: number | undefined) => (n && n > 0 ? { note: `${n} pending`, noteTone: 'warning' as Tone } : {});
  const cards = [
    c.visible.has('/ess/leave') && (
      <Kpi key="leave" title="Leave balance" href="/ess/leave" icon={CalendarCheck} value={d ? num(left) : '—'} note={d?.requests.leave ? undefined : 'days'} {...pend(d?.requests.leave)} loading={c.loading} />
    ),
    c.visible.has('/ess/permission') && (
      <Kpi
        key="perm"
        title="Permission left"
        href="/ess/permission"
        icon={Hourglass}
        value={d?.permission ? hrs(d.permission.remainingHours) : '—'}
        note={d?.permission ? `of ${hrs(d.permission.freeHoursPerMonth)}` : undefined}
        {...pend(d?.requests.permission)}
        loading={c.loading}
      />
    ),
    c.visible.has('/ess/comp-off') && (
      <Kpi key="co" title="Comp-off" href="/ess/comp-off" icon={Gift} value={d ? num(d.compOffBalance?.available ?? 0) : '—'} note="days" {...pend(d?.requests.compOff)} loading={c.loading} />
    ),
    c.visible.has('/ess/attendance') && (
      <Kpi
        key="att"
        title="Present this month"
        href="/ess/attendance"
        icon={ListChecks}
        value={present != null ? num(present) : '—'}
        note={present != null && counted > 0 ? `of ${counted} days` : undefined}
        loading={c.loading}
      />
    ),
    <Kpi
      key="req"
      title="Open requests"
      href="/ess/approval-history"
      icon={Inbox}
      value={openRequests == null ? '—' : String(openRequests)}
      note={openRequests ? 'in review' : openRequests === 0 ? 'all clear' : undefined}
      noteTone={openRequests ? 'warning' : 'success'}
      loading={c.loading}
    />,
  ].filter(Boolean);
  return <div className="grid grid-cols-2 gap-2.5 sm:gap-3 @2xl:grid-cols-3 @5xl:grid-cols-5">{cards}</div>;
}

// ── Leave card ───────────────────────────────────────────────────────────────

const WEEK = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

function MiniMonth({ todayKey, holidays, leaveDays }: { todayKey: string; holidays: Map<string, string>; leaveDays: Set<string> }) {
  const [y, m] = todayKey.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const daysIn = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = (first.getUTCDay() + 6) % 7; // Monday first
  const key = (d: number) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return (
    <div className="rounded-xl border p-2.5" style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-light)' }}>
      <div className="mb-1 grid grid-cols-7 gap-1 text-center text-[11px] font-semibold" style={{ color: 'var(--text-muted)' }}>
        {WEEK.map((d, i) => (
          <span key={i}>{d}</span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold tabular-nums">
        {Array.from({ length: lead }, (_, i) => (
          <span key={`l${i}`} />
        ))}
        {Array.from({ length: daysIn }, (_, i) => {
          const d = i + 1;
          const k = key(d);
          const isToday = k === todayKey;
          const weekend = (lead + i) % 7 >= 5;
          const hol = holidays.get(k);
          const leave = leaveDays.has(k);
          const style: CSSProperties = isToday
            ? { backgroundColor: 'var(--primary)', color: 'var(--primary-foreground, #fff)' }
            : leave
              ? { backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }
              : { color: weekend ? 'var(--text-muted)' : 'var(--text-primary)' };
          return (
            <span key={k} title={hol ?? (leave ? 'Leave' : undefined)} className={`relative py-0.5 ${isToday ? 'rounded-full' : 'rounded-md'}`} style={style}>
              {d}
              {hol && (
                <span className="absolute bottom-0 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full" style={{ backgroundColor: 'var(--color-warning)' }} aria-hidden />
              )}
            </span>
          );
        })}
      </div>
      <p className="mt-1.5 flex items-center gap-3 text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
        <span className="inline-flex items-center gap-1">
          <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: 'var(--color-warning)' }} />
          Holiday
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-1.5 w-1.5 rounded-sm" style={{ backgroundColor: 'var(--primary)' }} />
          Leave
        </span>
      </p>
    </div>
  );
}

const BAR_TONES: Tone[] = ['accent', 'success', 'violet'];

export function LeaveCard({ c }: { c: CardCtx }) {
  const { dash, loading, holidays, todayKey } = c;
  const bal = leaveRows(dash);
  const shown = [...bal].sort((a, b) => b.total - a.total).filter((b) => b.total > 0 || b.available > 0).slice(0, 3);
  const left = bal.reduce((s, b) => s + b.available, 0);
  const holMap = new Map(holidays.map((h) => [h.date.slice(0, 10), h.name]));
  const leaveDays = new Set(
    (dash?.month.days ?? [])
      .filter((d) => dayStatus(d) === 'leave' || (d.requestLabel && !d.requestLabel.startsWith('Comp-Off')))
      .map((d) => d.date.slice(0, 10)),
  );
  const monthName = new Date(`${todayKey}T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const pending = dash?.requests.leave ?? 0;
  return (
    <article className={CARD}>
      <Head
        icon={CalendarCheck}
        tone="accent"
        title="Leave"
        sub={pending > 0 ? `${monthName} · ${pending} pending` : monthName}
        aside={loading ? <Skel className="h-7 w-28" /> : dash ? <Metric>{days(left)} left</Metric> : null}
      />

      <div className="@container">
        <div className="grid grid-cols-1 items-center gap-3 @sm:grid-cols-2">
          <MiniMonth todayKey={todayKey} holidays={holMap} leaveDays={leaveDays} />
          <div className="flex flex-col gap-2.5">
            {loading ? (
              [0, 1, 2].map((i) => <Skel key={i} className="h-7 w-full" />)
            ) : shown.length === 0 ? (
              <p className="text-sm" style={{ color: 'var(--text-muted)' }}>No leave balances set for you this year.</p>
            ) : (
              shown.map((b, i) => (
                <div key={b.code}>
                  <div className="mb-1 flex justify-between gap-2 text-xs font-semibold">
                    <span className="truncate" style={{ color: 'var(--text-primary)' }} title={`${b.name} (${leaveShortName(b)})`}>{b.name}</span>
                    <span className="shrink-0 tabular-nums" style={{ color: 'var(--text-muted)' }}>
                      {num(b.available)} / {num(b.total)}
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                    <div
                      className="h-full rounded-full transition-[width] duration-500"
                      style={{ width: `${pct(b.available, b.total)}%`, backgroundColor: TONE[BAR_TONES[i % BAR_TONES.length]].fg }}
                    />
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      <PrimaryAction href="/ess/leave" label="Apply leave" />
    </article>
  );
}

// ── Service lists ────────────────────────────────────────────────────────────

export type Group = 'leave' | 'attendance' | 'more';

interface Fact {
  label: string;
  tone?: Tone;
}

interface RowDef {
  group: Group;
  icon: LucideIcon;
  tone: Tone;
  /** What the page is for, in plain words. */
  sub: string;
  /** The live fact for the pill; `undefined` while its feed is loading. */
  fact: (c: CardCtx) => Fact | null | undefined;
}

const pendingFact = (n: number | undefined): Fact | null => (n && n > 0 ? { label: `${n} pending`, tone: 'warning' } : null);
/** `undefined` (skeleton) while the dashboard feed is loading. */
const whenDash = (c: CardCtx, f: (d: Dashboard) => Fact | null): Fact | null | undefined => (c.loading ? undefined : c.dash ? f(c.dash) : null);

/** In display order inside each list. */
export const ROWS: Record<string, RowDef> = {
  '/ess/permission': {
    group: 'leave', icon: Hourglass, tone: 'accent', sub: 'Time off in hours',
    fact: (c) => whenDash(c, (d) => pendingFact(d.requests.permission) ?? (d.permission ? { label: `${hrs(d.permission.remainingHours)} left`, tone: 'accent' } : null)),
  },
  '/ess/comp-off': {
    group: 'leave', icon: Gift, tone: 'violet', sub: 'Extra day off for working a holiday',
    fact: (c) => whenDash(c, (d) => pendingFact(d.requests.compOff) ?? { label: `${days(d.compOffBalance?.available ?? 0)} available`, tone: 'violet' }),
  },
  '/ess/leave-encashment': {
    group: 'leave', icon: IndianRupee, tone: 'success', sub: 'Turn unused leave into pay',
    fact: (c) =>
      whenDash(c, (d) => {
        // Earned / privilege leave is what is usually encashable; the page decides what is allowed.
        const el = d.leaveBalances.find((b) => /^(EL|PL)$/i.test(b.code) || /earned|privilege/i.test(b.name));
        return pendingFact(d.requests.encashment) ?? (el ? { label: `${days(el.available)} ${leaveShortName(el)}`, tone: 'success' } : null);
      }),
  },
  '/ess/holiday-calendar': {
    group: 'leave', icon: PartyPopper, tone: 'warning', sub: 'Company holidays for the year',
    fact: (c) => {
      if (c.loading) return undefined;
      const next = c.holidays.filter((h) => h.date.slice(0, 10) >= c.todayKey).sort((a, b) => a.date.localeCompare(b.date))[0];
      return next ? { label: `${dayMonth(next.date)} · ${next.name}`, tone: 'warning' } : { label: 'None left this year' };
    },
  },
  '/ess/attendance': {
    group: 'attendance', icon: ListChecks, tone: 'success', sub: 'Daily punches & monthly record',
    fact: (c) => whenDash(c, (d) => (d.month.summary?.presentDays != null ? { label: `${num(d.month.summary.presentDays)} present`, tone: 'success' } : null)),
  },
  '/ess/mis-punch': {
    group: 'attendance', icon: CircleAlert, tone: 'danger', sub: 'Fix a missed gate punch',
    fact: (c) =>
      whenDash(c, (d) => {
        const missed = lastMissedPunch(d, c.todayKey);
        return pendingFact(d.requests.mispunch) ?? (missed ? { label: `Missed · ${dayMonth(missed.date)}`, tone: 'danger' } : { label: 'All clear', tone: 'success' });
      }),
  },
  '/ess/ot-request': {
    group: 'attendance', icon: Clock, tone: 'warning', sub: 'Claim extra overtime hours worked',
    fact: (c) =>
      whenDash(c, (d) => {
        const approved = d.month.days.reduce((s, x) => s + (x.otMinutesApproved || 0), 0) / 60;
        return pendingFact(d.serviceRecords?.ot?.pendingNow ?? d.requests.otRequest) ?? { label: `${hrs(approved)} this month`, tone: approved > 0 ? 'warning' : undefined };
      }),
  },
  '/ess/shift-change': {
    group: 'attendance', icon: ArrowLeftRight, tone: 'violet', sub: 'Swap or change your shift',
    fact: (c) => whenDash(c, (d) => pendingFact(d.requests.shiftChange) ?? (d.today?.shiftMaster ? { label: d.today.shiftMaster.name, tone: 'violet' } : null)),
  },
  '/ess/remote-field': {
    group: 'attendance', icon: MapPin, tone: 'info', sub: 'Work from home or client site visit',
    fact: (c) => whenDash(c, (d) => pendingFact((d.requests.wfh ?? 0) + (d.requests.onDuty ?? 0)) ?? { label: '0 active' }),
  },
  '/ess/learning': {
    group: 'more', icon: GraduationCap, tone: 'accent', sub: 'Your next step and what is due',
    fact: (c) => {
      const l = c.growth.learning;
      if (l === null) return undefined;
      const n = l.cards?.activeCourses ?? l.courses.length;
      return n > 0 ? { label: `${n} active`, tone: 'accent' } : { label: 'Nothing due' };
    },
  },
  '/ess/my-skills': {
    group: 'more', icon: Award, tone: 'violet', sub: 'Your levels against what your job needs',
    fact: (c) => {
      const s = c.growth.skills;
      if (s === null) return undefined;
      return s.met.length > 0 ? { label: `${s.met.length} at level`, tone: 'violet' } : { label: 'None yet' };
    },
  },
  '/ess/my-trainings': {
    group: 'more', icon: Presentation, tone: 'info', sub: 'Classroom sessions you are nominated for',
    fact: (c) => {
      const t = c.growth.training;
      if (t === undefined) return undefined;
      return t ? { label: `${dayMonth(t.date)} · ${t.title}`, tone: 'info' } : { label: 'None scheduled' };
    },
  },
  '/ess/my-courses': {
    group: 'more', icon: BookOpen, tone: 'accent', sub: 'Online courses assigned or chosen',
    fact: (c) => {
      const l = c.growth.learning;
      if (l === null) return undefined;
      return l.courses.length > 0 ? { label: `${l.courses.length} in progress`, tone: 'accent' } : { label: 'None in progress' };
    },
  },
  '/ess/my-interviews': {
    group: 'more', icon: Users, tone: 'warning', sub: 'Interviews you are asked to take',
    fact: (c) => {
      const iv = c.growth.interviews;
      if (iv === null) return undefined;
      return iv.count > 0 ? { label: `${iv.count} scheduled`, tone: 'warning' } : { label: 'None scheduled' };
    },
  },
  '/ess/loans': {
    group: 'more', icon: CreditCard, tone: 'success', sub: 'Loans and salary advances',
    fact: (c) => {
      const p = pendingFact(c.dash?.requests.loan);
      if (p) return p;
      const loan = c.growth.loan;
      if (loan === undefined) return undefined;
      return loan ? { label: `${inr(loan.outstanding)} left`, tone: 'success' } : { label: 'No active loan' };
    },
  },
  '/ess/benefits': {
    group: 'more', icon: HeartHandshake, tone: 'danger', sub: 'Your benefits and claims',
    fact: (c) => {
      const b = c.growth.benefits;
      if (b === null) return undefined;
      return b.length > 0 ? { label: `${b.length} active`, tone: 'success' } : { label: 'Not enrolled' };
    },
  },
};

export const ORDER = Object.keys(ROWS);

export const GROUPS: { key: Group; title: string; icon: LucideIcon }[] = [
  { key: 'leave', title: 'Leave & time off', icon: CalendarCheck },
  { key: 'attendance', title: 'Attendance', icon: Fingerprint },
  { key: 'more', title: 'Growth & more', icon: GraduationCap },
];

/** Pages with their own panel (hero / Leave card) instead of a list row. */
export const OWN_PANEL = new Set(['/ess/attendance-punch', '/ess/leave']);

/** One section: a header pill, then a panel of service rows. */
export function ServiceList({ title, icon: Icon, items, c }: { title: string; icon: LucideIcon; items: { href: string; label: string }[]; c: CardCtx }) {
  return (
    <section aria-label={title} className="flex min-w-0 flex-col gap-2.5">
      <div className={`flex items-center justify-between gap-2 px-4 py-2.5 sm:px-5 sm:py-3.5 ${PANEL} !rounded-2xl`}>
        <h2 className="flex items-center gap-2.5 text-[15px] font-semibold sm:text-base" style={{ color: 'var(--text-primary)' }}>
          <Icon className="h-5 w-5" aria-hidden />
          {title}
        </h2>
        <span className="text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
          {items.length} {items.length === 1 ? 'service' : 'services'}
        </span>
      </div>
      <ul className={`p-1.5 sm:p-2 ${PANEL}`}>
        {items.map(({ href, label }) => {
          const def = ROWS[href];
          const fact = def ? def.fact(c) : null;
          return (
            <li key={href}>
              <Link
                href={href}
                className={`group flex items-center gap-3 rounded-2xl p-2.5 sm:gap-3.5 sm:p-3 transition-colors duration-150 hover:bg-[var(--bg-hover)] ${FOCUS}`}
              >
                <IconTile icon={def?.icon ?? LayoutGrid} tone={def?.tone ?? 'accent'} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold sm:text-[15px]" style={{ color: 'var(--text-primary)' }}>{label}</span>
                  {def?.sub && <span className="block truncate text-xs sm:text-[13px]" style={{ color: 'var(--text-muted)' }}>{def.sub}</span>}
                </span>
                {fact === undefined ? <Skel className="h-6 w-20 !rounded-full" /> : fact ? <FactPill tone={fact.tone}>{fact.label}</FactPill> : null}
                <ChevronRight className="hidden h-4 w-4 shrink-0 transition-transform group-hover:translate-x-0.5 sm:block" style={{ color: 'var(--text-muted)' }} aria-hidden />
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
