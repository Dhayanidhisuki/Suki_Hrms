'use client';

import { cycleDates, salaryCycle, type CycleRule } from '@/lib/salaryCycle';
import { Suspense, useState, useEffect, useMemo } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { ReportBarChart } from '@/components/ui/ReportCharts';
import { FlagBars } from './FlagBars';
import { Button, KPICard, OverlayModal, PageHeader, PreviewButton, SearchableSelect, SectionCard, StatusBadge, Tabs, useToast } from '@/components/ui';
import { MyTeamTodayPanel } from '@/components/ess/MyTeamTodayPanel';
import Icon from '@/components/layout/NavIcons';
import { handleExport, exportBlob, type ExportOptions } from '@/lib/export-utils';
import { fetchCurrentUser } from '@/lib/currentUser';
import { ArrowRight, LayoutGrid, Pin, Megaphone } from 'lucide-react';
import { AnnouncementBadge, CategoryIcon } from '@/components/ess/AnnouncementBadge';
import { CelebrationsCard } from '@/components/ess/CelebrationsCard';
import { MyAssetsCard } from '@/components/ess/MyAssetsCard';
import { empId } from '@/lib/employeeId';
import { MyAttendancePanel } from '@/components/ess/attendance/MyAttendancePanel';

// ── Types matching /api/workforce/my-dashboard ────────────────────────────────

interface Profile {
  employeeCode: string;
  oldEmployeeCode: string | null;
  firstName: string;
  name: string;
  status: string;
  lifecycleState: string | null;
  photoPath: string | null;
  email: string | null;
  mobile: string | null;
  company: string | null;
  joinDate: string | null;
  department: string | null;
  designation: string | null;
  employeeType: string | null;
  reportingManager: string | null;
  reportingManagerCode: string | null;
  category: string | null;
}

interface DayRow {
  id: number;
  date: string;
  status: string;
  inTime: string | null;
  outTime: string | null;
  workingMinutes: number;
  lateMinutes: number;
  earlyOutMinutes: number;
  otMinutesCalculated: number;
  otMinutesApproved: number | null;
  otApprovalStatus: string | null;
  shiftMaster: { code: string; name: string } | null;
  /** What was actually applied for that day (leave type or Comp-Off), when
   *  a request covers it — overrides the raw attendance status for display. */
  requestLabel: string | null;
}

interface MonthSummary {
  presentDays?: number;
  absentDays?: number;
  leaveDays?: number;
  halfDays?: number;
  weeklyOffs?: number;
  holidays?: number;
  totalWorkingMinutes?: number;
  totalOtMinutes?: number;
  [key: string]: unknown;
}

interface LeaveBal {
  leaveMasterId: number;
  code: string;
  name: string;
  opening: number;
  accrued: number;
  availed: number;
  carryForwardIn: number;
  adjusted: number;
  total: number;
  used: number;
  available: number;
  closing: number;
  pendingApproval: number;
}

interface DashboardPayload {
  profile: Profile;
  today: DayRow | null;
  month: { year: number; month: number; days: DayRow[]; summary: MonthSummary | null; cycleRule?: CycleRule | null };
  leaveBalances: LeaveBal[];
  permission: {
    freeHoursPerMonth: number;
    approvedHours: number;
    pendingHours: number;
    usedHours: number;
    remainingHours: number;
  } | null;
  compOffBalance: {
    available: number;
    earned: number;
    used: number;
    expired: number;
    encashed: number;
  } | null;
  serviceRecords: {
    wfh: { approvedYear: number; approvedDaysYear?: number; pendingNow: number };
    onDuty: { approvedYear: number; approvedDaysYear?: number; pendingNow: number };
    mispunch: { approvedYear: number; pendingNow: number };
    shiftChange: { approvedYear: number; pendingNow: number };
    ot: { approvedHoursYear: number; pendingNow: number };
  };
  requests: Record<string, number>;
  approvals: Record<string, number>;
  isManager: boolean;
  latestPayslip: { id: number; netSalary: string; payrollRun: { year: number; month: number } } | null;
}

interface AnnouncementItem {
  id: number;
  title: string;
  category: string;
  priority: string;
  publishedAt: string | null;
  readAt: string | null;
}

// ── Attendance flag colours (matches the reference legend) ────────────────────

/** "2.5h", "4h" — trailing zeros are noise on a dashboard tile. */
const hrs = (n: number) => `${Number(n).toFixed(2).replace(/\.?0+$/, '')}h`;

/** Decimal hours as "22 min" / "1h 38m" — permission is asked for in minutes, and 1.63h reads as nothing. */
const hm = (n: number) => {
  const total = Math.round(Number(n) * 60);
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
};

const FLAG_META: Record<string, { label: string; color: string }> = {
  present:   { label: 'Present',   color: '#4f7df3' },
  late:      { label: 'Late',      color: '#f0b429' },
  earlyOut:  { label: 'Early Out', color: '#2ec4b6' },
  halfDay:   { label: 'Half Day',  color: '#f7d154' },
  absent:    { label: 'Absent',    color: '#ef5a3c' },
  shortDay:  { label: 'Short Day', color: '#f97316' },
  leave:     { label: 'Leave',     color: '#a855f7' },
  holiday:   { label: 'Holiday',   color: '#22b573' },
  weeklyOff: { label: 'Off',       color: '#94a3b8' },
  missing:   { label: 'Missing',   color: '#ec4899' },
  onDuty:    { label: 'On Duty',   color: '#0ea5e9' },
  wfh:       { label: 'WFH',       color: '#8b5cf6' },
  shiftPending: { label: 'Shift Pending', color: '#64748b' },
  lop:       { label: 'LOP',       color: '#b91c1c' },
  none:      { label: 'No Data',   color: '#3d4756' },
};

/**
 * DailyAttendance.status is a free string; the flag keys are what the colour
 * map is built on. flagForDay derives a flag from a whole row (it also reads
 * late/early minutes); this maps a bare status for the aggregated series,
 * where those minute columns are not carried.
 */
const STATUS_TO_FLAG: Record<string, string> = {
  Present: 'present',
  HalfDay: 'halfDay',
  Absent: 'absent',
  Leave: 'leave',
  // A permission day is a worked day with a short gap — same flag as the daily chart.
  Permission: 'shortDay',
  Holiday: 'holiday',
  WeeklyOff: 'weeklyOff',
  MissingPunch: 'missing',
  OnDuty: 'onDuty',
  WFH: 'wfh',
  LOP: 'lop',
  ShiftPending: 'shiftPending',
};

function flagForDay(d: DayRow | undefined): keyof typeof FLAG_META {
  if (!d) return 'none';
  switch (d.status) {
    case 'Present':
      if (d.lateMinutes > 0) return 'late';
      if (d.earlyOutMinutes > 0) return 'earlyOut';
      return 'present';
    case 'Absent': return 'absent';
    case 'HalfDay': return 'halfDay';
    case 'Leave': return 'leave';
    case 'WeeklyOff': return 'weeklyOff';
    case 'Holiday': return 'holiday';
    case 'MissingPunch': return 'missing';
    case 'Permission': return 'shortDay';
    case 'OnDuty': return 'onDuty';
    case 'WFH': return 'wfh';
    case 'LOP': return 'lop';
    case 'ShiftPending': return 'shiftPending';
    default: return 'present';
  }
}

