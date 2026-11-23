/**
 * Attendance Overview — two views behind one toggle: a company-wide
 * dashboard (headline KPIs, rate trend, composition, annual health band,
 * per-employee breakdown) and the per-person day-by-day view the Monthly
 * Attendance grid drills into (a date × (in / out / late / early / shift /
 * pre-ET / post-ET / ET / payable ET / total / status) table with a summary
 * panel underneath). Read-only; corrections still happen on Daily
 * Attendance, which the pencil on each row links to.
 *
 * Data comes from /api/workforce/attendance/overview (one employee's month;
 * returns every calendar day whether or not a DailyAttendance row exists)
 * and /api/workforce/attendance/overview/company (the company dashboard).
 */

'use client';

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Building2, Download, User } from 'lucide-react';
import { SearchableSelect, useToast, StatusBadge, MiniBarChart, Tabs, Button, PreviewButton, EmptyState, attendanceStatusTone, periodStatusTone, toneColors, type BadgeTone } from '@/components/ui';
import MasterGroupTabs from '@/components/masters/MasterGroupTabs';
import Icon, { type IconName } from '@/components/layout/NavIcons';
import { downloadUrl } from '@/lib/downloadUrl';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import CompanyOverviewDashboard from './CompanyOverviewDashboard';

interface EmployeeOption {
  id: number;
  employeeCode: string;
  oldEmployeeCode: string | null;
  firstName: string;
  lastName: string;
  /** Current Job Profile — join date + shift fields feed the company dashboard's "+N joined" chip and per-employee shift column. */
  jobInfos?: { joinDate: string | null; shiftMasterId: number | null; shiftAssignmentType: string | null }[] | null;
}

interface DayRow {
  date: string;
  day: number;
  weekday: string;
  status: string;
  storedStatus: string | null;
  inferredWeeklyOff: boolean;
  inTime: string | null;
  outTime: string | null;
  punchPairInvalid: boolean;
  shiftName: string | null;
  shiftMinutes: number;
  shiftStartMinutes: number | null;
  workingMinutes: number;
  lateMinutes: number;
  earlyOutMinutes: number;
  otMinutesCalculated: number;
  otPayableMinutes: number;
  lomMinutes: number;
  otMinutesApproved: number | null;
  otApprovalStatus: string | null;
  permissionHours: number;
  permissionPendingHours: number;
  permissionStatus: string | null;
  permissionDetail: string | null;
  source: string | null;
  remarks: string | null;
}

interface Summary {
  totalDays: number;
  presentDays: number;
  weeklyOffDays: number;
  holidayDays: number;
  leaveDays: number;
  absentDays: number;
  lopDays: number;
  onDutyDays: number;
  halfDays: number;
  permissionDays: number;
  permissionRequestDays: number;
  permissionApprovedHours: number;
  permissionPendingHours: number;
  permissionFreeHours: number;
  permissionBalanceHours?: number;
  permissionExcessHours: number;
  missingPunchDays: number;
  invalidPunchPairDays: number;
  paidDays: number;
  lateComeCount: number;
  lateComeMinutes: number;
  earlyGoCount: number;
  earlyGoMinutes: number;
  preExtraMinutes: number;
  postExtraMinutes: number;
  otCalculatedMinutes: number;
  otApprovedMinutes: number;
  otPendingCount: number;
  otRejectedCount: number;
  shiftMinutes: number;
  workingMinutes: number;
  expectedWorkingMinutes: number;
  biometricDays: number;
  appDays: number;
  hrmsDays: number;
  mergedDays: number;
  manualDays: number;
}

interface OverviewResponse {
  employee: {
    id: number;
    employeeCode: string;
    name: string;
    department: string | null;
    designation: string | null;
    shiftAssignmentType: string;
    shiftLabel: string;
    subDepartment?: string | null;
    unit?: string | null;
    officialMobile?: string | null;
    personalMobile?: string | null;
    reportingManager?: string | null;
    secondReportingManager?: string | null;
    attendanceSites?: string[];
  };
  year: number;
  month: number;
  monthStatus: 'OPEN' | 'FINALIZED' | 'FROZEN';
  days: DayRow[];
  summary: Summary;
}