// Punch times are stored as the workplace's (India) wall-clock digits in a UTC
// field — 09:35Z means 9:35 AM — so they are read with timeZone: 'UTC', exactly
// as Daily Attendance and the ESS Attendance page do. Converting to
// 'Asia/Kolkata' would add 5:30 (9:35 AM -> 3:05 PM).
const fmtTime = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'UTC' }) : '-';

const fmtTimeSecs = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true, timeZone: 'UTC' }) : null;

const fmtDate = (iso: string | null | undefined, opts?: Intl.DateTimeFormatOptions) =>
  iso ? new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: '2-digit', timeZone: 'UTC', ...opts }) : '-';

/** Heading for a flag-summary period: a week is "7 Sep – 13 Sep 2026", a month "September 2026", a year "2026". */
function periodTitle(range: 'week' | 'month' | 'year', sort: string | undefined, label: string | undefined): string {
  if (!sort) return label ?? '';
  if (range === 'week') {
    const start = new Date(`${sort}T00:00:00Z`);
    const end = new Date(start);
    end.setUTCDate(end.getUTCDate() + 6);
    const f = (d: Date, withYear: boolean) =>
      d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}), timeZone: 'UTC' });
    return `${f(start, false)} – ${f(end, true)}`;
  }
  if (range === 'month') {
    const [y, m] = sort.split('-').map(Number);
    return `${MONTH_NAMES[m - 1]} ${y}`;
  }
  return sort;
}

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// ── Small components ──────────────────────────────────────────────────────────

function Donut({ available, total, color }: { available: number; total: number; color: string }) {
  const r = 34;
  const c = 2 * Math.PI * r;
  const pct = total > 0 ? Math.min(1, Math.max(0, available / total)) : 0;
  return (
    <svg width="92" height="92" viewBox="0 0 92 92">
      <circle cx="46" cy="46" r={r} fill="none" stroke="var(--chart-track)" strokeWidth="9" />
      <circle
        cx="46" cy="46" r={r} fill="none"
        stroke={color} strokeWidth="9" strokeLinecap="round"
        strokeDasharray={`${pct * c} ${c}`}
        transform="rotate(-90 46 46)"
      />
      <text x="46" y="40" textAnchor="middle" fontSize="10" fill="var(--text-muted)">Available</text>
      <text x="46" y="58" textAnchor="middle" fontSize="15" fontWeight="700" fill="var(--text-primary)">
        {available}/{total}
      </text>
    </svg>
  );
}

const DONUT_COLORS = ['#4f7df3', '#f5a623', '#22b573', '#a855f7', '#ef5a3c'];

// ── Page ──────────────────────────────────────────────────────────────────────

function DashboardOverview() {
  const toast = useToast();
  const now = new Date();
  const [year, setYear] = useState(now.getUTCFullYear());
  const [month, setMonth] = useState(now.getUTCMonth() + 1);
  const [metric, setMetric] = useState<'worked' | 'ot'>('worked');
  const [flagRange, setFlagRange] = useState<'week' | 'month' | 'year'>('month');
  const [flagData, setFlagData] = useState<{
    statuses: string[];
    buckets: Array<{ g: string; label: string; sort: string; status: string; count: number }>;
  } | null>(null);
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [entryTab, setEntryTab] = useState<'missing' | 'absent'>('missing');
  const [selectedDay, setSelectedDay] = useState<{ day: number; record: DayRow | null } | null>(null);
  const [selectedPeriod, setSelectedPeriod] = useState<number | null>(null);
  const [reqTab, setReqTab] = useState<'requests' | 'approvals'>('requests');
  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>([]);
  const [announcementsUnread, setAnnouncementsUnread] = useState(0);
  // The full month/year picker and the filled-area chart style are a
  // reporting-manager-only enhancement — a plain employee keeps the original
  // Current Month/Last Month dropdown and plain-line chart.
  const [isManager, setIsManager] = useState(false);
  // The Reporting Manager role sees its team panel even with nobody reporting yet.
  const [isRmRole, setIsRmRole] = useState(false);
  // Services button in the header — hidden when the Services menu is off for this login.
  const [servicesOn, setServicesOn] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchCurrentUser().then((me) => {
      if (cancelled) return;
      setIsManager(!!me?.isManager);
      setIsRmRole(!!me?.isReportingManagerRole);
      setServicesOn(!!me && me.essServicesEnabled !== false);
    });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/workforce/my-dashboard?year=${year}&month=${month}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => { if (!cancelled && json) setData(json); })
      .catch(() => { if (!cancelled) toast.error('Failed to load dashboard.'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [year, month, toast]);

  // True while a month switch fetch is in flight — the loaded payload still
  // reflects the previously selected month.
  const refreshing = data !== null && (data.month.year !== year || data.month.month !== month);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/workforce/my-attendance-flags?years=2')
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => { if (!cancelled && json) setFlagData(json); })
      .catch(() => { if (!cancelled) toast.error('Failed to load attendance flags.'); });
    return () => { cancelled = true; };
  }, [toast]);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/workforce/my-announcements')
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (cancelled || !json) return;
        setAnnouncements((json.data ?? []).slice(0, 5));
        setAnnouncementsUnread(json.unreadCount ?? 0);
      })
      .catch(() => { if (!cancelled) toast.error('Failed to load announcements.'); });
    return () => { cancelled = true; };
  }, [toast]);

  // The Mis-Punch page is blocked (server redirects to the dashboard) while its
  // approval flow is on Hold, so only offer the fix links when it is reachable.
  const [misPunchOpen, setMisPunchOpen] = useState(false);
  useEffect(() => {
    let cancelled = false;
    fetch('/api/approvals/flow-access')
      .then((res) => (res.ok ? res.json() : null))
      .then((json: { hidden?: string[] } | null) => {
        if (!cancelled && json) setMisPunchOpen(!(json.hidden ?? []).some((p) => p === '/ess/mis-punch' || p.startsWith('/ess/mis-punch/')));
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const cycleRule = data?.month.cycleRule ?? null;
  const monthDates = useMemo(() => cycleDates(salaryCycle(year, month, cycleRule)), [year, month, cycleRule]);

  const chartData = useMemo(() => {
    const byDay = new Map<string, DayRow>();
    for (const d of data?.month.days ?? []) byDay.set(d.date.slice(0, 10), d);
    return monthDates.map((iso) => {
      const row = byDay.get(iso);
      const flag = flagForDay(row);
      const minutes = metric === 'worked' ? (row?.workingMinutes ?? 0) : (row?.otMinutesApproved ?? row?.otMinutesCalculated ?? 0);
      return {
        day: `${Number(iso.slice(8, 10))} ${MONTH_NAMES[Number(iso.slice(5, 7)) - 1].slice(0, 3)}`,
        hours: Math.round((minutes / 60) * 100) / 100,
        flag,
        status: row?.status ?? 'No record',
        // Full row for the click-through dialog (absent on days with no record).
        record: row ?? null,
        // The bar's colour IS the attendance flag, so it travels with the row
        // rather than being looked up again at render time.
        color: FLAG_META[flag].color,
        // A day with no hours still shows a stub bar; fading it keeps it from
        // reading as a real value.
        fade: minutes === 0 ? 0.45 : 1,
      };
    });
  }, [data, monthDates, metric]);

  /** One line per attendance status across the chosen period buckets. */
  const flagSeries = useMemo(() => {
    type Bucket = { g: string; label: string; sort: string; status: string; count: number };
    let buckets: Bucket[];
    if (flagRange === 'week') {
      // Weeks of the selected month, counted from that month's own daily rows
      // (the flag API only carries the latest 12 weeks, so older months would
      // come back empty). A week that straddles a month edge only counts the
      // days that fall inside the selected month.
      const acc = new Map<string, Bucket>();
      for (const d of data?.month.days ?? []) {
        const day = new Date(d.date);
        const monday = new Date(day);
        monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
        const sort = monday.toISOString().slice(0, 10);
        const key = `${sort}|${d.status}`;
        const b = acc.get(key) ?? { g: 'week', label: `${monday.getUTCDate()} ${MONTH_NAMES[monday.getUTCMonth()].slice(0, 3)}`, sort, status: d.status, count: 0 };
        b.count += 1;
        acc.set(key, b);
      }
      buckets = Array.from(acc.values());
    } else if (flagRange === 'month') {
      // Months of the selected year.
      buckets = (flagData?.buckets ?? []).filter((b) => b.g === 'month' && b.sort.startsWith(`${year}-`));
    } else {
      buckets = (flagData?.buckets ?? []).filter((b) => b.g === 'year');
    }
    const columns = Array.from(new Set(buckets.map((b) => b.sort)))
      .sort()
      .map((sort) => ({ sort, label: buckets.find((b) => b.sort === sort)?.label ?? sort }));

    const byStatus = new Map<string, number[]>();
    for (const b of buckets) {
      const idx = columns.findIndex((c) => c.sort === b.sort);
      if (idx < 0) continue;
      const cells = byStatus.get(b.status) ?? Array(columns.length).fill(0);
      cells[idx] += b.count;
      byStatus.set(b.status, cells);
    }

    return {
      columns: columns.map((c) => c.label),
      sorts: columns.map((c) => c.sort),
      series: Array.from(byStatus.entries())
        // A status the employee never had would be a flat zero line; drop it
        // rather than crowd the legend with it.
        .filter(([, values]) => values.some((v) => v > 0))
        // A status this page has no flag for keeps its own name rather than
        // being lumped in as "No Data".
        .map(([status, values]) => ({
          name: FLAG_META[STATUS_TO_FLAG[status]]?.label ?? status,
          values,
          color: FLAG_META[STATUS_TO_FLAG[status]]?.color,
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  }, [flagData, flagRange, data, year]);

  // Full-month lists drive the counts; only the display list is cut to 8.
  const allMissingEntries = useMemo(
    () => (data?.month.days ?? []).filter((d) => d.status === 'MissingPunch' || (d.status === 'Present' && (!d.inTime || !d.outTime))),
    [data],
  );
  const allAbsentEntries = useMemo(
    () => (data?.month.days ?? []).filter((d) => d.status === 'Absent' || d.status === 'LOP'),
    [data],
  );
  const missingEntries = useMemo(() => allMissingEntries.slice(-8).reverse(), [allMissingEntries]);
  const absentEntries = useMemo(() => allAbsentEntries.slice(-8).reverse(), [allAbsentEntries]);

  const requestItems = [
    { key: 'leave',       label: 'Leave Requests',             href: '/ess/leave' },
    { key: 'mispunch',    label: 'Attendance (Mis-Punch) Requests', href: '/ess/mis-punch' },
    { key: 'permission',  label: 'Permission Requests',        href: '/ess/permission' },
    { key: 'onDuty',      label: 'On-Duty Requests',           href: '/ess/on-duty' },
    { key: 'wfh',         label: 'Remote Work (WFH) Requests', href: '/ess/wfh' },
    { key: 'shiftChange', label: 'Shift Change Requests',      href: '/ess/shift-change' },
    { key: 'loan',        label: 'Loan Requests',              href: '/ess/loans' },
    { key: 'compOff',     label: 'Comp-Off Requests',          href: '/ess/comp-off' },
    { key: 'encashment',  label: 'Leave Encashment Requests',  href: '/ess/leave-encashment' },
    { key: 'otRequest',   label: 'OT Requests',                href: '/ess/ot-request' },
  ];

  const approvalItems = [
    { key: 'leave',      label: 'Leave Approvals',      href: '/approvals/workforce/leave' },
    { key: 'mispunch',   label: 'Mis-Punch Approvals',  href: '/approvals/workforce/mispunch' },
    { key: 'permission', label: 'Permission Approvals', href: '/approvals/workforce/permission' },
    { key: 'onDuty',     label: 'On-Duty Approvals',    href: '/approvals/workforce/on-duty' },
    { key: 'wfh',        label: 'WFH Approvals',        href: '/approvals/workforce/wfh' },
    { key: 'ot',         label: 'OT Approvals',         href: '/approvals/workforce/overtime' },
  ];

  const profile = data?.profile;
  const today = data?.today;
  const summary = data?.month.summary;
  const signedInAt = fmtTimeSecs(today?.inTime);
  const signedOutAt = fmtTimeSecs(today?.outTime);

  // Summary Decimal columns arrive as strings, so coerce. Fallbacks follow
  // the monthly summary's own rules: present = Present/OnDuty + ½ HalfDay,
  // absent = Absent + ½ HalfDay (LOP kept separate, as lopDays).
  const monthDays = data?.month.days ?? [];
  const num = (v: unknown) => (v == null ? null : Number(v));
  const halfDayCount = monthDays.filter((d) => d.status === 'HalfDay').length;
  const presentDays = num(summary?.presentDays)
    ?? monthDays.filter((d) => ['Present', 'OnDuty'].includes(d.status)).length + 0.5 * halfDayCount;
  const absentDays = num(summary?.absentDays)
    ?? monthDays.filter((d) => d.status === 'Absent').length + 0.5 * halfDayCount;
  const lopDays = num(summary?.lopDays) ?? monthDays.filter((d) => d.status === 'LOP').length;
  const leaveDays = num(summary?.leaveDays) ?? monthDays.filter((d) => d.status === 'Leave').length;
  // The monthly summary has no worked-minutes column — always sum the days.
  const totalWorkedMin = monthDays.reduce((s, d) => s + (d.workingMinutes ?? 0), 0);
  // Approved OT only; pending/unapproved calculated OT is not counted.
  const totalOtMin = monthDays
    .filter((d) => d.otApprovalStatus === 'approved')
    .reduce((s, d) => s + (d.otMinutesApproved ?? 0), 0);

  const muted = { color: 'var(--text-muted)' };
  const fg = { color: 'var(--text-primary)' };

  const monthOptions = MONTH_NAMES.map((m, i) => ({ value: i + 1, label: m }));
  const yearOptions = Array.from({ length: 5 }, (_, i) => now.getUTCFullYear() - i).map((y) => ({ value: y, label: String(y) }));

  // Month and year are picked separately; the same pair drives both cards that
  // show it, since the whole dashboard follows one selected month.
  const monthYearSelects = (
    <>
      <div className="w-36">
        <SearchableSelect
          value={month}
          options={monthOptions}
          onChange={(v) => { if (v !== '') setMonth(Number(v)); }}
          placeholder="Month"
        />
      </div>
      <div className="w-28">
        <SearchableSelect
          value={year}
          options={yearOptions}
          onChange={(v) => { if (v !== '') setYear(Number(v)); }}
          placeholder="Year"
        />
      </div>
    </>
  );

  // Leave Balance export — shared by its download buttons and Preview.
  const leaveBalanceExport = (fmt: 'csv' | 'excel' | 'pdf'): ExportOptions => ({
    filename: `leave-balance_${year}`,
    format: fmt,
    title: `Leave Balance - ${year}`,
    data: (data?.leaveBalances ?? []).map((b) => ({
      'Leave Type': b.name,
      'Opening': b.opening.toFixed(1),
      'Accrued': b.accrued.toFixed(1),
      'Availed': b.availed.toFixed(1),
      'Closing Balance': b.closing.toFixed(1),
    })),
  });

  return (
    <div className="space-y-5">
      {/* AnnouncementPopup lives in AppShell now — it pops on every
          authenticated page, not just this dashboard. */}

      <PageHeader
        eyebrow="Self Service"
        title={`Hello ${profile?.firstName || 'there'}!`}
        description="We hope you're having a great day"
        actions={
          <>
            {servicesOn && (
              <Link
                href="/ess/services"
                className="group inline-flex h-11 items-center gap-2 rounded-full px-5 text-sm font-bold transition-colors hover:bg-[var(--primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]"
                style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-foreground, #fff)' }}
              >
                <LayoutGrid className="h-[18px] w-[18px]" aria-hidden />
                My Services
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
              </Link>
            )}
            {profile?.photoPath ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={profile.photoPath} alt={profile.name} className="h-11 w-11 rounded-full object-cover ring-2" style={{ ['--tw-ring-color' as never]: 'var(--primary)' }} />
            ) : (
              <span className="grid h-11 w-11 place-items-center rounded-full text-sm font-bold text-white" style={{ background: 'var(--primary)' }}>
                {(profile?.firstName ?? 'E')[0]}
              </span>
            )}
          </>
        }
      />

      {/* A reporting manager sees the team first, then their own cards below. */}
      {(isManager || isRmRole) && <MyTeamTodayPanel showEmpty={isRmRole} />}

      {/* Row 1: profile card + attendance flag chart */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {/* Profile card */}
        <SectionCard>
          <div className="flex flex-col items-center pt-2">
            <div className="relative">
              {profile?.photoPath ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={profile.photoPath} alt={profile.name} className="h-24 w-24 rounded-full object-cover" style={{ boxShadow: '0 0 0 3px var(--color-info-bg), 0 0 0 5px var(--color-info)' }} />
              ) : (
                <span className="grid h-24 w-24 place-items-center rounded-full text-2xl font-bold text-white" style={{ background: 'var(--primary)', boxShadow: '0 0 0 3px var(--primary-light), 0 0 0 5px var(--primary)' }}>
                  {(profile?.firstName ?? 'E')[0]}
                </span>
              )}
              <Link
                href="/ess/profile"
                title="Edit profile"
                className="absolute -bottom-1 -right-1 grid h-7 w-7 place-items-center rounded-full border"
                style={{ borderColor: 'var(--border-main)', color: 'var(--text-muted)', backgroundColor: 'var(--bg-card)' }}
              >
                <Icon name="edit" size={12} />
              </Link>
            </div>
            <h2 className="mt-4 text-lg font-bold" style={fg}>{profile?.name ?? (loading ? 'Loading…' : 'Employee')}</h2>
            <p className="text-xs" style={muted}>{profile?.designation ?? ''}</p>
            <div className="mt-2 flex gap-2">
              {profile?.employeeType && <StatusBadge tone="info">{profile.employeeType}</StatusBadge>}
              {profile?.lifecycleState && <StatusBadge tone="success">{profile.lifecycleState}</StatusBadge>}
            </div>
          </div>
          <div className="mt-5 space-y-2.5 text-[13px]">
            {[
              { icon: 'calendar' as const, text: profile?.mobile },
              { icon: 'calendar' as const, text: profile?.email },
              { icon: 'calendar' as const, text: profile?.department },
              { icon: 'calendar' as const, text: profile?.joinDate ? fmtDate(profile.joinDate) : null },
              // Reporting manager — labelled, because a bare name next to the
              // department reads as just another org field.
              {
                icon: 'manager' as const,
                text: profile?.reportingManager ? `Reports to ${profile.reportingManager}` : null,
              },
            ].filter((row) => Boolean(row.text)).map((row, i) => (
              <div key={i} className="flex items-center gap-2.5" style={muted}>
                <Icon name={row.icon === 'manager' ? 'profile' : 'calendar'} size={13} />
                <span className="truncate">{row.text}</span>
              </div>
            ))}
          </div>
        </SectionCard>

        {/* Attendance Flag Summary */}
        <SectionCard
          className="lg:col-span-2"
          title="Attendance Flag Summary"
          actions={
            <>
              <span className="rounded-full border px-3 py-1 text-xs font-medium" style={{ borderColor: 'var(--border-main)', color: 'var(--text-secondary)' }}>
                {profile?.name} {empId(profile)}
              </span>
              <div className="inline-flex rounded-full border p-0.5" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
                {(['week', 'month', 'year'] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setFlagRange(r)}
                    className="cursor-pointer rounded-full px-2.5 py-0.5 text-xs font-medium capitalize transition-colors"
                    style={
                      flagRange === r
                        ? { background: 'var(--primary)', color: '#fff' }
                        : { color: 'var(--text-muted)' }
                    }
                  >
                    {r}
                  </button>
                ))}
              </div>
              {monthYearSelects}
            </>
          }
        >
          <div className="mt-2 transition-opacity" style={{ minHeight: 240, opacity: refreshing || loading ? 0.45 : 1 }}>
            {/* Days counted per attendance flag, one stacked bar per period. The
                per-day hours bar chart moved below — it answers a different
                question (how long did I work) than this one (how did my days
                break down). */}
            <FlagBars
              columns={flagSeries.columns}
              series={flagSeries.series}
              onSelect={setSelectedPeriod}
              // Month and Year views plot several periods; the headline counts
              // only the one the month/year picker points at. Week view already
              // holds just the picked month's weeks, so it counts them all.
              focus={
                flagRange === 'month'
                  ? flagSeries.sorts.indexOf(`${year}-${String(month).padStart(2, '0')}`)
                  : flagRange === 'year'
                    ? flagSeries.sorts.indexOf(String(year))
                    : null
              }
              focusLabel={flagRange === 'year' ? `Figures for ${year}` : `Figures for ${MONTH_NAMES[month - 1]} ${year}`}
            />
          </div>
        </SectionCard>
      </div>

      <OverlayModal
        open={selectedPeriod !== null}
        onClose={() => setSelectedPeriod(null)}
        size="md"
        title={selectedPeriod !== null ? periodTitle(flagRange, flagSeries.sorts[selectedPeriod], flagSeries.columns[selectedPeriod]) : ''}
        subtitle="Attendance days by status"
      >
        {selectedPeriod !== null && (() => {
          const rows = flagSeries.series.map((s) => ({ name: s.name, color: s.color, days: s.values[selectedPeriod] ?? 0 }));
          const total = rows.reduce((sum, r) => sum + r.days, 0);
          return (
            <div className="pb-6">
              <dl className="divide-y text-sm" style={{ borderColor: 'var(--border-main)' }}>
                {rows.map((r) => (
                  <div key={r.name} className="flex items-center justify-between py-2" style={{ borderColor: 'var(--border-main)' }}>
                    <dt className="flex items-center gap-2" style={fg}>
                      <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: r.color }} />
                      {r.name}
                    </dt>
                    <dd className="font-medium" style={fg}>{r.days} day{r.days === 1 ? '' : 's'}</dd>
                  </div>
                ))}
                <div className="flex items-center justify-between py-2 font-semibold" style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}>
                  <dt>Total</dt>
                  <dd>{total} day{total === 1 ? '' : 's'}</dd>
                </div>
              </dl>
            </div>
          );
        })()}
      </OverlayModal>

      {/* Daily worked / OT hours — kept from the original card, which the flag
          summary above replaced. */}
      <SectionCard
        title={
          <span className="flex items-center gap-2">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="var(--color-info)" strokeWidth="2" strokeLinecap="round"><path d="M4 20V10M10 20V4M16 20v-8M22 20H2" /></svg>
            {metric === 'worked' ? 'Daily Worked Hours' : 'Daily OT Hours'}
          </span>
        }
        actions={
          <>
            <div className="w-44">
              <SearchableSelect
                value={metric}
                options={[
                  { value: 'worked', label: 'Total Worked Hours' },
                  { value: 'ot', label: 'OT Hours' },
                ]}
                onChange={(v) => { if (v !== '') setMetric(v as 'worked' | 'ot'); }}
                placeholder="Metric"
              />
            </div>
            <span className="text-[11px] font-medium" style={muted}>
              {MONTH_NAMES[month - 1]} {year}
            </span>
          </>
        }
      >
        <div className="mt-2 transition-opacity" style={{ height: 220, opacity: refreshing || loading ? 0.45 : 1 }}>
          <ReportBarChart
            data={chartData}
            xKey="day"
            yKey="hours"
            colorKey="color"
            opacityKey="fade"
            seriesName={metric === 'worked' ? 'Worked' : 'OT'}
            valueFormatter={(v, row) =>
              `${v} hrs · ${(row as { status?: string } | undefined)?.status ?? ''}`
            }
            // Axis prints the day number only ("29", not "29 Nov" — the card
            // already names the month) and skips numbers that would overlap on
            // a phone; the tooltip still says "29 Nov".
            xTickFormatter={(label) => label.split(' ')[0]}
            xInterval="preserveStartEnd"
            xTickAngle={0}
            xTickHeight={28}
            xTickFontSize={10}
            onBarClick={(row, i) => setSelectedDay({ day: i + 1, record: (row as { record: DayRow | null }).record })}
          />
        </div>
      </SectionCard>

      <OverlayModal
        open={selectedDay !== null}
        onClose={() => setSelectedDay(null)}
        size="md"
        title={selectedDay ? String(selectedDay.day) : ''}
        subtitle="Attendance for the day"
      >
        {selectedDay && (() => {
          const r = selectedDay.record;
          const flag = flagForDay(r ?? undefined);
          const rows: [string, string][] = r
            ? [
                ['In', fmtTime(r.inTime)],
                ['Out', fmtTime(r.outTime)],
                ['Worked', hrs(r.workingMinutes / 60)],
                ['Shift', r.shiftMaster ? `${r.shiftMaster.name} (${r.shiftMaster.code})` : '-'],
                ['Late by', r.lateMinutes ? `${r.lateMinutes} min` : '-'],
                ['Early out', r.earlyOutMinutes ? `${r.earlyOutMinutes} min` : '-'],
                ['OT', hrs((r.otMinutesApproved ?? r.otMinutesCalculated ?? 0) / 60) + (r.otApprovalStatus ? ` · ${r.otApprovalStatus}` : '')],
              ]
            : [];
          return (
            <div className="pb-6">
              <div className="mb-4 flex items-center gap-2 text-sm font-semibold" style={fg}>
                <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: FLAG_META[flag].color }} />
                {r?.requestLabel ?? FLAG_META[flag].label}
              </div>
              {r ? (
                <dl className="divide-y text-sm" style={{ borderColor: 'var(--border-main)' }}>
                  {rows.map(([k, v]) => (
                    <div key={k} className="flex items-center justify-between py-2" style={{ borderColor: 'var(--border-main)' }}>
                      <dt style={muted}>{k}</dt>
                      <dd className="font-medium" style={fg}>{v}</dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <p className="text-sm" style={muted}>No attendance record for this day.</p>
              )}
            </div>
          );
        })()}
      </OverlayModal>

      {/* Row 2: today attendance | entries tabs | leave donuts | requests */}
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-4">
        {/* Today attendance */}
        <SectionCard title="Attendance">
          <div className="mt-4 flex flex-col items-center text-center">
            <span className="rounded-md border px-2.5 py-1 text-[11px]" style={{ borderColor: 'var(--border-main)', color: 'var(--text-muted)' }}>
              {new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })}
            </span>
            {signedInAt ? (
              <>
                <p className="mt-4 text-xs" style={muted}>You signed in today at</p>
                <p className="mt-1 text-2xl font-extrabold tracking-tight" style={fg}>{signedInAt}</p>
                {signedOutAt && <p className="mt-1 text-xs" style={muted}>Signed out at {signedOutAt}</p>}
              </>
            ) : (
              <>
                <p className="mt-4 text-xs" style={muted}>No sign-in recorded today</p>
                <p className="mt-1 text-2xl font-extrabold tracking-tight" style={fg}>--:--:--</p>
              </>
            )}
            {today?.status === 'MissingPunch' && misPunchOpen ? (
              <Link
                href={today?.date ? `/ess/mis-punch?date=${today.date.slice(0, 10)}` : '/ess/mis-punch'}
                className="mt-5 w-full rounded-xl py-2.5 text-center text-sm font-semibold text-white"
                style={{ background: 'var(--color-info)' }}
              >
                Fix Mis-Punch
              </Link>
            ) : (
              <Link
                href="/ess/dashboard?tab=attendance"
                className="mt-5 w-full rounded-xl py-2.5 text-center text-sm font-semibold text-white"
                style={{ background: 'var(--color-info)' }}
              >
                View My Attendance
              </Link>
            )}
          </div>
        </SectionCard>

        {/* Missing / Absent entries */}
        <SectionCard>
          <Tabs
            tabs={[
              { key: 'missing', label: 'Missing Entry', count: allMissingEntries.length },
              { key: 'absent', label: 'Absent Entry', count: allAbsentEntries.length },
            ]}
            active={entryTab}
            onChange={setEntryTab}
          />
          <table className="mt-3 w-full text-[12px]">
            <thead>
              <tr className="text-left" style={muted}>
                <th className="pb-2 font-medium">S.No</th>
                <th className="pb-2 font-medium">Date</th>
                <th className="pb-2 font-medium">In</th>
                <th className="pb-2 font-medium">Out</th>
                <th className="pb-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {(entryTab === 'missing' ? missingEntries : absentEntries).map((d, i) => (
                <tr key={d.id} className="border-t" style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}>
                  <td className="py-2">{String(i + 1).padStart(2, '0')}</td>
                  <td className="py-2">{fmtDate(d.date, { year: '2-digit' })}</td>
                  <td className="py-2">{fmtTime(d.inTime)}</td>
                  <td className="py-2">{fmtTime(d.outTime)}</td>
                  <td className="py-2">
                    {entryTab === 'missing' && misPunchOpen ? (
                      <Link
                        href={`/ess/mis-punch?date=${d.date.slice(0, 10)}`}
                        className="font-medium underline-offset-2 hover:underline"
                        style={{ color: '#ec4899' }}
                        title="Request a mis-punch correction for this day"
                      >
                        Missing · Fix →
                      </Link>
                    ) : (
                      <span
                        className="font-medium"
                        style={{ color: entryTab === 'missing' ? '#ec4899' : d.requestLabel ? 'var(--color-info)' : '#ef5a3c' }}
                      >
                        {entryTab === 'missing' ? 'Missing' : d.requestLabel ?? d.status}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
              {(entryTab === 'missing' ? missingEntries : absentEntries).length === 0 && (
                <tr><td colSpan={5} className="py-6 text-center" style={muted}>No {entryTab} entries this month</td></tr>
              )}
            </tbody>
          </table>
        </SectionCard>

        {/* Leave summary donuts */}
        <SectionCard title="Leave Summary">
          <div className="mt-4 flex flex-wrap items-center justify-around gap-4">
            {data?.leaveBalances.slice(0, 2).map((b, i) => (
              <div key={b.leaveMasterId} className="flex flex-col items-center">
                <Donut available={b.available} total={b.total} color={DONUT_COLORS[i % DONUT_COLORS.length]} />
                <p className="mt-2 text-center text-xs font-medium" style={fg}>{b.name}</p>
              </div>
            ))}
            {(!data || data.leaveBalances.length === 0) && !loading && (
              <p className="py-8 text-xs" style={muted}>No leave balances for {year}</p>
            )}
          </div>
          {data && data.leaveBalances.length > 2 && (
            <div className="mt-3 space-y-1.5 border-t pt-3" style={{ borderColor: 'var(--border-main)' }}>
              {data.leaveBalances.slice(2, 5).map((b) => (
                <div key={b.leaveMasterId} className="flex items-center justify-between text-xs">
                  <span style={muted}>{b.name}</span>
                  <span className="font-semibold" style={fg}>{b.available}/{b.total}</span>
                </div>
              ))}
            </div>
          )}
          <Link href="/ess/leave" className="mt-4 block text-center text-xs font-semibold" style={{ color: 'var(--color-info)' }}>
            View all leave →
          </Link>

          {/* Permission (short leave) balance for the current month. Hours
              awaiting approval are shown spent — the employee should not plan
              against hours they have already asked for. */}
          {data?.permission && (
            <div className="mt-4 border-t pt-3" style={{ borderColor: 'var(--border-main)' }}>
              <div className="flex items-baseline justify-between">
                <span className="text-xs font-semibold" style={fg}>Permission Balance</span>
                <span className="text-xs" style={muted}>{MONTH_NAMES[month - 1].slice(0, 3)} {year}</span>
              </div>
              <div className="mt-2 flex items-baseline gap-1">
                <span className="text-2xl font-bold" style={{ color: data.permission.remainingHours > 0 ? 'var(--color-info)' : '#ef5a3c' }}>
                  {hm(data.permission.remainingHours)}
                </span>
                <span className="text-xs" style={muted}>left of {hm(data.permission.freeHoursPerMonth)}</span>
              </div>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                <div
                  className="h-full rounded-full transition-all"
                  style={{
                    width: `${Math.min(100, data.permission.freeHoursPerMonth > 0 ? (data.permission.usedHours / data.permission.freeHoursPerMonth) * 100 : 0)}%`,
                    backgroundColor: data.permission.usedHours > data.permission.freeHoursPerMonth ? '#ef5a3c' : 'var(--color-info)',
                  }}
                />
              </div>
              <div className="mt-2 flex justify-between text-xs" style={muted}>
                {/* usedHours already includes the pending hours, so "Used" shows the approved part only. */}
                <span>Used {hm(data.permission.approvedHours)}</span>
                {data.permission.pendingHours > 0 && <span>{hm(data.permission.pendingHours)} awaiting approval</span>}
              </div>
              <Link href="/ess/permission" className="mt-3 block text-center text-xs font-semibold" style={{ color: 'var(--color-info)' }}>
                Apply for permission →
              </Link>
            </div>
          )}

          {/* Comp-off balance — earned by working a weekly-off/holiday, spent by
              taking a day off. `used` and `expired` are all-time running totals
              off CompOffBalance, not scoped to `year`; the balance is a running
              account, not something that resets each year the way leave does. */}
          {data?.compOffBalance && (
            <div className="mt-4 border-t pt-3" style={{ borderColor: 'var(--border-main)' }}>
              <div className="flex items-baseline justify-between">
                <span className="text-xs font-semibold" style={fg}>Comp-Off Balance</span>
                <span className="text-xs" style={muted}>days</span>
              </div>
              <div className="mt-2 flex items-baseline gap-1">
                <span className="text-2xl font-bold" style={{ color: data.compOffBalance.available > 0 ? 'var(--color-info)' : muted.color }}>
                  {data.compOffBalance.available}
                </span>
                <span className="text-xs" style={muted}>available of {data.compOffBalance.earned} earned</span>
              </div>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                <div
                  className="h-full rounded-full transition-all"
                  style={{
                    width: `${Math.min(100, data.compOffBalance.earned > 0 ? (data.compOffBalance.used / data.compOffBalance.earned) * 100 : 0)}%`,
                    backgroundColor: 'var(--color-info)',
                  }}
                />
              </div>
              <div className="mt-2 flex justify-between text-xs" style={muted}>
                <span>Used {data.compOffBalance.used}</span>
                {data.compOffBalance.expired > 0 && <span>{data.compOffBalance.expired} expired</span>}
              </div>
              <Link href="/ess/comp-off" className="mt-3 block text-center text-xs font-semibold" style={{ color: 'var(--color-info)' }}>
                View comp-off →
              </Link>
            </div>
          )}
        </SectionCard>

        {/* My Requests / My approvals */}
        <SectionCard>
          <Tabs
            tabs={[
              { key: 'requests', label: 'My Requests' },
              { key: 'approvals', label: 'My approvals' },
            ]}
            active={reqTab}
            onChange={setReqTab}
          />
          <div className="mt-3 space-y-1">
            {(reqTab === 'requests' ? requestItems : approvalItems).map((item) => {
              const count = (reqTab === 'requests' ? data?.requests : data?.approvals)?.[item.key] ?? 0;
              return (
                <Link
                  key={item.key}
                  href={item.href}
                  className="flex items-center justify-between rounded-lg px-2 py-2 text-[12.5px] transition hover:bg-[color:var(--bg-hover)]"
                  style={fg}
                >
                  <span>List of {item.label}</span>
                  <span
                    className="grid h-6 min-w-6 place-items-center rounded-full px-1.5 text-[11px] font-bold"
                    style={{
                      background: count > 0 ? 'var(--color-info-bg)' : 'var(--bg-subtle)',
                      color: count > 0 ? 'var(--color-info)' : 'var(--text-muted)',
                    }}
                  >
                    {count}
                  </span>
                </Link>
              );
            })}
            {reqTab === 'approvals' && data && !data.isManager && (
              <p className="px-2 py-4 text-xs" style={muted}>You don&apos;t have any reportees — nothing to approve.</p>
            )}
          </div>
        </SectionCard>
      </div>

      {/* My Service Records — the "used vs. still pending" view for every
          request type, in one place. Leave and Permission already get their
          own detail above (balance table, monthly stat card); this covers
          the rest, none of which has a quota to show a balance for, so
          "approved this year" stands in for it — the plain answer to "how
          much of this have I actually taken." */}
      <SectionCard
        title={`My Service Records (${year})`}
        description="What you've had approved this year, and what's still waiting on a decision."
      >
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b" style={{ borderColor: 'var(--border-main)', ...muted }}>
                <th className="px-3 py-2 font-medium">Service</th>
                <th className="px-3 py-2 font-medium">Approved ({year})</th>
                <th className="px-3 py-2 font-medium">Pending Now</th>
                <th className="px-3 py-2 font-medium"></th>
              </tr>
            </thead>
            <tbody>
              {[
                { key: 'wfh', label: 'Work From Home', unit: 'days', value: data?.serviceRecords?.wfh.approvedDaysYear ?? data?.serviceRecords?.wfh.approvedYear, requests: data?.serviceRecords?.wfh.approvedYear, pending: data?.serviceRecords?.wfh.pendingNow, href: '/ess/wfh' },
                { key: 'onDuty', label: 'On-Duty', unit: 'days', value: data?.serviceRecords?.onDuty.approvedDaysYear ?? data?.serviceRecords?.onDuty.approvedYear, requests: data?.serviceRecords?.onDuty.approvedYear, pending: data?.serviceRecords?.onDuty.pendingNow, href: '/ess/on-duty' },
                { key: 'mispunch', label: 'Mis-Punch Corrections', unit: '', value: data?.serviceRecords?.mispunch.approvedYear, pending: data?.serviceRecords?.mispunch.pendingNow, href: '/ess/mis-punch' },
                { key: 'shiftChange', label: 'Shift Change', unit: '', value: data?.serviceRecords?.shiftChange.approvedYear, pending: data?.serviceRecords?.shiftChange.pendingNow, href: '/ess/shift-change' },
                { key: 'ot', label: 'Overtime', unit: 'h', value: data?.serviceRecords?.ot.approvedHoursYear, pending: data?.serviceRecords?.ot.pendingNow, href: '/ess/ot-request' },
              ].map((row) => (
                <tr key={row.key} className="border-b last:border-0" style={{ borderColor: 'var(--border-main)', ...fg }}>
                  <td className="px-3 py-2 font-medium">{row.label}</td>
                  <td className="px-3 py-2">
                    {row.value ?? '—'}{row.value != null && row.unit ? ` ${row.unit}` : ''}
                    {'requests' in row && row.requests != null ? (
                      <span className="text-xs" style={muted}> · {row.requests} request{row.requests === 1 ? '' : 's'}</span>
                    ) : null}
                  </td>
                  <td className="px-3 py-2">
                    {(row.pending ?? 0) > 0 ? (
                      <StatusBadge tone="warning">{row.pending} pending</StatusBadge>
                    ) : (
                      <span style={muted}>None</span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <Link href={row.href} className="font-semibold" style={{ color: 'var(--color-info)' }}>
                      View →
                    </Link>
                  </td>
                </tr>
              ))}
              {!data && (
                <tr><td colSpan={4} className="px-3 py-6 text-center" style={muted}>Loading…</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </SectionCard>

      {/* Leave Balance table — same shape as the My Leave page */}
      <SectionCard
        title={`Leave Balance (${year})`}
        flush
        actions={
          <>
            <PreviewButton
              source={() => exportBlob(leaveBalanceExport('pdf')).then((x) => x.blob)}
              title={`Leave Balance — ${year}`}
              fileName={`leave-balance_${year}.pdf`}
              variant="primary"
              size="sm"
              disabled={!data || data.leaveBalances.length === 0}
            />
            {(['csv', 'excel', 'pdf'] as const).map((fmt) => (
              <Button
                key={fmt}
                variant="primary"
                size="sm"
                disabled={!data || data.leaveBalances.length === 0}
                title={`Download as ${fmt.toUpperCase()}`}
                onClick={() => handleExport(leaveBalanceExport(fmt))}
              >
                {fmt === 'excel' ? 'Excel' : fmt.toUpperCase()}
              </Button>
            ))}
            <span className="rounded-lg border px-3 py-1.5 text-xs font-medium" style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}>
              {year}
            </span>
          </>
        }
      >
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead>
              <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
                <th className="px-4 py-3 text-left font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Leave Type</th>
                <th className="px-4 py-3 text-right font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Opening</th>
                <th className="px-4 py-3 text-right font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Accrued</th>
                <th className="px-4 py-3 text-right font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Availed</th>
                <th className="px-4 py-3 text-right font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>Closing Balance</th>
              </tr>
            </thead>
            <tbody>
              {(data?.leaveBalances ?? []).map((b, i) => (
                <tr key={b.leaveMasterId} style={{ borderTop: '1px solid var(--border-main)', backgroundColor: i % 2 === 1 ? 'var(--bg-subtle)' : undefined }}>
                  <td className="px-4 py-2.5 font-medium" style={{ color: 'var(--text-primary)' }}>{b.name}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{b.opening.toFixed(1)}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{b.accrued.toFixed(1)}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{b.availed.toFixed(1)}</td>
                  <td className="px-4 py-2.5 text-right font-semibold tabular-nums" style={{ color: 'var(--text-primary)' }}>{b.closing.toFixed(1)}</td>
                </tr>
              ))}
              {(!data || data.leaveBalances.length === 0) && !loading && (
                <tr><td colSpan={5} className="px-4 py-8 text-center" style={{ color: 'var(--text-muted)' }}>No leave balance set up for {year} yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </SectionCard>

      {/* Row 3: attendance summary | payslip | quick access */}
      <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
        {/* Attendance summary */}
        <SectionCard
          title="Attendance Summary"
          actions={monthYearSelects}
        >
          <div className="grid grid-cols-3 gap-3">
            <KPICard label="Present" value={presentDays} tone="success" icon={<Icon name="check" />} />
            <KPICard label="Absent" value={absentDays} subtitle={lopDays > 0 ? `+ ${lopDays} LOP` : undefined} tone="danger" icon={<Icon name="close" />} />
            <KPICard label="Leave" value={leaveDays} tone="info" icon={<Icon name="leave" />} />
            <KPICard label="Worked Hrs" value={Math.round(totalWorkedMin / 60)} tone="accent" icon={<Icon name="clock" />} />
            <KPICard label="Approved OT Hrs" value={Math.round((totalOtMin / 60) * 10) / 10} tone="warning" icon={<Icon name="trend-up" />} />
            <KPICard label="Missing" value={allMissingEntries.length} tone="danger" icon={<Icon name="alert-circle" />} />
          </div>
        </SectionCard>

        {/* Payslip */}
        <SectionCard title="Employee Payslip">
          {data?.latestPayslip ? (
            <div className="mt-4 flex flex-col items-center text-center">
              <p className="text-xs" style={muted}>
                {MONTH_NAMES[data.latestPayslip.payrollRun.month - 1]} {data.latestPayslip.payrollRun.year} · Net Pay
              </p>
              <p className="mt-1 text-3xl font-extrabold tracking-tight" style={fg}>
                ₹{Number(data.latestPayslip.netSalary).toLocaleString('en-IN')}
              </p>
              <Link
                href="/ess/payslip"
                className="mt-5 w-full rounded-xl py-2.5 text-center text-sm font-semibold text-white"
                style={{ background: 'var(--color-info)' }}
              >
                View Payslips
              </Link>
            </div>
          ) : (
            <p className="py-10 text-center text-xs" style={muted}>
              {loading ? 'Loading…' : 'No published payslip yet'}
            </p>
          )}
        </SectionCard>

        {/* Quick access */}
        <SectionCard title="Quick Access">
          <div className="grid grid-cols-3 gap-2.5">
            {[
              { label: 'Attendance', href: '/ess/dashboard?tab=attendance' },
              { label: 'Leave', href: '/ess/leave' },
              { label: 'Payslip', href: '/ess/payslip' },
              { label: 'Profile', href: '/ess/profile' },
              { label: 'Documents', href: '/ess/documents' },
              { label: 'Holidays', href: '/ess/holiday-calendar' },
            ].map((l) => (
              <Link
                key={l.href}
                href={l.href}
                className="rounded-xl border py-3 text-center text-[11.5px] font-medium transition hover:border-[color:var(--color-info)]"
                style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}
              >
                {l.label}
              </Link>
            ))}
          </div>
        </SectionCard>
      </div>

      {/* Company assets the employee holds now (Asset Desk / Employee → Assets) */}
      <MyAssetsCard />

      {/* Announcements */}
      <SectionCard
        title={
          <span className="flex items-center gap-2">
            <Megaphone size={15} strokeWidth={2} style={{ color: 'var(--text-primary)' }} />
            Announcements
            {announcementsUnread > 0 && (
              <AnnouncementBadge strong>{announcementsUnread} unread</AnnouncementBadge>
            )}
          </span>
        }
        actions={
          <Link href="/ess/announcements" className="text-xs font-semibold underline" style={{ color: 'var(--text-primary)' }}>
            View all
          </Link>
        }
      >
        <div className="mt-4 space-y-2">
          {announcements.length === 0 ? (
            <p className="py-6 text-center text-xs" style={muted}>No announcements right now.</p>
          ) : (
            announcements.map((a) => (
              <Link
                key={a.id}
                href={`/ess/announcements?id=${a.id}`}
                className="flex items-center gap-3 rounded-xl border px-3 py-2.5 transition hover:border-[color:var(--text-primary)]"
                style={{ borderColor: 'var(--border-main)' }}
              >
                {!a.readAt ? (
                  <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: 'var(--text-primary)' }} />
                ) : (
                  <span className="h-2 w-2 shrink-0 rounded-full" style={{ border: '1.5px solid var(--border-main)' }} />
                )}
                <span className={`min-w-0 flex-1 truncate text-[13px] ${a.readAt ? 'font-normal' : 'font-semibold'}`} style={fg}>{a.title}</span>
                {a.priority === 'IMPORTANT' && (
                  <AnnouncementBadge strong icon={<Pin size={11} strokeWidth={2.5} />}>IMPORTANT</AnnouncementBadge>
                )}
                <AnnouncementBadge icon={<CategoryIcon category={a.category} />}>{a.category}</AnnouncementBadge>
                <span className="shrink-0 text-[11px]" style={muted}>{fmtDate(a.publishedAt)}</span>
              </Link>
            ))
          )}
        </div>
      </SectionCard>

      <CelebrationsCard />
    </div>
  );
}

// ── Tabs: Overview | My Attendance ──────────────────────────────────────────

const DASH_TABS = [
  { key: 'overview', label: 'Overview', href: '/ess/dashboard' },
  { key: 'attendance', label: 'My Attendance', href: '/ess/dashboard?tab=attendance' },
] as const;

function EssDashboardTabs() {
  const requested = useSearchParams().get('tab');
  // Admin > Roles can hide Attendance for a role — then the tab goes too.
  const [attendanceHidden, setAttendanceHidden] = useState(false);
  useEffect(() => {
    let cancelled = false;
    fetchCurrentUser().then((me) => {
      if (!cancelled) setAttendanceHidden((me?.essServicesHidden ?? []).includes('/ess/attendance'));
    });
    return () => { cancelled = true; };
  }, []);

  const tabs = DASH_TABS.filter((t) => t.key !== 'attendance' || !attendanceHidden);
  const active = tabs.some((t) => t.key === requested) ? requested : 'overview';

  return (
    <div className="space-y-5">
      <div role="tablist" aria-label="Dashboard sections" className="flex gap-6 border-b" style={{ borderColor: 'var(--border-main)' }}>
        {tabs.map((t) => {
          const on = t.key === active;
          return (
            <Link
              key={t.key}
              href={t.href}
              role="tab"
              aria-selected={on}
              scroll={false}
              className={`-mb-px border-b-2 pb-2 text-sm transition-colors ${on ? 'font-semibold' : 'font-medium hover:opacity-80'}`}
              style={on ? { borderColor: 'var(--primary)', color: 'var(--primary)' } : { borderColor: 'transparent', color: 'var(--text-muted)' }}
            >
              {t.label}
            </Link>
          );
        })}
      </div>
      {active === 'attendance' ? <MyAttendancePanel /> : <DashboardOverview />}
    </div>
  );
}

export default function EssDashboardPage() {
  // useSearchParams needs a Suspense boundary for static prerendering.
  return (
    <Suspense fallback={null}>
      <EssDashboardTabs />
    </Suspense>
  );
}