// Matches the `weekday` string the API sends per day (new Date().getUTCDay() indexed), used to align the calendar grid's leading blanks.
const WEEKDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// Punches are stored as neutral wall-clock values via setUTCHours — read
// back with the UTC getters, never the local ones (same rule as the other
// attendance pages).
function wallClock(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

/** 554 → "9:14"; 0 → "0:00". */
function hm(minutes: number): string {
  const sign = minutes < 0 ? '-' : '';
  const abs = Math.abs(minutes);
  return `${sign}${Math.floor(abs / 60)}:${String(abs % 60).padStart(2, '0')}`;
}

/** Cell for a minute count that is usually zero — blank-ish when zero so the eye lands on the exceptions. */
function minutesCell(minutes: number) {
  return minutes > 0 ? hm(minutes) : <span style={{ color: 'var(--text-secondary)' }}>0</span>;
}

/** Display label only — colour comes from the shared attendanceStatusTone() system, same as Daily/Monthly Attendance. */
const STATUS_LABEL: Record<string, string> = {
  Present: 'Present',
  OnDuty: 'On Duty',
  HalfDay: 'Half Day',
  Permission: 'Permission',
  WeeklyOff: 'Weekly Off',
  Holiday: 'Holiday',
  Leave: 'Leave',
  Absent: 'Absent',
  LOP: 'LOP',
  MissingPunch: 'Missing Punch',
};

/**
 * Permission is a short-leave request, not a day status: a day can have an
 * approved hour and still be a normal Present day. Approved hours read as
 * the day's figure; anything still awaiting approval shows in brackets so
 * the two are never added up by eye.
 */
function PermissionCell({ row }: { row: DayRow }) {
  if (row.permissionHours > 0) {
    return (
      <span style={{ color: '#92400e' }}>
        {row.permissionHours.toFixed(2)}
        {row.permissionPendingHours > 0 ? ` (+${row.permissionPendingHours.toFixed(2)}?)` : ''}
      </span>
    );
  }
  if (row.permissionPendingHours > 0) {
    return <span style={{ color: 'var(--text-secondary)' }}>({row.permissionPendingHours.toFixed(2)})</span>;
  }
  return <span style={{ color: 'var(--text-secondary)' }}>0</span>;
}

function StatusPill({ row }: { row: DayRow }) {
  if (row.status === 'Upcoming') return null;
  // Approved permission on a half-day is shown as its own status label so
  // HR can see the day was covered — the stored status stays HalfDay.
  const halfDayPermission = row.status === 'HalfDay' && row.permissionHours > 0;
  const title = row.inferredWeeklyOff
    ? `Shown as Weekly Off: Sunday with no punches (stored as ${row.storedStatus ?? 'no record'})`
    : halfDayPermission
      ? `Half day with ${row.permissionHours.toFixed(2)} h approved permission`
      : row.remarks ?? undefined;
  if (row.status === 'NoRecord') {
    return (
      <span
        title={title}
        className="inline-block whitespace-nowrap rounded-full border border-dashed px-2 py-0.5 text-[11px] font-medium"
        style={{ borderColor: 'var(--border-main)', color: 'var(--text-secondary)' }}
      >
        No Record
      </span>
    );
  }
  return (
    <StatusBadge tone={attendanceStatusTone(row.status)} title={title}>
      {halfDayPermission ? 'Half Day Permission' : (STATUS_LABEL[row.status] ?? row.status)}
      {row.inferredWeeklyOff ? ' *' : ''}
    </StatusBadge>
  );
}

function rowTint(status: string): string | undefined {
  if (status === 'WeeklyOff' || status === 'Holiday') return 'rgba(59,130,246,0.06)';
  if (status === 'Leave') return 'rgba(139,92,246,0.06)';
  if (status === 'Absent' || status === 'LOP') return 'rgba(239,68,68,0.06)';
  if (status === 'MissingPunch') return 'rgba(249,115,22,0.06)';
  return undefined;
}

/**
 * Same colour language as Monthly Attendance's day-grid: a plain Present day
 * is 'success', but one carrying OT or an early-out gets its own tone
 * (mirroring Monthly's dayStatus() precedence — OT checked before early-out,
 * same otMinutesApproved-then-otMinutesCalculated fallback) so a single
 * employee's calendar reads the same way the company-wide grid does.
 */
function calendarDayTone(day: DayRow): BadgeTone {
  if (day.status === 'Present' || day.status === 'OnDuty') {
    if ((day.otMinutesApproved ?? day.otMinutesCalculated) > 0) return 'accent';
    if (day.earlyOutMinutes > 0) return 'warning';
  }
  return attendanceStatusTone(day.status);
}

function calendarShort(day: DayRow): string {
  switch (day.status) {
    case 'Present': return (day.otMinutesApproved ?? day.otMinutesCalculated) > 0 ? 'OT' : 'P';
    case 'OnDuty': return 'OD';
    case 'HalfDay': return 'HD';
    case 'Permission': return 'PM';
    case 'WeeklyOff': return 'WO';
    case 'Holiday': return 'HO';
    case 'Leave': return 'L';
    case 'Absent': return 'A';
    case 'LOP': return 'LOP';
    case 'MissingPunch': return 'MP';
    default: return '';
  }
}

function dayTooltip(day: DayRow): string {
  return [
    `${day.weekday} ${day.date.split('-').reverse().join('-')}`,
    `Status: ${STATUS_LABEL[day.status] ?? day.status}`,
    day.inTime || day.outTime ? `In: ${wallClock(day.inTime)}  Out: ${wallClock(day.outTime)}` : '',
    day.lateMinutes > 0 ? `Late: ${day.lateMinutes}m` : '',
    day.earlyOutMinutes > 0 ? `Early: ${day.earlyOutMinutes}m` : '',
    (day.otMinutesApproved ?? day.otMinutesCalculated) > 0 ? `OT: ${day.otMinutesCalculated}m` : '',
    day.permissionHours > 0 ? `Permission: ${day.permissionHours.toFixed(2)}h` : '',
    day.remarks ? `Remarks: ${day.remarks}` : '',
  ].filter(Boolean).join('\n');
}

/**
 * A day worth surfacing a direct link for — missing punch or an invalid
 * punch pair go to Mispunch Correction; a pending permission request goes to
 * the Permission Approval queue (not the Policy & Usage summary — that page
 * has no per-request records to open), both scoped to this employee instead
 * of dropping the user on Regularization Summary's company-wide view.
 */
function dayFlagLink(day: DayRow): { reason: string; href: string } | null {
  if (day.status === 'MissingPunch') return { reason: 'Missing punch', href: '/workforce/mispunch' };
  if (day.punchPairInvalid) return { reason: 'Out-punch before in-punch', href: '/workforce/mispunch' };
  if (day.permissionPendingHours > 0) return { reason: 'Permission pending approval', href: '/approvals/workforce/permission' };
  return null;
}

/** One employee's month as a calendar grid — same status colours as the table, but shaped so clustering (e.g. LOP bunched at month-start) reads at a glance. */
function CalendarView({ days, employeeId }: { days: DayRow[]; employeeId: number }) {
  if (days.length === 0) return null;
  const firstWeekday = WEEKDAY.indexOf(days[0].weekday);
  const leadingBlanks = Array.from({ length: firstWeekday }, (_, i) => `blank-${i}`);

  return (
    <div className="card p-4">
      <div className="grid grid-cols-7 gap-1.5 text-center text-[10px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-secondary)' }}>
        {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => <div key={d}>{d}</div>)}
      </div>
      <div className="mt-1.5 grid grid-cols-7 gap-1.5">
        {leadingBlanks.map((k) => <div key={k} />)}
        {days.map((d) => {
          const upcoming = d.status === 'Upcoming';
          const tone = upcoming || d.status === 'NoRecord' ? null : calendarDayTone(d);
          const { bg, fg } = tone ? toneColors(tone) : { bg: 'transparent', fg: 'var(--text-secondary)' };
          const flag = dayFlagLink(d);
          const cell = (
            <div
              title={dayTooltip(d)}
              className={`flex h-14 flex-col items-center justify-center rounded-lg text-xs transition ${flag ? 'cursor-pointer hover:brightness-95' : ''}`}
              style={{
                backgroundColor: bg,
                color: fg,
                opacity: upcoming ? 0.4 : 1,
                boxShadow: flag ? `inset 0 0 0 2px ${flag.href === '/workforce/mispunch' ? 'var(--color-danger)' : 'var(--color-warning)'}` : undefined,
              }}
            >
              <span className="font-semibold tabular-nums">{d.day}</span>
              <span className="text-[10px]">{calendarShort(d)}</span>
            </div>
          );
          return (
            <div key={d.date}>
              {flag ? (
                <Link
                  href={`${flag.href}?employeeId=${employeeId}`}
                  aria-label={`${flag.reason} on ${d.date} — open ${flag.href === '/workforce/mispunch' ? 'Mispunch Correction' : 'Permission Approval'}`}
                >
                  {cell}
                </Link>
              ) : (
                cell
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ───────────── Month summary cards (this page only) ─────────────
 * Each card leads with one headline figure and a small visual, then the
 * detail rows. Zero rows are muted so the real numbers stand out; problem
 * figures (absent, LOP, missing punch, a working-time shortfall) are red.
 */

type SummaryRowTone = 'default' | BadgeTone;
interface SummaryRowDef {
  label: string;
  value: string | number;
  /** Colour of the leading dot (status rows). */
  dot?: string;
  /** Colours the value; 'danger' for problems. */
  tone?: SummaryRowTone;
  /** Muted when true (defaults to "value is 0 / 0:00"). */
  muted?: boolean;
  hint?: string;
}

const isZero = (v: string | number) => v === 0 || v === '0' || v === '0:00' || v === '0.00 h' || v === '0 / 0' || v === '0 / 0:00';

function MonthSummaryCard({ title, icon, headline, headlineSub, visual, rows }: {
  title: string;
  icon: IconName;
  headline: string | number;
  headlineSub?: string;
  visual?: React.ReactNode;
  rows: SummaryRowDef[];
}) {
  return (
    <section className="card flex flex-col overflow-hidden" aria-label={title}>
      <header className="flex items-start justify-between gap-3 border-b px-4 pb-3 pt-3.5" style={{ borderColor: 'var(--border-main)' }}>
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
            <Icon name={icon} size={14} />
            {title}
          </div>
          <div className="mt-1 text-2xl font-semibold tabular-nums" style={{ color: 'var(--text-primary)' }}>{headline}</div>
          {headlineSub && <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>{headlineSub}</div>}
        </div>
      </header>
      {visual && <div className="px-4 pt-3">{visual}</div>}
      <dl className="flex-1 px-4 py-2">
        {rows.map((r) => {
          const muted = r.muted ?? isZero(r.value);
          const fg = r.tone && r.tone !== 'default' && !muted ? toneColors(r.tone).fg : muted ? 'var(--text-muted)' : 'var(--text-primary)';
          return (
            <div key={r.label} className="flex items-center justify-between gap-3 border-b py-1.5 text-[13px] last:border-b-0" style={{ borderColor: 'var(--border-main)' }} title={r.hint}>
              <dt className="flex min-w-0 items-center gap-2" style={{ color: muted ? 'var(--text-muted)' : 'var(--text-secondary)' }}>
                {r.dot && <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: r.dot, opacity: muted ? 0.35 : 1 }} aria-hidden />}
                <span className="truncate">{r.label}</span>
              </dt>
              <dd className="shrink-0 font-semibold tabular-nums" style={{ color: fg }}>{r.value}</dd>
            </div>
          );
        })}
      </dl>
    </section>
  );
}

/** A thin stacked bar: each segment's share of the total, with a legend-free title tooltip. */
function SegmentBar({ parts }: { parts: Array<{ label: string; value: number; color: string }> }) {
  const total = parts.reduce((a, p) => a + Math.max(0, p.value), 0);
  if (!total) return <div className="h-2 rounded-full" style={{ backgroundColor: 'var(--bg-subtle)' }} />;
  return (
    <div className="flex h-2 gap-[2px] overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-subtle)' }} role="img" aria-label={parts.filter((p) => p.value > 0).map((p) => `${p.label} ${p.value}`).join(', ')}>
      {parts.filter((p) => p.value > 0).map((p) => (
        <i key={p.label} className="block h-full" style={{ flexGrow: p.value, backgroundColor: p.color }} title={`${p.label}: ${p.value}`} />
      ))}
    </div>
  );
}

/** Used vs. available, e.g. working time against expected hours. */
function ProgressBar({ value, max, color }: { value: number; max: number; color: string }) {
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  return (
    <div className="h-2 overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-subtle)' }}>
      <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: color }} />
    </div>
  );
}

function Stat({ label, value, sub }: { label: string; value: string | number; sub?: string }) {
  return (
    <div className="card px-4 py-3">
      <div className="text-[11px] uppercase tracking-wide" style={{ color: 'var(--text-secondary)' }}>
        {label}
      </div>
      <div className="text-lg font-semibold" style={{ color: 'var(--text-primary)' }}>
        {value}
      </div>
      {sub ? (
        <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
          {sub}
        </div>
      ) : null}
    </div>
  );
}

interface TrendPoint {
  year: number;
  month: number;
  label: string;
  presentDays: number;
  lopDays: number;
  otHours: number;
}

interface ExceptionFlag {
  key: string;
  label: string;
  tone: BadgeTone;
  href?: string;
}

/** The `count` calendar months ending at (and including) year/month, oldest first. */
function trailingMonths(year: number, month: number, count: number): { year: number; month: number }[] {
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(year, month - 1 - (count - 1 - i), 1);
    return { year: d.getFullYear(), month: d.getMonth() + 1 };
  });
}

const now = new Date();

/** Day-by-day exception flags for the individual view (table only — the calendar always shows the whole month). */
const DAY_EXCEPTION_DEF: FilterDef<DayRow> = {
  key: 'exceptions',
  label: 'Exceptions',
  options: [
    { value: 'late', label: 'Late', test: (d) => d.lateMinutes > 0 },
    { value: 'early', label: 'Early Out', test: (d) => d.earlyOutMinutes > 0 },
    { value: 'lom', label: 'LOM', test: (d) => d.lomMinutes > 0 },
    { value: 'ot', label: 'OT', test: (d) => d.otMinutesCalculated > 0 || d.otPayableMinutes > 0 },
    { value: 'missing', label: 'Missing Punch', test: (d) => d.status === 'MissingPunch' || !d.inTime !== !d.outTime },
  ],
};
const DAY_SHIFT_DEF: FilterDef<DayRow> = { key: 'shift', label: 'Shifts', get: (d) => d.shiftName };

function OverviewInner() {
  const router = useRouter();
  const params = useSearchParams();
  const toast = useToast();

  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [loading, setLoading] = useState(false);

  // The URL is the single source of truth for the selection, so the page is
  // linkable from the Monthly grid, survives a hard reload, and needs no
  // state/URL synchronisation effect (which would also refetch on every sync).
  const employeeId: number | '' = Number(params.get('employeeId')) || '';
  const year = Number(params.get('year')) || now.getFullYear();
  const month = Number(params.get('month')) || now.getMonth() + 1;

  const updateSelection = useCallback(
    (patch: { employeeId?: number | ''; year?: number; month?: number }) => {
      const next = { employeeId, year, month, ...patch };
      const q = new URLSearchParams();
      if (next.employeeId) q.set('employeeId', String(next.employeeId));
      q.set('year', String(next.year));
      q.set('month', String(next.month));
      router.replace(`/workforce/attendance/overview?${q.toString()}`);
    },
    [employeeId, year, month, router]
  );
  const setYear = (v: number) => updateSelection({ year: v });
  const setMonth = (v: number) => updateSelection({ month: v });

  useEffect(() => {
    fetch('/api/employees?limit=500')
      .then((r) => r.json())
      .then((json: { data: EmployeeOption[] }) => {
        const list = (json.data ?? []).slice().sort((a, b) => (a.oldEmployeeCode ?? '').localeCompare(b.oldEmployeeCode ?? '', undefined, { numeric: true }));
        setEmployees(list);
      })
      .catch(() => {});
  }, []);

  const fetchData = useCallback(async () => {
    if (!employeeId) {
      setData(null);
      return;
    }
    setLoading(true);
    try {
      const res = await fetch(`/api/workforce/attendance/overview?employeeId=${employeeId}&year=${year}&month=${month}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Failed to fetch');
      setData(json as OverviewResponse);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [employeeId, year, month, toast]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const s = data?.summary;

  // Trend strip — trailing 6 months ending at the month currently on screen,
  // fetched from the same single-month endpoint `fetchData` already uses
  // (six parallel calls rather than a new/extended endpoint, since this is
  // an occasional lookup, not a high-frequency dashboard). The currently
  // selected month is already in `data` once it loads, so that one point is
  // reused instead of fetched twice.
  const [trend, setTrend] = useState<TrendPoint[] | null>(null);
  const [trendLoading, setTrendLoading] = useState(false);

  const fetchTrend = useCallback(async () => {
    if (!employeeId) {
      setTrend(null);
      return;
    }
    setTrendLoading(true);
    try {
      const months = trailingMonths(year, month, 6);
      const points = await Promise.all(
        months.map(async (m): Promise<TrendPoint | null> => {
          const label = new Date(m.year, m.month - 1, 1).toLocaleString('default', { month: 'short' });
          const current = m.year === year && m.month === month ? data : null;
          try {
            const json = current ?? (await (async () => {
              const res = await fetch(`/api/workforce/attendance/overview?employeeId=${employeeId}&year=${m.year}&month=${m.month}`);
              if (!res.ok) return null;
              return (await res.json()) as OverviewResponse;
            })());
            if (!json) return null;
            return {
              year: m.year,
              month: m.month,
              label,
              presentDays: json.summary.presentDays,
              lopDays: json.summary.lopDays,
              otHours: Math.round((json.summary.otCalculatedMinutes / 60) * 10) / 10,
            };
          } catch {
            return null;
          }
        })
      );
      setTrend(points.filter((p): p is TrendPoint => p !== null));
    } finally {
      setTrendLoading(false);
    }
    // `data` is deliberately excluded — it would refire this on every
    // fetchData resolution; the current month's point just misses the reuse
    // optimization on the very first load and fetches itself instead.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [employeeId, year, month]);

  useEffect(() => {
    fetchTrend();
  }, [fetchTrend]);

  // Exception flags — pure derivation from the current month's summary,
  // already loaded for the stat row above; no extra fetch.
  const exceptionFlags = useMemo<ExceptionFlag[]>(() => {
    if (!s) return [];
    const flags: ExceptionFlag[] = [];
    if (s.missingPunchDays > 0) {
      flags.push({ key: 'missing-punch', label: `${s.missingPunchDays} missing punch day${s.missingPunchDays === 1 ? '' : 's'}`, tone: 'danger', href: '/workforce/mispunch' });
    }
    if (s.invalidPunchPairDays > 0) {
      flags.push({ key: 'invalid-punch', label: `${s.invalidPunchPairDays} day${s.invalidPunchPairDays === 1 ? '' : 's'} with out-before-in punch`, tone: 'danger' });
    }
    if (s.lopDays > 0) {
      flags.push({ key: 'lop', label: `${s.lopDays} LOP day${s.lopDays === 1 ? '' : 's'}`, tone: 'danger' });
    }
    if (s.permissionExcessHours > 0) {
      flags.push({ key: 'perm-excess', label: `${s.permissionExcessHours.toFixed(2)}h over permission allowance`, tone: 'warning', href: '/workforce/permission' });
    }
    if (s.permissionPendingHours > 0) {
      flags.push({ key: 'perm-pending', label: `${s.permissionPendingHours.toFixed(2)}h permission pending approval`, tone: 'warning', href: '/approvals/workforce/permission' });
    }
    if (s.otPendingCount > 0) {
      flags.push({ key: 'ot-pending', label: `${s.otPendingCount} day${s.otPendingCount === 1 ? '' : 's'} OT pending approval`, tone: 'warning' });
    }
    return flags;
  }, [s]);

  const [dayView, setDayView] = useState<'table' | 'calendar'>('table');

  // Table-only dropdowns. Shift is offered only when the month actually spans more than one (rotational roster).
  const dayRows = useMemo(() => data?.days ?? [], [data]);
  const dayFilterDefs = useMemo<FilterDef<DayRow>[]>(
    () => (new Set(dayRows.map((d) => d.shiftName).filter(Boolean)).size > 1 ? [DAY_EXCEPTION_DEF, DAY_SHIFT_DEF] : [DAY_EXCEPTION_DEF]),
    [dayRows],
  );
  const dayFilters = useTableFilters(dayRows, dayFilterDefs);

  // Company-wide dashboard vs one employee's month — the header's
  // Company-wide / Individual toggle. Picking an employee (picker here or a
  // View Log row on the dashboard) goes through selectEmployee, which flips
  // to Individual in the same gesture; a deep link with ?employeeId= opens
  // Individual directly via the initial state.
  const [viewMode, setViewMode] = useState<'company' | 'individual'>(employeeId ? 'individual' : 'company');
  const switchView = (mode: 'company' | 'individual') => {
    setViewMode(mode);
    if (mode === 'company' && employeeId) updateSelection({ employeeId: '' });
  };
  const selectEmployee = (id: number | '') => {
    updateSelection({ employeeId: id });
    if (id) setViewMode('individual');
  };

  const employeeOptions = useMemo(
    () => employees.map((e) => ({ label: (e.oldEmployeeCode ? `${e.oldEmployeeCode} — ${e.firstName} ${e.lastName}` : `${e.firstName} ${e.lastName}`).trim(), value: e.id })),
    [employees]
  );

  const shiftMonth = (delta: number) => {
    const d = new Date(year, month - 1 + delta, 1);
    updateSelection({ year: d.getFullYear(), month: d.getMonth() + 1 });
  };

  const monthLabel = new Date(year, month - 1, 1).toLocaleString('default', { month: 'long', year: 'numeric' });
  const anyInferred = data?.days.some((d) => d.inferredWeeklyOff) ?? false;

  return (
    <div className="space-y-4">
      <MasterGroupTabs moduleLabel="Workforce" groupLabel="Attendance" />

      {/* Context header: breadcrumb + view-state chip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-wide" aria-label="Breadcrumb">
          <span style={{ color: 'var(--text-muted)' }}>Workforce</span>
          <span style={{ color: 'var(--text-muted)' }}>/</span>
          <span className="font-semibold" style={{ color: 'var(--primary)' }}>Attendance</span>
          <span style={{ color: 'var(--text-muted)' }}>/</span>
          <span style={{ color: 'var(--text-secondary)' }}>Overview</span>
        </nav>
        <StatusBadge tone="success" dot size="sm">
          {viewMode === 'company' ? 'Company-wide' : 'Individual'} View · {monthLabel}
        </StatusBadge>
      </div>

      {/* Title + view toggle + filter controls */}
      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight" style={{ color: 'var(--text-primary)' }}>
              Attendance Overview
            </h1>
            <div
              className="inline-flex rounded-lg border p-0.5 text-xs font-medium"
              style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}
              role="tablist"
              aria-label="View mode"
            >
              {(
                [
                  { key: 'company', label: 'Company-wide', icon: <Building2 className="h-3.5 w-3.5" /> },
                  { key: 'individual', label: 'Individual Employee', icon: <User className="h-3.5 w-3.5" /> },
                ] as const
              ).map((t) => {
                const active = viewMode === t.key;
                return (
                  <button
                    key={t.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => switchView(t.key)}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1 transition"
                    style={{
                      backgroundColor: active ? 'var(--bg-card)' : 'transparent',
                      color: active ? 'var(--text-primary)' : 'var(--text-muted)',
                      fontWeight: active ? 700 : 500,
                      boxShadow: active ? '0 1px 2px rgba(0,0,0,0.08)' : 'none',
                    }}
                  >
                    {t.icon}
                    {t.label}
                  </button>
                );
              })}
            </div>
          </div>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            {viewMode === 'company' ? (
              'Real-time attendance health, leave trends & workforce compliance across the organization.'
            ) : (
              <>
                One employee, one month, day by day.{' '}
                <Link href={`/workforce/attendance/monthly`} className="underline">
                  Back to monthly grid
                </Link>
              </>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-2 rounded-lg border p-1.5" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
            <div className="w-64">
              <SearchableSelect
                value={employeeId}
                options={employeeOptions}
                onChange={(v) => selectEmployee(v === '' ? '' : Number(v))}
                placeholder="All employees — pick one for individual view…"
              />
            </div>
            <div className="h-8 w-px self-center" style={{ backgroundColor: 'var(--border-main)' }} aria-hidden />
            <div className="flex items-center gap-1">
              <button
                onClick={() => shiftMonth(-1)}
                className="flex h-10 w-9 items-center justify-center rounded-lg hover:bg-[var(--bg-hover)]"
                style={{ color: 'var(--text-primary)' }}
                aria-label="Previous month"
              >
                <Icon name="chevron" size={16} strokeWidth={2} style={{ transform: 'rotate(180deg)' }} />
              </button>
              <div className="w-32">
                <SearchableSelect
                  value={month}
                  onChange={(v) => setMonth(Number(v))}
                  options={Array.from({ length: 12 }, (_, i) => ({
                    label: new Date(2000, i, 1).toLocaleString('default', { month: 'long' }),
                    value: i + 1,
                  }))}
                />
              </div>
              <input
                type="number" step="any"
                value={year}
                onChange={(e) => setYear(Number(e.target.value))}
                className="h-10 w-20 rounded-lg border px-3 text-sm"
                style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', borderColor: 'var(--border-main)' }}
              />
              <button
                onClick={() => shiftMonth(1)}
                className="flex h-10 w-9 items-center justify-center rounded-lg hover:bg-[var(--bg-hover)]"
                style={{ color: 'var(--text-primary)' }}
                aria-label="Next month"
              >
                <Icon name="chevron" size={16} strokeWidth={2} />
              </button>
            </div>
          </div>
          {data && viewMode === 'individual' && (
            <StatusBadge tone={periodStatusTone(data.monthStatus)} size="sm">
              {data.monthStatus === 'FROZEN' ? '🔒 Frozen' : data.monthStatus}
            </StatusBadge>
          )}
          <PreviewButton
            className="h-10"
            source={`/api/biometric/export?year=${year}&month=${month}${employeeId ? `&employeeId=${employeeId}` : ''}`}
            title={`Attendance Report — ${month}/${year}`}
            fileName={`attendance-${year}-${month}.csv`}
          />
          <Button
            variant="primary"
            size="sm"
            className="h-10"
            leftIcon={<Download className="h-3.5 w-3.5" />}
            onClick={() =>
              downloadUrl(`/api/biometric/export?year=${year}&month=${month}${employeeId ? `&employeeId=${employeeId}` : ''}`)
            }
          >
            Export Report
          </Button>
        </div>
      </div>

      {viewMode === 'company' && (
        <CompanyOverviewDashboard
          year={year}
          month={month}
          employees={employees}
          onSelectEmployee={(id) => selectEmployee(id)}
        />
      )}

      {viewMode === 'individual' && !employeeId && !loading && (
        <EmptyState
          title="Pick an employee"
          description="Choose an employee from the selector above to see their day-by-day month."
          compact
        />
      )}

      {viewMode === 'individual' && loading && !data && (
        <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Loading…</p>
      )}

      {viewMode === 'individual' && data && s && (
        <>
          {/* Exception flags — scannable, at the top: what needs a look before scrolling to the day-by-day detail. */}
          {exceptionFlags.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              {exceptionFlags.map((f) =>
                f.href ? (
                  <Link key={f.key} href={`${f.href}?employeeId=${data.employee.id}`}>
                    <StatusBadge tone={f.tone} dot>{f.label}</StatusBadge>
                  </Link>
                ) : (
                  <StatusBadge key={f.key} tone={f.tone} dot>{f.label}</StatusBadge>
                )
              )}
            </div>
          ) : (
            <StatusBadge tone="success" dot>No exceptions this month</StatusBadge>
          )}

          <div className="card px-5 py-4 text-sm">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <Link
                href={`/employees/${data.employee.id}`}
                className="font-semibold hover:underline"
                style={{ color: 'var(--text-primary)' }}
                title="Open employee profile"
              >
                {data.employee.name}
              </Link>
              <span style={{ color: 'var(--text-secondary)' }}>{data.employee.employeeCode}</span>
              <span className="ml-auto font-medium" style={{ color: 'var(--text-primary)' }}>
                {monthLabel}
              </span>
            </div>
            {/* Empty fields are left out rather than shown as "—". */}
            <dl className="mt-3 grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-4">
              {(
                [
                  ['Department', data.employee.department],
                  ['Sub Department', data.employee.subDepartment],
                  ['Designation', data.employee.designation],
                  ['Unit', data.employee.unit],
                  ['Official Mobile', data.employee.officialMobile],
                  ['Personal Mobile', data.employee.personalMobile],
                  ['Reporting Manager 1', data.employee.reportingManager],
                  ['Reporting Manager 2', data.employee.secondReportingManager],
                  ['Attendance Sites', data.employee.attendanceSites?.length ? data.employee.attendanceSites.join(', ') : null],
                  [
                    'Shift',
                    data.employee.shiftLabel + (data.employee.shiftAssignmentType === 'ROTATIONAL' ? ' (rotational)' : ''),
                  ],
                ] as [string, string | null | undefined][]
              )
                .filter(([, v]) => !!v && String(v).trim())
                .map(([label, value]) => (
                  <div key={label} className="min-w-0">
                    <dt className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-secondary)' }}>
                      {label}
                    </dt>
                    <dd className="truncate" style={{ color: 'var(--text-primary)' }} title={String(value)}>
                      {value}
                    </dd>
                  </div>
                ))}
            </dl>
          </div>

          {/* Trend — this employee's last 6 months, so the current month reads as normal or as an outlier. */}
          <div className="card p-4">
            <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-secondary)' }}>
              6-Month Trend
            </div>
            {trendLoading && !trend ? (
              <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>Loading…</p>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <p className="mb-1 text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Present days</p>
                  <MiniBarChart
                    height={64}
                    data={(trend ?? []).map((t) => ({ label: t.label, values: [t.presentDays] }))}
                    series={[{ name: 'Present', color: 'var(--color-success)' }]}
                  />
                </div>
                <div>
                  <p className="mb-1 text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>LOP days</p>
                  <MiniBarChart
                    height={64}
                    data={(trend ?? []).map((t) => ({ label: t.label, values: [t.lopDays] }))}
                    series={[{ name: 'LOP', color: 'var(--color-danger)' }]}
                  />
                </div>
                <div>
                  <p className="mb-1 text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>OT hours (system)</p>
                  <MiniBarChart
                    height={64}
                    data={(trend ?? []).map((t) => ({ label: t.label, values: [t.otHours] }))}
                    series={[{ name: 'OT hrs', color: 'var(--color-info)' }]}
                  />
                </div>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <Stat label="Present" value={s.presentDays} sub={`of ${s.totalDays} days`} />
            <Stat label="Paid days" value={s.paidDays} sub={`WO ${s.weeklyOffDays} · Hol ${s.holidayDays} · Leave ${s.leaveDays}`} />
            <Stat label="Absent / LOP" value={`${s.absentDays} / ${s.lopDays}`} />
            <Stat label="Late come" value={s.lateComeCount} sub={`${hm(s.lateComeMinutes)} h total`} />
            <Stat label="Working time" value={`${hm(s.workingMinutes)} h`} sub={`expected ${hm(s.expectedWorkingMinutes)} h`} />
            <Stat label="Approved OT" value={`${hm(s.otApprovedMinutes)} h`} sub={`system ${hm(s.otCalculatedMinutes)} h`} />
            <Stat
              label="Permission"
              value={`${s.permissionApprovedHours.toFixed(2)} h`}
              sub={
                s.permissionExcessHours > 0
                  ? `${s.permissionExcessHours.toFixed(2)} h over the ${s.permissionFreeHours.toFixed(2)} h allowance`
                  : `free ${s.permissionFreeHours.toFixed(2)} h · pending ${s.permissionPendingHours.toFixed(2)} h`
              }
            />
          </div>

          <div className="flex items-center justify-between">
            <Tabs
              variant="segmented"
              tabs={[{ key: 'table', label: 'Table' }, { key: 'calendar', label: 'Calendar' }]}
              active={dayView}
              onChange={setDayView}
            />
            {dayView === 'table' && <div className="flex flex-wrap items-center gap-2">{dayFilters.controls}</div>}
          </div>

          {dayView === 'calendar' ? (
            <CalendarView days={data.days} employeeId={data.employee.id} />
          ) : (
          <div className="card overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr style={{ backgroundColor: 'var(--bg-hover)', color: 'var(--text-secondary)' }}>
                  {['#', 'Date', 'Day', 'Status', 'In', 'Out', 'Work (min)', 'Late (min)', 'Early (min)', 'Permission (h)', 'OT Raw (min)', 'OT Pay (min)', 'LOM (min)', 'Shift', ''].map((h, i) => (
                    <th
                      key={h || i}
                      className={`whitespace-nowrap px-2 py-2 font-medium ${i >= 4 && i <= 12 ? 'text-right' : 'text-left'}`}
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={15} className="px-4 py-8 text-center" style={{ color: 'var(--text-secondary)' }}>
                      Loading...
                    </td>
                  </tr>
                ) : (
                  dayFilters.filtered.map((d) => {
                    const upcoming = d.status === 'Upcoming';
                    const baseBg = rowTint(d.status) ?? 'transparent';
                    const flag = dayFlagLink(d);
                    return (
                      <tr
                        key={d.date}
                        className="transition-colors"
                        style={{ borderTop: '1px solid var(--border-main)', backgroundColor: baseBg, color: 'var(--text-primary)', opacity: upcoming ? 0.45 : 1 }}
                        onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--bg-hover)')}
                        onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = baseBg)}
                      >
                        <td className="px-2 py-1.5 tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                          {d.day}
                        </td>
                        <td className="whitespace-nowrap px-2 py-1.5 tabular-nums">{d.date.split('-').reverse().join('-')}</td>
                        <td className="px-2 py-1.5" style={{ color: d.weekday === 'Sunday' ? '#1e40af' : undefined }}>
                          {d.weekday}
                        </td>
                        <td className="px-2 py-1.5">
                          <StatusPill row={d} />
                        </td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{wallClock(d.inTime)}</td>
                        <td
                          className="px-2 py-1.5 text-right tabular-nums"
                          title={d.punchPairInvalid ? 'Out-punch is earlier than in-punch — check this day' : undefined}
                          style={{ color: d.punchPairInvalid ? '#b91c1c' : undefined }}
                        >
                          {wallClock(d.outTime)}
                          {d.punchPairInvalid ? ' ⚠' : ''}
                        </td>
                        <td className="px-2 py-1.5 text-right tabular-nums">
                          {d.workingMinutes > 0 ? d.workingMinutes : <span style={{ color: 'var(--text-secondary)' }}>0</span>}
                        </td>
                        <td className="px-2 py-1.5 text-right tabular-nums" style={{ color: d.lateMinutes > 0 ? '#b45309' : undefined }}>
                          {minutesCell(d.lateMinutes)}
                        </td>
                        <td className="px-2 py-1.5 text-right tabular-nums" style={{ color: d.earlyOutMinutes > 0 ? '#b45309' : undefined }}>
                          {minutesCell(d.earlyOutMinutes)}
                        </td>
                        <td className="px-2 py-1.5 text-right tabular-nums" title={d.permissionDetail ?? undefined}>
                          <PermissionCell row={d} />
                        </td>
                        <td className="px-2 py-1.5 text-right tabular-nums" title={d.otApprovalStatus ? `OT ${d.otApprovalStatus}` : undefined}>
                          {minutesCell(d.otMinutesCalculated)}
                        </td>
                        <td className="px-2 py-1.5 text-right tabular-nums" style={{ color: d.otPayableMinutes > 0 ? '#166534' : undefined }}>
                          {minutesCell(d.otPayableMinutes)}
                        </td>
                        <td className="px-2 py-1.5 text-right tabular-nums" style={{ color: d.lomMinutes > 0 ? '#b45309' : undefined }}>
                          {minutesCell(d.lomMinutes)}
                        </td>
                        <td className="whitespace-nowrap px-2 py-1.5" style={{ color: 'var(--text-secondary)' }}>
                          {d.shiftName ?? '—'}
                        </td>
                        <td className="px-2 py-1.5 text-right whitespace-nowrap">
                          {flag && (
                            <Link
                              href={`${flag.href}?employeeId=${data.employee.id}`}
                              title={`${flag.reason} — open ${flag.href === '/workforce/mispunch' ? 'Mispunch Correction' : 'Permission Approval'}`}
                              className="mr-2 text-sm"
                              style={{ color: flag.href === '/workforce/mispunch' ? 'var(--color-danger)' : 'var(--color-warning)' }}
                            >
                              ⚑
                            </Link>
                          )}
                          {!upcoming && (
                            <Link
                              href={`/workforce/attendance/daily?date=${d.date}&employeeId=${data.employee.id}`}
                              title={data.monthStatus === 'FROZEN' ? 'Month is frozen — view only' : `Edit ${data.employee.name}'s attendance for this day`}
                              className="text-sm"
                              style={{ color: data.monthStatus === 'FROZEN' ? '#9ca3af' : 'var(--primary)' }}
                            >
                              {data.monthStatus === 'FROZEN' ? '🔒' : '✎'}
                            </Link>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          )}

          {anyInferred && (
            <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              * Sundays without punches are shown as Weekly Off. The stored status is kept unchanged and visible on hover; this display rule goes away once the weekly-off master is confirmed.
            </p>
          )}

          {(() => {
            const C = {
              present: toneColors('success').fg, half: toneColors('warning').fg, onDuty: toneColors('info').fg,
              permission: toneColors('accent').fg, off: 'var(--text-muted)', holiday: '#8b5cf6',
              leave: toneColors('info').fg, absent: toneColors('danger').fg, lop: '#b91c1c', missing: toneColors('warning').fg,
            };
            const balance = s.permissionBalanceHours ?? Math.max(0, s.permissionFreeHours - s.permissionApprovedHours - s.permissionPendingHours);
            const diff = s.workingMinutes - s.expectedWorkingMinutes;
            const usedPermission = s.permissionApprovedHours + s.permissionPendingHours;
            return (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-5">
                <MonthSummaryCard
                  title="Attendance"
                  icon="attendance"
                  headline={`${s.presentDays} present`}
                  headlineSub={`${s.absentDays + s.lopDays} absent / LOP · ${s.missingPunchDays} missing punch`}
                  visual={
                    <SegmentBar
                      parts={[
                        { label: 'Present', value: s.presentDays, color: C.present },
                        { label: 'Half day', value: s.halfDays, color: C.half },
                        { label: 'On duty', value: s.onDutyDays, color: C.onDuty },
                        { label: 'Permission', value: s.permissionDays, color: C.permission },
                        { label: 'Leave', value: s.leaveDays, color: C.leave },
                        { label: 'Weekly off', value: s.weeklyOffDays, color: C.off },
                        { label: 'Holiday', value: s.holidayDays, color: C.holiday },
                        { label: 'Absent', value: s.absentDays, color: C.absent },
                        { label: 'LOP', value: s.lopDays, color: C.lop },
                        { label: 'Missing punch', value: s.missingPunchDays, color: C.missing },
                      ]}
                    />
                  }
                  rows={[
                    { label: 'Present', value: s.presentDays, dot: C.present },
                    { label: 'Half day', value: s.halfDays, dot: C.half },
                    { label: 'On duty', value: s.onDutyDays, dot: C.onDuty },
                    { label: 'Permission (status)', value: s.permissionDays, dot: C.permission },
                    { label: 'Weekly off', value: s.weeklyOffDays, dot: C.off },
                    { label: 'Holiday', value: s.holidayDays, dot: C.holiday },
                    { label: 'Leave', value: s.leaveDays, dot: C.leave },
                    { label: 'Absent', value: s.absentDays, dot: C.absent, tone: 'danger' },
                    { label: 'LOP', value: s.lopDays, dot: C.lop, tone: 'danger' },
                    { label: 'Missing punch', value: s.missingPunchDays, dot: C.missing, tone: 'warning' },
                    { label: 'Out before in', value: s.invalidPunchPairDays, tone: 'danger', hint: 'Out-punch earlier than the in-punch — needs correction' },
                  ]}
                />
                <MonthSummaryCard
                  title="Days"
                  icon="calendar"
                  headline={`${s.paidDays} / ${s.totalDays}`}
                  headlineSub={`paid days · month ${String(data.monthStatus).toLowerCase()}`}
                  visual={
                    <SegmentBar
                      parts={[
                        { label: 'Biometric', value: s.biometricDays, color: toneColors('success').fg },
                        { label: 'App', value: s.appDays, color: toneColors('info').fg },
                        { label: 'HRMS', value: s.hrmsDays, color: toneColors('accent').fg },
                        { label: 'Manual', value: s.manualDays, color: toneColors('warning').fg },
                      ]}
                    />
                  }
                  rows={[
                    { label: 'Total days', value: s.totalDays },
                    { label: 'Paid days', value: s.paidDays, tone: 'success' },
                    { label: 'LOP days', value: s.lopDays, tone: 'danger' },
                    { label: 'Biometric days', value: s.biometricDays, dot: toneColors('success').fg },
                    { label: 'App days', value: s.appDays, dot: toneColors('info').fg },
                    { label: 'HRMS days', value: s.hrmsDays, dot: toneColors('accent').fg },
                    { label: 'Manual days', value: s.manualDays, dot: toneColors('warning').fg },
                    { label: 'Merged (multi-source)', value: s.mergedDays },
                    { label: 'Month status', value: String(data.monthStatus), muted: false },
                  ]}
                />
                <MonthSummaryCard
                  title="Timing"
                  icon="clock"
                  headline={hm(s.workingMinutes)}
                  headlineSub={`worked of ${hm(s.expectedWorkingMinutes)} expected`}
                  visual={<ProgressBar value={s.workingMinutes} max={s.expectedWorkingMinutes} color={diff < 0 ? toneColors('warning').fg : toneColors('success').fg} />}
                  rows={[
                    { label: 'Late come', value: s.lateComeCount ? `${s.lateComeCount} d · ${hm(s.lateComeMinutes)}` : 0, tone: 'warning', hint: 'After the shift grace' },
                    { label: 'Early go', value: s.earlyGoCount ? `${s.earlyGoCount} d · ${hm(s.earlyGoMinutes)}` : 0, tone: 'warning' },
                    { label: 'Shift time', value: hm(s.shiftMinutes) },
                    { label: 'Working time', value: hm(s.workingMinutes) },
                    { label: 'Expected hours', value: hm(s.expectedWorkingMinutes) },
                    { label: 'Difference', value: `${diff > 0 ? '+' : ''}${hm(diff)}`, tone: diff < 0 ? 'danger' : 'success', muted: diff === 0 },
                  ]}
                />
                <MonthSummaryCard
                  title="Extra time"
                  icon="star"
                  headline={hm(s.preExtraMinutes + s.postExtraMinutes)}
                  headlineSub={`before + after shift · ${hm(s.otApprovedMinutes)} OT approved`}
                  visual={
                    <SegmentBar
                      parts={[
                        { label: 'Before shift', value: s.preExtraMinutes, color: toneColors('info').fg },
                        { label: 'After shift', value: s.postExtraMinutes, color: toneColors('accent').fg },
                      ]}
                    />
                  }
                  rows={[
                    { label: 'Before shift', value: hm(s.preExtraMinutes), dot: toneColors('info').fg },
                    { label: 'After shift', value: hm(s.postExtraMinutes), dot: toneColors('accent').fg },
                    { label: 'System OT', value: hm(s.otCalculatedMinutes) },
                    { label: 'Approved OT', value: hm(s.otApprovedMinutes), tone: 'success' },
                    { label: 'Pending / rejected', value: `${s.otPendingCount} / ${s.otRejectedCount}`, tone: s.otPendingCount ? 'warning' : 'default' },
                  ]}
                />
                <MonthSummaryCard
                  title="Permission"
                  icon="approval"
                  headline={`${balance.toFixed(2)} h`}
                  headlineSub={`left of ${s.permissionFreeHours.toFixed(2)} h free this month`}
                  visual={<ProgressBar value={usedPermission} max={s.permissionFreeHours} color={s.permissionExcessHours > 0 ? toneColors('danger').fg : toneColors('accent').fg} />}
                  rows={[
                    { label: 'Days with permission', value: s.permissionRequestDays },
                    { label: 'Approved', value: `${s.permissionApprovedHours.toFixed(2)} h`, tone: 'success' },
                    { label: 'Pending', value: `${s.permissionPendingHours.toFixed(2)} h`, tone: 'warning' },
                    { label: 'Free allowance', value: `${s.permissionFreeHours.toFixed(2)} h / month`, muted: false },
                    { label: 'Balance', value: `${balance.toFixed(2)} h`, muted: false, hint: 'Free allowance − approved − pending' },
                    { label: 'Excess (over allowance)', value: `${s.permissionExcessHours.toFixed(2)} h`, tone: 'danger' },
                  ]}
                />
              </div>
            );
          })()}
        </>
      )}
    </div>
  );
}

export default function AttendanceOverviewPage() {
  // useSearchParams needs a Suspense boundary for static prerendering.
  return (
    <Suspense fallback={null}>
      <OverviewInner />
    </Suspense>
  );
}
