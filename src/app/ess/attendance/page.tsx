/**
 * Employee Self Service — My Attendance. Self-service: always the
 * logged-in user's own daily attendance, resolved server-side. Read-only —
 * an employee raises corrections via Mis-Punch Requests, not here.
 *
 * A plain employee gets the richer self-service view built here (Monthly/
 * Yearly period toggle, Calendar/Table view toggle, WFH + pending-leave
 * overlays). A reporting manager instead sees ManagerAttendanceView further
 * down — a KPI-tile/day-strip/Timeline dashboard — since that audience
 * benefits more from an at-a-glance summary than a personal day-by-day view.
 *
 * Two independent toggles on the employee view:
 *   - period: Monthly (one month, day-level) | Yearly (all 12 months,
 *     one rollup row each — a 365-row day table would be unusable).
 *   - view: Calendar | Table — only meaningful in Monthly; Yearly only
 *     ever renders as a table, since there is no sensible "calendar of a
 *     whole year."
 *
 * Two overlays in Monthly are derived from other self-service data the day
 * row alone can't tell you:
 *   - WFH: an approved WFH request marks the day 'Present' on
 *     DailyAttendance (WFH is not one of the client-confirmed attendance
 *     statuses — see the WfhRequest model), so it is indistinguishable from
 *     an ordinary present day unless cross-referenced against approved WFH
 *     date ranges.
 *   - "Leave Request Pending": a day with no DailyAttendance row yet because
 *     nothing has been decided — shown when a pending LeaveApplication
 *     covers that date, so the employee sees it's in flight, not just blank.
 * Yearly skips these two overlays and the day×day fetches they need — it
 * only pulls each month's aggregate summary, not 365 individual days.
 */

'use client';

import { cycleDates, cycleLabel, salaryCycle, type CycleRule } from '@/lib/salaryCycle';
import { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { Button, DataTable, KPICard, PageHeader, PreviewButton, SearchableSelect, SectionCard, Spinner, StatusBadge, StatusFilterTabs, toneColors, useToast, type BadgeTone, type Column } from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { handleExport, exportBlob, type ExportOptions } from '@/lib/export-utils';
import { fetchCurrentUser } from '@/lib/currentUser';
import { ChevronLeft, ChevronRight, CheckCircle2, AlarmClockOff, Palmtree, Frown, CalendarDays, Table2 } from 'lucide-react';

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
  lomApprovalStatus: string | null;
  lomApprovedMinutes: number | null;
  /** The day's LOM per the shared rule (computeLomMinutes), from the API. */
  lomMinutes?: number;
  shiftMaster: { code: string; name: string } | null;
  /** Present + covered by a leave application on this date — see
   * src/lib/leave/finalizeApproval.ts's skip-if-present guard, which keeps
   * the real Present punch instead of overwriting it with 'Leave'. */
  appliedLeave: { status: string; leaveCode: string } | null;
}

interface PermissionRow {
  date: string;
  hours: number;
  status: string;
}

interface MonthSummary {
  totalWorkingDays: number;
  payableDays: string;
  presentDays: string;
  absentDays: string;
  leaveDays: string;
  lopDays: string;
  otMinutesTotal: number;
  lateMinutesTotal: number;
  earlyOutMinutesTotal: number;
}

interface WfhRow {
  fromDate: string;
  toDate: string;
  status: string;
}

interface Profile {
  employeeCode: string;
  firstName: string;
  name: string;
  photoPath: string | null;
  email: string | null;
  mobile: string | null;
  designation: string | null;
  employeeType: string | null;
}

// ── Reporting-manager view ──────────────────────────────────────────────────

const MGR_STATUS_TONE: Record<string, { label: string; tone: BadgeTone }> = {
  Present:      { label: 'Present',   tone: 'success' },
  HalfDay:      { label: 'Half Day',  tone: 'danger' },
  Late:         { label: 'Late',      tone: 'warning' },
  Absent:       { label: 'Absent',    tone: 'danger' },
  LOP:          { label: 'LOP',       tone: 'danger' },
  Leave:        { label: 'Leave',     tone: 'info' },
  OnDuty:       { label: 'On Duty',   tone: 'info' },
  WeeklyOff:    { label: 'Weekend',   tone: 'neutral' },
  Holiday:      { label: 'Holiday',   tone: 'accent' },
  MissingPunch: { label: 'Missing',   tone: 'warning' },
};
const MGR_LEGEND = ['Present', 'Late', 'HalfDay', 'Leave', 'Holiday', 'WeeklyOff'];

/** Status metadata in the {label, color, bg, fg} shape the day strip,
 * timeline bars and timecard pills all consume — backed by the shared
 * tone palette so dark/light themes stay correct. */
function mgrMeta(status: string | undefined): { label: string; color: string; bg: string; fg: string } | null {
  const meta = status ? MGR_STATUS_TONE[status] : undefined;
  if (!meta) return null;
  const t = toneColors(meta.tone);
  return { label: meta.label, color: t.fg, bg: t.bg, fg: t.fg };
}

const FALLBACK_META = { label: '', color: 'var(--text-subtle)', bg: 'var(--bg-subtle)', fg: 'var(--text-muted)' };

// Day-status tabs: lifecycle-ish order, and only statuses the month actually
// has (a month rarely has all ten, so zero-count tabs would just be noise).
const DAY_STATUSES = ['Present', 'Absent', 'HalfDay', 'Leave', 'WeeklyOff', 'Holiday', 'LOP', 'OnDuty', 'MissingPunch', 'Permission', 'Late'];
const DAY_STATUS_LABELS: Record<string, string> = {
  HalfDay: 'Half Day',
  WeeklyOff: 'Weekly Off',
  OnDuty: 'On Duty',
  MissingPunch: 'Missing Punch',
};
// Pill tones are looked up by the lower-cased status; same colours as the row badges.
const DAY_PILL_TONES = { onduty: 'success', lop: 'danger', missingpunch: 'danger', permission: 'warning', late: 'warning' } as const;
const getDayStatus = (d: { status: string }) => d.status;
// Dropdown filters for the day tables. Both views are scoped to one month by their
// own picker, so no Month filter; the rows are the user's own, so no org filters.
// Exceptions overlap (a day can be Late and LOM), hence predicates. LOM mirrors
// lomOf() (the API's rule-based figure) and OT mirrors otOf() (approved figure once decided).
const DAY_FILTER_DEFS: FilterDef<DayRow>[] = [
  { key: 'shift', label: 'Shifts', get: (d) => d.shiftMaster?.name },
  {
    key: 'exceptions',
    label: 'Exceptions',
    options: [
      { value: 'late', label: 'Late', test: (d) => d.lateMinutes > 0 },
      { value: 'earlyOut', label: 'Early Out', test: (d) => d.earlyOutMinutes > 0 },
      { value: 'lom', label: 'LOM', test: (d) => lomOf(d) > 0 },
      { value: 'ot', label: 'OT', test: (d) => (d.otApprovalStatus === 'approved' ? (d.otMinutesApproved ?? 0) : d.otMinutesCalculated) > 0 },
      { value: 'missingPunch', label: 'Missing Punch', test: (d) => d.status === 'MissingPunch' || !!d.inTime !== !!d.outTime },
    ],
  },
];
const presentDayStatuses = (rows: { status: string }[]) => DAY_STATUSES.filter((st) => rows.some((r) => r.status === st));

const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTH_OPTIONS = MONTH_NAMES.map((m, i) => ({ value: i + 1, label: m }));

function hm(minutes: number) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h}h ${String(m).padStart(2, '0')}m`;
}

function wallClock(iso: string | null) {
  if (!iso) return '—';
  return new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });
}

/** Hours since midnight (UTC wall clock), for placing bars on the axis. */
function hourOf(iso: string) {
  const d = new Date(iso);
  return d.getUTCHours() + d.getUTCMinutes() / 60;
}

function StatusDot({ status, day, today }: { status: string | undefined; day: number; today: boolean }) {
  const meta = mgrMeta(status);
  const filled = !!meta && status !== 'WeeklyOff';
  return (
    <div className="flex w-9 shrink-0 flex-col items-center gap-1.5">
      <span className="text-[11px] font-semibold" style={{ color: today ? 'var(--color-danger)' : meta ? 'var(--text-primary)' : 'var(--text-muted)' }}>
        {String(day).padStart(2, '0')}
      </span>
      <span
        title={meta?.label ?? 'No record'}
        className="flex h-6 w-6 items-center justify-center rounded-full"
        style={{
          backgroundColor: filled ? meta!.color : 'var(--bg-subtle)',
          border: today ? '2px solid var(--color-danger)' : 'none',
        }}
      >
        {status === 'Present' && (
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg>
        )}
        {(status === 'HalfDay' || status === 'Late') && (
          <svg width="12" height="12" viewBox="0 0 24 24" fill="#fff"><path d="M12 2a10 10 0 0 0 0 20z" /></svg>
        )}
      </span>
    </div>
  );
}

function ManagerAttendanceView() {
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [days, setDays] = useState<DayRow[]>([]);
  const [summary, setSummary] = useState<MonthSummary | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  /** The company's salary cycle cut-off (Masters > Payroll Workflow Config); null = calendar month. */
  const [cycleRule, setCycleRule] = useState<CycleRule | null>(null);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<'timeline' | 'timecard'>('timeline');
  const toast = useToast();
  const dayStatuses = useMemo(() => presentDayStatuses(days), [days]);
  const tabs = useStatusTabs(days, getDayStatus, { statuses: dayStatuses, labels: DAY_STATUS_LABELS, tones: DAY_PILL_TONES });
  const tabLabel = tabs.items.find((i) => i.value === tabs.value)?.label ?? tabs.value;
  const f = useTableFilters(tabs.filtered, DAY_FILTER_DEFS);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/workforce/my-attendance?year=${year}&month=${month}`);
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? 'Failed to load attendance');
      }
      const json = await res.json();
      setDays(json.data ?? []);
      setSummary(json.summary);
      setCycleRule(json.cycleRule ?? null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load attendance');
    } finally {
      setLoading(false);
    }
  }, [year, month, toast]);

  useEffect(() => { void fetchData(); }, [fetchData]);

  useEffect(() => {
    fetch('/api/workforce/my-dashboard')
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (j?.profile) setProfile(j.profile); })
      .catch(() => {});
  }, []);

  const byDay = useMemo(() => {
    const map = new Map<string, DayRow>();
    for (const d of days) map.set(d.date.slice(0, 10), d);
    return map;
  }, [days]);
  const monthDates = useMemo(() => cycleDates(salaryCycle(year, month, cycleRule)), [year, month, cycleRule]);
  const todayLocalIso = now.toLocaleDateString('en-CA');

  const otOf = (d: DayRow) => (d.otApprovalStatus === 'approved' ? (d.otMinutesApproved ?? 0) : d.otMinutesCalculated);

  // Shared by the export buttons and Preview, so the preview is exactly the saved file.
  function attendanceExportOptions(format: 'csv' | 'excel' | 'pdf'): ExportOptions {
    const exportData = days.map((d) => ({
      Date: new Date(d.date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }),
      Status: d.status,
      Shift: d.shiftMaster?.code ?? '—',
      'In Time': wallClock(d.inTime),
      'Out Time': wallClock(d.outTime),
      'Working Hrs': d.workingMinutes > 0 ? hm(d.workingMinutes) : '—',
      'Late (min)': d.lateMinutes > 0 ? d.lateMinutes : '—',
      'Early Out (min)': d.earlyOutMinutes > 0 ? d.earlyOutMinutes : '—',
      OT: hm(otOf(d)),
    }));
    return {
      filename: `attendance_${year}-${String(month).padStart(2, '0')}`,
      data: exportData,
      format,
      title: `Attendance Report - ${MONTH_NAMES[month - 1]} ${year}`,
    };
  }
  function exportAttendanceData(format: 'csv' | 'excel' | 'pdf') {
    handleExport(attendanceExportOptions(format));
  }

  const initials = (profile?.name ?? '?').split(' ').filter(Boolean).slice(0, 2).map((s) => s[0]).join('').toUpperCase();

  const HOURS = [0, 3, 6, 9, 12, 15, 18, 21, 24];

  const timecardColumns: Column<DayRow>[] = [
    {
      key: 'date',
      label: 'Date',
      render: (d) => new Date(d.date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', weekday: 'short', timeZone: 'UTC' }),
    },
    {
      key: 'status',
      label: 'Status',
      render: (d) => {
        const meta = mgrMeta(d.status) ?? { ...FALLBACK_META, label: d.status };
        return <StatusBadge tone={MGR_STATUS_TONE[d.status]?.tone ?? 'neutral'}>{meta.label}</StatusBadge>;
      },
    },
    {
      key: 'shift',
      label: 'Shift',
      render: (d) => <span style={{ color: 'var(--text-muted)' }}>{d.shiftMaster?.code ?? '—'}</span>,
    },
    { key: 'inTime', label: 'In', render: (d) => wallClock(d.inTime) },
    { key: 'outTime', label: 'Out', render: (d) => wallClock(d.outTime) },
    {
      key: 'workingMinutes',
      label: 'Working Hrs',
      render: (d) => (d.workingMinutes > 0 ? hm(d.workingMinutes) : '—'),
    },
    {
      key: 'lateMinutes',
      label: 'Late',
      render: (d) =>
        d.lateMinutes > 0 ? (
          <span style={{ color: 'var(--color-danger)' }}>{d.lateMinutes}m</span>
        ) : (
          <span style={{ color: 'var(--text-muted)' }}>—</span>
        ),
    },
    {
      key: 'earlyOutMinutes',
      label: 'Early Out',
      render: (d) =>
        d.earlyOutMinutes > 0 ? (
          <span style={{ color: 'var(--color-danger)' }}>{d.earlyOutMinutes}m</span>
        ) : (
          <span style={{ color: 'var(--text-muted)' }}>—</span>
        ),
    },
    {
      key: 'ot',
      label: 'OT',
      render: (d) => {
        const ot = otOf(d);
        return ot > 0 ? hm(ot) : '—';
      },
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex gap-6 border-b" style={{ borderColor: 'var(--border-main)' }}>
        <Link href="/ess/dashboard" className="pb-2 text-sm font-medium hover:opacity-80" style={{ color: 'var(--text-muted)' }}>← ESS Dashboard</Link>
        <span className="border-b-2 pb-2 text-sm font-semibold" style={{ borderColor: 'var(--color-info)', color: 'var(--color-info)' }}>Attendance Dashboard</span>
      </div>

      <PageHeader
        title="My Attendance"
        description="Track your attendance and manage time effortlessly."
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void fetchData()}
              title="Refresh"
              leftIcon={<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M21 12a9 9 0 1 1-2.6-6.4" /><path d="M21 3v6h-6" /></svg>}
            >
              Refresh
            </Button>
            <div className="w-40">
              <SearchableSelect
                value={month}
                options={MONTH_OPTIONS}
                onChange={(v) => {
                  if (v !== '') setMonth(Number(v));
                }}
                placeholder="Month"
              />
            </div>
            <div className="w-28">
              <SearchableSelect
                value={year}
                options={Array.from({ length: 5 }, (_, i) => now.getFullYear() - i).map((y) => ({ value: y, label: String(y) }))}
                onChange={(v) => {
                  if (v !== '') setYear(Number(v));
                }}
                placeholder="Year"
              />
            </div>
          </>
        }
      />

      {/* Employee details + KPI tiles */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <SectionCard
          className="lg:col-span-2"
          title={
            <span className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: 'var(--color-info)' }} />
              Employee Details
            </span>
          }
          actions={
            <>
              <PreviewButton
                source={() => exportBlob(attendanceExportOptions('pdf')).then((x) => x.blob)}
                title={`My Attendance — ${MONTH_NAMES[month - 1]} ${year}`}
                fileName={`attendance_${year}-${String(month).padStart(2, '0')}.pdf`}
                variant="primary"
                size="sm"
                disabled={days.length === 0}
              />
              {(['csv', 'excel', 'pdf'] as const).map((f) => (
                <Button
                  key={f}
                  variant="primary"
                  size="sm"
                  onClick={() => exportAttendanceData(f)}
                  disabled={days.length === 0}
                >
                  {f.toUpperCase()}
                </Button>
              ))}
            </>
          }
        >
          <div className="flex flex-wrap items-center gap-5">
            <div className="relative">
              {profile?.photoPath ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={profile.photoPath} alt={profile.name} className="h-20 w-20 rounded-full object-cover" />
              ) : (
                <div className="flex h-20 w-20 items-center justify-center rounded-full text-2xl font-bold text-white" style={{ backgroundColor: 'var(--color-info)' }}>
                  {initials}
                </div>
              )}
              {profile?.employeeType && (
                <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-semibold text-white" style={{ backgroundColor: 'var(--color-success)' }}>
                  {profile.employeeType}
                </span>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-lg font-bold" style={{ color: 'var(--text-primary)' }}>{profile?.name ?? '—'}</div>
              <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Role</div>
                  <div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{profile?.designation ?? '—'}</div>
                </div>
                <div className="min-w-0">
                  <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Email Address</div>
                  <div className="truncate text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{profile?.email ?? '—'}</div>
                </div>
                <div>
                  <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Phone Number</div>
                  <div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{profile?.mobile ?? '—'}</div>
                </div>
              </div>
            </div>
          </div>
        </SectionCard>

        <div className="grid grid-cols-2 gap-3">
          <KPICard label="Total Attendance" value={summary ? Number(summary.presentDays) : 0} suffix="days" tone="success" />
          <KPICard label="Overtime" value={summary ? hm(summary.otMinutesTotal) : '—'} tone="accent" />
          <KPICard label="Paid Leave" value={summary ? Number(summary.leaveDays) : 0} suffix="days" tone="info" />
          <KPICard label="Unpaid Leave (LOP)" value={summary ? Number(summary.lopDays) : 0} suffix="days" tone={summary && Number(summary.lopDays) > 0 ? 'danger' : 'info'} />
        </div>
      </div>

      {/* Day strip */}
      <SectionCard
        title="Attendance"
        actions={
          <>
            {MGR_LEGEND.map((s) => (
              <span key={s} className="flex items-center gap-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: mgrMeta(s)!.color }} />
                {MGR_STATUS_TONE[s].label}
              </span>
            ))}
          </>
        }
      >
        <div className="scroll-thin flex gap-1 overflow-x-auto pb-1">
          {monthDates.map((iso) => (
            <StatusDot key={iso} day={Number(iso.slice(8, 10))} status={byDay.get(iso)?.status} today={iso === todayLocalIso} />
          ))}
        </div>
      </SectionCard>

      {/* History */}
      <SectionCard
        title="Attendance History"
        flush
        actions={
          <div className="inline-flex rounded-full border p-0.5" style={{ borderColor: 'var(--border-main)' }}>
            {(['timecard', 'timeline'] as const).map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setView(v)}
                className="rounded-full px-3 py-1 text-xs font-semibold capitalize transition-colors"
                style={view === v ? { backgroundColor: 'var(--color-info)', color: '#fff' } : { color: 'var(--text-muted)' }}
              >
                {v}
              </button>
            ))}
          </div>
        }
      >
        {loading ? (
          <div className="flex justify-center p-6"><Spinner /></div>
        ) : days.length === 0 ? (
          <p className="p-6 text-sm" style={{ color: 'var(--text-muted)' }}>No attendance records for this month.</p>
        ) : view === 'timeline' ? (
          <div className="p-5">
            <div className="grid grid-cols-[120px_1fr_110px] items-center gap-3 pb-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
              <span>Date</span>
              <div className="relative h-4">
                {HOURS.map((h) => (
                  <span key={h} className="absolute -translate-x-1/2" style={{ left: `${(h / 24) * 100}%` }}>
                    {h === 24 ? '12 am' : `${h % 12 === 0 ? 12 : h % 12}:00 ${h < 12 ? 'am' : 'pm'}`}
                  </span>
                ))}
              </div>
              <span />
            </div>
            <div className="space-y-2">
              {days.map((d) => {
                const meta = mgrMeta(d.status) ?? { ...FALLBACK_META, label: d.status };
                const hasSpan = !!d.inTime && !!d.outTime;
                const start = d.inTime ? hourOf(d.inTime) : 0;
                let end = d.outTime ? hourOf(d.outTime) : start;
                if (hasSpan && end <= start) end = 24;
                const ot = otOf(d);
                const date = new Date(d.date);
                return (
                  <div key={d.id} className="grid grid-cols-[120px_1fr_110px] items-center gap-3 rounded-xl px-2 py-2" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                    <div className="flex items-center gap-2">
                      <span className="rounded-md border px-1.5 py-0.5 text-[10px] font-semibold" style={{ borderColor: 'var(--border-main)', color: 'var(--text-muted)' }}>
                        {date.toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'UTC' })}
                      </span>
                      <span className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
                        {date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', timeZone: 'UTC' })}
                      </span>
                    </div>
                    <div className="relative h-10">
                      {hasSpan ? (
                        <div
                          className="absolute top-0 flex h-full min-w-[130px] flex-col justify-center rounded-lg border-l-4 px-2"
                          style={{ left: `${(start / 24) * 100}%`, width: `${((end - start) / 24) * 100}%`, borderColor: meta.color, backgroundColor: meta.bg }}
                        >
                          <span className="whitespace-nowrap text-[11px] font-semibold" style={{ color: meta.fg }}>
                            {wallClock(d.inTime)} - {wallClock(d.outTime)}
                          </span>
                          <span className="whitespace-nowrap text-[10px]" style={{ color: meta.fg }}>
                            Work: {hm(d.workingMinutes)}{d.lateMinutes > 0 ? ` · Late ${d.lateMinutes}m` : ''}
                          </span>
                        </div>
                      ) : (
                        <div className="flex h-full items-center">
                          <StatusBadge tone={MGR_STATUS_TONE[d.status]?.tone ?? 'neutral'}>
                            {meta.label}{d.inTime && !d.outTime ? ` · In ${wallClock(d.inTime)}` : ''}
                          </StatusBadge>
                        </div>
                      )}
                    </div>
                    <div className="text-right">
                      {ot > 0 ? (
                        <StatusBadge tone="danger">
                          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
                          Overtime {hm(ot)}
                        </StatusBadge>
                      ) : d.earlyOutMinutes > 0 ? (
                        <StatusBadge tone="warning">Early {d.earlyOutMinutes}m</StatusBadge>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2 px-2 pt-2 pb-3">
              <StatusFilterTabs tabs={tabs} className="" />
              {f.controls}
            </div>
            <div className="max-h-[520px] overflow-y-auto p-2">
              <DataTable
                columns={timecardColumns}
                data={f.filtered}
                emptyMessage={tabs.value ? `No ${tabLabel.toLowerCase()} days this month.` : 'No attendance records for this month.'}
              />
            </div>
          </>
        )}
      </SectionCard>
    </div>
  );
}

// ── Plain employee view ──────────────────────────────────────────────────────

interface LeaveAppRow {
  fromDate: string;
  toDate: string;
  status: string;
}

interface DayMeta {
  label: string;
  tone: BadgeTone;
}

const STATUS_META: Record<string, DayMeta> = {
  Present: { label: 'Present', tone: 'success' },
  Absent: { label: 'Absent', tone: 'danger' },
  WeeklyOff: { label: 'Week Off', tone: 'neutral' },
  Holiday: { label: 'Holiday', tone: 'info' },
  HalfDay: { label: 'Half Day', tone: 'warning' },
  LOP: { label: 'LOP', tone: 'danger' },
  OnDuty: { label: 'On Duty', tone: 'info' },
  MissingPunch: { label: 'Missing Punch', tone: 'warning' },
  Leave: { label: 'Leave (Approved)', tone: 'warning' },
};
const WFH_META: DayMeta = { label: 'WFH (Work From Home)', tone: 'accent' };
const PENDING_LEAVE_META: DayMeta = { label: 'Leave Request Pending', tone: 'danger' };

/** Present, but a leave (Comp-Off or otherwise) is applied on the same date —
 * orange while the request is still pending either approval stage, green
 * once HR has approved it. Rejected/cancelled requests never reach here
 * since appliedLeave only carries pending_manager/pending_hr/approved. */
function presentWithLeaveMeta(applied: { status: string; leaveCode: string }): DayMeta {
  const tag = applied.leaveCode === 'COMPOFF' ? 'Comp-Off Applied' : 'Leave Applied';
  return applied.status === 'approved'
    ? { label: `Present (${tag})`, tone: 'success' }
    : { label: `Present (${tag})`, tone: 'warning' };
}

/**
 * Late/on-time counts — punch-based (did this day have a late-marked
 * check-in?), not tied to day status. Deliberately NOT derived the same way
 * as Present/Leave/Absent below: those are fractional in the server's own
 * summary (a HalfDay counts as 0.5 present + 0.5 absent there), and mixing a
 * fractional day-count with an integer late/on-time count would be a
 * category error. Late/on-time are simple whole-day punch facts regardless
 * of what the day's overall status ended up being.
 */
function computePunchCounts(days: DayRow[]) {
  const late = days.filter((d) => d.lateMinutes > 0).length;
  const onTime = days.filter((d) => d.inTime && d.lateMinutes === 0).length;
  return { late, onTime };
}

/** true if `dateStr` (YYYY-MM-DD) falls within [fromDate, toDate] of any row. */
function coversDate(ranges: { fromDate: string; toDate: string }[], dateStr: string): boolean {
  return ranges.some((r) => dateStr >= r.fromDate.slice(0, 10) && dateStr <= r.toDate.slice(0, 10));
}

const LOM_STATUS_LABEL: Record<string, string> = {
  pending: 'Pending',
  approved: 'Approved',
  rejected: 'Rejected',
};

/** The day's LOM minutes: the API's figure (grace, stay-back, permission, cap; HR's decision once made). */
function lomOf(d: DayRow): number {
  return d.lomMinutes ?? d.lateMinutes + d.earlyOutMinutes;
}

/**
 * LOM (Loss of Minutes) as the attendance mail and payroll count it — late
 * covered by staying back after the shift is not LOM. A decided day keeps its
 * label so the employee sees HR acted; an undecided day with nothing to
 * deduct shows nothing. Null when there is nothing to show.
 */
function lomDisplay(d: DayRow): string | null {
  const minutes = lomOf(d);
  const decided = d.lomApprovalStatus === 'approved' || d.lomApprovalStatus === 'rejected';
  if (minutes === 0 && !(decided && d.lateMinutes + d.earlyOutMinutes > 0)) return null;
  const statusLabel = d.lomApprovalStatus ? LOM_STATUS_LABEL[d.lomApprovalStatus] ?? d.lomApprovalStatus : null;
  return statusLabel ? `${minutes}m (${statusLabel})` : `${minutes}m`;
}

const PERMISSION_STATUS_LABEL: Record<string, string> = {
  pending_manager: 'Pending',
  pending_hr: 'Pending',
  approved: 'Approved',
  rejected: 'Rejected',
};

/** A day can only ever have the permission request(s) actually raised
 * against that exact date — matched here rather than carried on DailyAttendance,
 * since an approved permission never writes back to the attendance row (it
 * only shortens the day, tracked entirely in PermissionRequest). */
function permissionDisplay(dateStr: string, permissions: PermissionRow[]): string | null {
  const matches = permissions.filter((p) => p.date.slice(0, 10) === dateStr);
  if (matches.length === 0) return null;
  const hours = matches.reduce((sum, p) => sum + Number(p.hours), 0);
  const statuses = new Set(matches.map((p) => PERMISSION_STATUS_LABEL[p.status] ?? p.status));
  return `${hours}h (${Array.from(statuses).join(', ')})`;
}

/** Same resolution the calendar cells and the day-level table both use, so
 * the two views can never disagree about what a given day was. */
function resolveDayMeta(dateStr: string, row: DayRow | undefined, wfhRanges: WfhRow[], pendingLeave: LeaveAppRow[]): DayMeta | null {
  if (row) {
    if (row.status === 'Present' && row.appliedLeave) return presentWithLeaveMeta(row.appliedLeave);
    if (row.status === 'Present' && coversDate(wfhRanges, dateStr)) return WFH_META;
    return STATUS_META[row.status] ?? { label: row.status, tone: 'neutral' };
  }
  if (coversDate(pendingLeave, dateStr)) return PENDING_LEAVE_META;
  return null;
}

type Period = 'monthly' | 'yearly';
type ViewMode = 'calendar' | 'table';

function EmployeeAttendanceView() {
  const now = new Date();
  const [period, setPeriod] = useState<Period>('monthly');
  const [viewMode, setViewMode] = useState<ViewMode>('calendar');
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);

  // Monthly period data
  const [days, setDays] = useState<DayRow[]>([]);
  const [monthSummary, setMonthSummary] = useState<MonthSummary | null>(null);
  /** The company’s salary cycle cut-off (Masters > Payroll Workflow Config); null = calendar month. */
  const [cycleRule, setCycleRule] = useState<CycleRule | null>(null);
  const [wfhRanges, setWfhRanges] = useState<WfhRow[]>([]);
  const [pendingLeave, setPendingLeave] = useState<LeaveAppRow[]>([]);
  const [permissions, setPermissions] = useState<PermissionRow[]>([]);

  // Yearly period data — one summary + day-list per month, so the KPI row
  // can still be computed the same way (over all days concatenated).
  const [yearMonths, setYearMonths] = useState<{ id: number; month: number; days: DayRow[]; summary: MonthSummary | null }[]>([]);

  const [loading, setLoading] = useState(true);
  const toast = useToast();
  // Superadmin per-company opt-in for the in-app GPS + camera punch card —
  // hidden entirely for companies that haven't enabled it.
  const [hrmsPunchEnabled, setHrmsPunchEnabled] = useState(false);
  useEffect(() => {
    let cancelled = false;
    fetchCurrentUser().then((me) => { if (!cancelled) setHrmsPunchEnabled(!!me?.hrmsAttendancePunchEnabled); });
    return () => { cancelled = true; };
  }, []);
  // Filters on the stored day status (the calendar's WFH / pending-leave
  // overlays are display-only and not statuses of their own).
  const dayStatuses = useMemo(() => presentDayStatuses(days), [days]);
  const tabs = useStatusTabs(days, getDayStatus, { statuses: dayStatuses, labels: DAY_STATUS_LABELS, tones: DAY_PILL_TONES });
  const tabLabel = tabs.items.find((i) => i.value === tabs.value)?.label ?? tabs.value;
  const f = useTableFilters(tabs.filtered, DAY_FILTER_DEFS);

  const fetchMonthly = useCallback(async () => {
    const [curRes, wfhRes, leaveRes, permRes] = await Promise.all([
      fetch(`/api/workforce/my-attendance?year=${year}&month=${month}`),
      fetch('/api/workforce/wfh?scope=mine'),
      fetch(`/api/workforce/my-leave?year=${year}`),
      fetch('/api/workforce/permission?scope=mine'),
    ]);
    if (!curRes.ok) {
      const j = await curRes.json().catch(() => ({}));
      throw new Error(j.error ?? 'Failed to load attendance');
    }
    const curJson = await curRes.json();
    setDays(curJson.data ?? []);
    setCycleRule(curJson.cycleRule ?? null);
    setMonthSummary(curJson.summary ?? null);

    if (wfhRes.ok) {
      const wfhJson: { data: WfhRow[] } = await wfhRes.json();
      setWfhRanges((wfhJson.data ?? []).filter((r) => r.status === 'approved'));
    } else {
      setWfhRanges([]);
    }

    if (leaveRes.ok) {
      const leaveJson: { applications: LeaveAppRow[] } = await leaveRes.json();
      setPendingLeave((leaveJson.applications ?? []).filter((r) => ['pending_manager', 'pending_hr'].includes(r.status)));
    } else {
      setPendingLeave([]);
    }

    // ?scope=mine returns the caller's whole history, not just this month —
    // the LOM/Permission table columns filter it down to the visible dates.
    if (permRes.ok) {
      const permJson: { data: PermissionRow[] } = await permRes.json();
      setPermissions(permJson.data ?? []);
    } else {
      setPermissions([]);
    }
  }, [year, month]);

  const fetchYearly = useCallback(async () => {
    // One call per month rather than a single 365-row endpoint — reuses the
    // exact same API the monthly view already calls, so the two periods can
    // never disagree about what a given month's numbers were. WFH/pending-
    // leave overlays are skipped here: the yearly table shows aggregate
    // counts per month, not per-day status, so there's nothing to overlay.
    const results = await Promise.all(
      Array.from({ length: 12 }, (_, i) => i + 1).map(async (m) => {
        const res = await fetch(`/api/workforce/my-attendance?year=${year}&month=${m}`);
        if (!res.ok) return { id: m, month: m, days: [] as DayRow[], summary: null as MonthSummary | null };
        const json = await res.json();
        return { id: m, month: m, days: (json.data ?? []) as DayRow[], summary: (json.summary ?? null) as MonthSummary | null };
      })
    );
    setYearMonths(results);
  }, [year]);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      if (period === 'monthly') await fetchMonthly();
      else await fetchYearly();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load attendance');
    } finally {
      setLoading(false);
    }
  }, [period, fetchMonthly, fetchYearly, toast]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  // Shared by the export buttons and Preview, so the preview is exactly the saved file.
  function attendanceExportOptions(format: 'csv' | 'excel' | 'pdf'): ExportOptions {
    if (period === 'monthly') {
      const exportData = days.map((d) => ({
        Date: new Date(d.date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }),
        Status: d.status,
        Shift: d.shiftMaster?.code ?? 'General',
        'In Time': d.inTime ? wallClock(d.inTime) : '—',
        'Out Time': d.outTime ? wallClock(d.outTime) : '—',
        'Working Hrs': d.workingMinutes > 0 ? hm(d.workingMinutes) : '—',
        'Late (min)': d.lateMinutes > 0 ? d.lateMinutes : '—',
        'Early Out (min)': d.earlyOutMinutes > 0 ? d.earlyOutMinutes : '—',
        OT: d.otApprovalStatus === 'approved' ? hm(d.otMinutesApproved ?? 0) : hm(d.otMinutesCalculated),
        LOM: lomDisplay(d) ?? '—',
        Permission: permissionDisplay(d.date.slice(0, 10), permissions) ?? '—',
      }));
      return {
        filename: `attendance_${year}-${String(month).padStart(2, '0')}`,
        data: exportData,
        format,
        title: `Attendance Report - ${MONTH_NAMES[month - 1]} ${year}`,
      };
    } else {
      const exportData = yearMonths.map((ym) => ({
        Month: MONTH_NAMES[ym.month - 1],
        Present: ym.summary?.presentDays ?? '—',
        Absent: ym.summary?.absentDays ?? '—',
        Leave: ym.summary?.leaveDays ?? '—',
        LOP: ym.summary?.lopDays ?? '—',
        'Late (total)': ym.summary ? hm(ym.summary.lateMinutesTotal) : '—',
        'OT (total)': ym.summary ? hm(ym.summary.otMinutesTotal) : '—',
      }));
      return {
        filename: `attendance_${year}`,
        data: exportData,
        format,
        title: `Attendance Report - ${year}`,
      };
    }
  }
  function exportAttendanceData(format: 'csv' | 'excel' | 'pdf') {
    handleExport(attendanceExportOptions(format));
  }

  function shiftMonth(delta: number) {
    let m = month + delta;
    let y = year;
    if (m < 1) { m = 12; y -= 1; }
    if (m > 12) { m = 1; y += 1; }
    setMonth(m);
    setYear(y);
  }

  const dayByDate = new Map(days.map((d) => [d.date.slice(0, 10), d]));
  const allYearDays = yearMonths.flatMap((ym) => ym.days);
  const punchCounts = period === 'monthly' ? computePunchCounts(days) : computePunchCounts(allYearDays);

  // Present/Leave/Absent/LOP come from the server's own summary, not a raw
  // status count client-side — HalfDay contributes fractionally to both
  // Present and Absent there (see computePunchCounts's comment), and that
  // math is the same formula the summary already applies, so it is reused
  // rather than re-derived and risking disagreement with it.
  const yearSummaryTotals = yearMonths.reduce(
    (acc, ym) => ({
      totalWorkingDays: acc.totalWorkingDays + Number(ym.summary?.totalWorkingDays ?? 0),
      presentDays: acc.presentDays + Number(ym.summary?.presentDays ?? 0),
      leaveDays: acc.leaveDays + Number(ym.summary?.leaveDays ?? 0),
      absentDays: acc.absentDays + Number(ym.summary?.absentDays ?? 0),
      lopDays: acc.lopDays + Number(ym.summary?.lopDays ?? 0),
    }),
    { totalWorkingDays: 0, presentDays: 0, leaveDays: 0, absentDays: 0, lopDays: 0 }
  );
  const summaryTotals =
    period === 'monthly'
      ? {
          totalWorkingDays: Number(monthSummary?.totalWorkingDays ?? 0),
          presentDays: Number(monthSummary?.presentDays ?? 0),
          leaveDays: Number(monthSummary?.leaveDays ?? 0),
          absentDays: Number(monthSummary?.absentDays ?? 0),
          lopDays: Number(monthSummary?.lopDays ?? 0),
        }
      : yearSummaryTotals;

  // Sun-first calendar grid: leading blanks for the month's first weekday,
  // trailing blanks to complete the final week.
  const monthCycle = salaryCycle(year, month, cycleRule);
  const leadingBlanks = monthCycle.start.getUTCDay();
  const cells: (Date | null)[] = [
    ...Array(leadingBlanks).fill(null),
    ...cycleDates(monthCycle).map((iso) => new Date(`${iso}T00:00:00Z`)),
  ];
  while (cells.length % 7 !== 0) cells.push(null);

  const todayStr = now.toISOString().slice(0, 10);
  const segmented = 'flex items-center rounded-lg border p-0.5';
  const segStyle = { borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' };
  const segBtn = (active: boolean) => ({
    backgroundColor: active ? 'var(--primary)' : 'transparent',
    color: active ? '#fff' : 'var(--text-primary)',
  });

  const monthColumns: Column<DayRow>[] = [
    {
      key: 'date',
      label: 'Date',
      render: (d) => new Date(d.date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', weekday: 'short', timeZone: 'UTC' }),
    },
    {
      key: 'status',
      label: 'Status',
      render: (d) => {
        const meta = resolveDayMeta(d.date.slice(0, 10), d, wfhRanges, pendingLeave) ?? { label: d.status, tone: 'neutral' as BadgeTone };
        return <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>;
      },
    },
    {
      key: 'shift',
      label: 'Shift',
      render: (d) => <span style={{ color: 'var(--text-muted)' }}>{d.shiftMaster?.code ?? 'General'}</span>,
    },
    { key: 'inTime', label: 'In', render: (d) => wallClock(d.inTime) },
    { key: 'outTime', label: 'Out', render: (d) => wallClock(d.outTime) },
    {
      key: 'workingMinutes',
      label: 'Working Hrs',
      render: (d) => (d.workingMinutes > 0 ? hm(d.workingMinutes) : '—'),
    },
    {
      key: 'lateMinutes',
      label: 'Late',
      render: (d) =>
        d.lateMinutes > 0 ? (
          <span style={{ color: 'var(--color-danger)' }}>{d.lateMinutes}m</span>
        ) : (
          <span style={{ color: 'var(--text-muted)' }}>—</span>
        ),
    },
    {
      key: 'earlyOutMinutes',
      label: 'Early Out',
      render: (d) =>
        d.earlyOutMinutes > 0 ? (
          <span style={{ color: 'var(--color-danger)' }}>{d.earlyOutMinutes}m</span>
        ) : (
          <span style={{ color: 'var(--text-muted)' }}>—</span>
        ),
    },
    {
      key: 'ot',
      label: 'OT',
      render: (d) => {
        const otMinutes = d.otApprovalStatus === 'approved' ? (d.otMinutesApproved ?? 0) : d.otMinutesCalculated;
        return otMinutes > 0 ? hm(otMinutes) : '—';
      },
    },
    {
      key: 'lom',
      label: 'LOM',
      render: (d) => {
        const lom = lomDisplay(d);
        return lom ? (
          <span style={{ color: 'var(--color-warning)' }}>{lom}</span>
        ) : (
          <span style={{ color: 'var(--text-muted)' }}>—</span>
        );
      },
    },
    {
      key: 'permission',
      label: 'Permission',
      render: (d) => {
        const perm = permissionDisplay(d.date.slice(0, 10), permissions);
        return perm ? (
          <span style={{ color: 'var(--color-info)' }}>{perm}</span>
        ) : (
          <span style={{ color: 'var(--text-muted)' }}>—</span>
        );
      },
    },
  ];

  const yearColumns: Column<{ id: number; month: number; days: DayRow[]; summary: MonthSummary | null }>[] = [
    { key: 'month', label: 'Month', render: (ym) => MONTH_NAMES[ym.month - 1] },
    { key: 'present', label: 'Present', render: (ym) => ym.summary?.presentDays ?? '—' },
    { key: 'absent', label: 'Absent', render: (ym) => ym.summary?.absentDays ?? '—' },
    { key: 'leave', label: 'Leave', render: (ym) => ym.summary?.leaveDays ?? '—' },
    { key: 'lop', label: 'LOP', render: (ym) => ym.summary?.lopDays ?? '—' },
    { key: 'late', label: 'Late (total)', render: (ym) => (ym.summary ? hm(ym.summary.lateMinutesTotal) : '—') },
    { key: 'ot', label: 'OT (total)', render: (ym) => (ym.summary ? hm(ym.summary.otMinutesTotal) : '—') },
    {
      key: 'view',
      label: '',
      render: (ym) => (
        <div className="text-right">
          <Button
            variant="ghost"
            size="xs"
            onClick={() => { setMonth(ym.month); setPeriod('monthly'); }}
            style={{ color: 'var(--primary)' }}
          >
            View month →
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex gap-6 border-b" style={{ borderColor: 'var(--border-main)' }}>
        <Link href="/ess/dashboard" className="pb-2 text-sm font-medium hover:opacity-80" style={{ color: 'var(--text-muted)' }}>← ESS Dashboard</Link>
        <span className="border-b-2 pb-2 text-sm font-semibold" style={{ borderColor: 'var(--color-info)', color: 'var(--color-info)' }}>Attendance Dashboard</span>
      </div>

      <PageHeader
        eyebrow="Self Service"
        title="My Attendance"
        description="Your punch record, month by month or across the year."
        actions={
          <>
            <div className={segmented} style={segStyle}>
              <button onClick={() => setPeriod('monthly')} className="rounded-md px-3 py-1.5 text-xs font-semibold transition" style={segBtn(period === 'monthly')}>
                Monthly
              </button>
              <button onClick={() => setPeriod('yearly')} className="rounded-md px-3 py-1.5 text-xs font-semibold transition" style={segBtn(period === 'yearly')}>
                Yearly
              </button>
            </div>
            {period === 'monthly' && (
              <div className={segmented} style={segStyle}>
                <button onClick={() => setViewMode('calendar')} className="flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition" style={segBtn(viewMode === 'calendar')}>
                  <CalendarDays className="h-3.5 w-3.5" />
                  Calendar
                </button>
                <button onClick={() => setViewMode('table')} className="flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition" style={segBtn(viewMode === 'table')}>
                  <Table2 className="h-3.5 w-3.5" />
                  Table
                </button>
              </div>
            )}
            <PreviewButton
              source={() => exportBlob(attendanceExportOptions('pdf')).then((x) => x.blob)}
              title={period === 'monthly' ? `My Attendance — ${MONTH_NAMES[month - 1]} ${year}` : `My Attendance — ${year}`}
              fileName={period === 'monthly' ? `attendance_${year}-${String(month).padStart(2, '0')}.pdf` : `attendance_${year}.pdf`}
              size="sm"
              disabled={period === 'monthly' ? days.length === 0 : yearMonths.length === 0}
            />
            {(['csv', 'excel', 'pdf'] as const).map((fmt) => (
              <Button
                key={fmt}
                variant="secondary"
                size="sm"
                onClick={() => exportAttendanceData(fmt)}
                disabled={period === 'monthly' ? days.length === 0 : yearMonths.length === 0}
              >
                {fmt.toUpperCase()}
              </Button>
            ))}
          </>
        }
      />

      {hrmsPunchEnabled && (
        <Link
          href="/ess/attendance-punch"
          className="flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm font-medium transition hover:opacity-80"
          style={{ borderColor: 'var(--primary)', backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}
        >
          <span>Punch in or out for today on the Attendance Punch page</span>
          <span aria-hidden>→</span>
        </Link>
      )}

      {/* KPI row — day counts for whichever period/scope is selected, not a
          fixed "today": the header above already says which month/year is
          in view, so these track it rather than always meaning "today." */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <KPICard
          label="Present"
          value={summaryTotals.presentDays}
          tone="success"
          icon={<CheckCircle2 className="h-4 w-4" />}
          subtitle={
            summaryTotals.totalWorkingDays > 0
              ? `${Math.max(0, summaryTotals.totalWorkingDays - summaryTotals.presentDays)} days remaining`
              : `of ${days.length || allYearDays.length} recorded`
          }
        />
        <KPICard
          label="Late Entry"
          value={punchCounts.late}
          tone="warning"
          icon={<AlarmClockOff className="h-4 w-4" />}
          subtitle={`${punchCounts.onTime} days on time`}
        />
        <KPICard
          label="On Leave"
          value={summaryTotals.leaveDays}
          tone="info"
          icon={<Palmtree className="h-4 w-4" />}
          subtitle="Approved Leave"
        />
        <KPICard
          label="Absent"
          value={summaryTotals.absentDays}
          tone="danger"
          icon={<Frown className="h-4 w-4" />}
          subtitle={summaryTotals.lopDays > 0 ? `${summaryTotals.lopDays} LOP` : 'No leave on record'}
        />
      </div>

      <div className="card p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-4" style={{ borderColor: 'var(--border-main)' }}>
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 flex-col items-center justify-center rounded-lg text-xs font-semibold" style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' }}>
              {period === 'monthly' ? (
                <>
                  <span className="uppercase">{MONTH_NAMES[month - 1].slice(0, 3)}</span>
                  <span className="text-sm" style={{ color: 'var(--color-info)' }}>{now.getMonth() + 1 === month && now.getFullYear() === year ? now.getDate() : ''}</span>
                </>
              ) : (
                <span className="text-sm" style={{ color: 'var(--color-info)' }}>{year}</span>
              )}
            </div>
            <div>
              <div className="text-lg font-semibold" style={{ color: 'var(--text-primary)' }}>
                {period === 'monthly' ? `${MONTH_NAMES[month - 1]} ${year}` : `Full Year ${year}`}
              </div>
              {period === 'monthly' && (
                <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  {cycleLabel(monthCycle)}
                </div>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2">
            {period === 'monthly' && (
              <div className="flex items-center rounded-lg border" style={{ borderColor: 'var(--border-main)' }}>
                <button onClick={() => shiftMonth(-1)} className="p-2 hover:opacity-70" aria-label="Previous month" style={{ color: 'var(--text-primary)' }}>
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="w-28 text-center text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{MONTH_NAMES[month - 1]}</span>
                <button onClick={() => shiftMonth(1)} className="p-2 hover:opacity-70" aria-label="Next month" style={{ color: 'var(--text-primary)' }}>
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            )}
            <div className="flex items-center rounded-lg border" style={{ borderColor: 'var(--border-main)' }}>
              <button onClick={() => setYear((y) => y - 1)} className="p-2 hover:opacity-70" aria-label="Previous year" style={{ color: 'var(--text-primary)' }}>
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="w-14 text-center text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{year}</span>
              <button onClick={() => setYear((y) => y + 1)} className="p-2 hover:opacity-70" aria-label="Next year" style={{ color: 'var(--text-primary)' }}>
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>

        {loading ? (
          <div className="flex justify-center py-16"><Spinner /></div>
        ) : period === 'yearly' ? (
          /* Yearly — one rollup row per month. A 365-row day table would be
             unusable; this is the useful granularity for "how did my year
             look." */
          <div className="mt-4">
            <DataTable
              columns={yearColumns}
              data={yearMonths}
              emptyMessage="No attendance records for this year."
            />
          </div>
        ) : viewMode === 'table' ? (
          /* Monthly — day-level table, the pre-calendar layout kept as an
             option: same status resolution (resolveDayMeta) the calendar
             cells use, so the two views can never disagree. */
          <div className="mt-4">
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <StatusFilterTabs tabs={tabs} className="" />
              {f.controls}
            </div>
            <DataTable
              columns={monthColumns}
              data={f.filtered}
              emptyMessage={tabs.value ? `No ${tabLabel.toLowerCase()} days this month.` : 'No attendance records for this month.'}
            />
          </div>
        ) : (
          /* Monthly — calendar grid */
          <div className="mt-4 grid grid-cols-7 gap-px overflow-hidden rounded-lg" style={{ backgroundColor: 'var(--border-main)' }}>
            {WEEKDAY_LABELS.map((w) => (
              <div key={w} className="px-2 py-2 text-center text-xs font-semibold uppercase" style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-muted)' }}>
                {w}
              </div>
            ))}
            {cells.map((date, i) => {
              if (!date) return <div key={i} style={{ backgroundColor: 'var(--bg-card)' }} className="min-h-[92px]" />;
              const dateStr = date.toISOString().slice(0, 10);
              const row = dayByDate.get(dateStr);
              const isToday = dateStr === todayStr;
              const meta = resolveDayMeta(dateStr, row, wfhRanges, pendingLeave);
              const shiftLabel = row ? (row.shiftMaster?.name ?? 'Unassigned') : null;
              const metaColors = meta ? toneColors(meta.tone) : null;

              return (
                <div key={i} className="min-h-[92px] p-2" style={{ backgroundColor: 'var(--bg-card)' }}>
                  <div
                    className="mb-1 inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold"
                    style={isToday ? { backgroundColor: 'var(--primary)', color: '#fff' } : { color: 'var(--text-primary)' }}
                  >
                    {date.getUTCDate()}
                  </div>
                  {meta && metaColors && (
                    <div className="rounded-md px-1.5 py-1 text-[11px] font-medium leading-tight" style={{ backgroundColor: metaColors.bg, color: metaColors.fg }}>
                      {meta.label}
                    </div>
                  )}
                  {shiftLabel && (
                    <div className="mt-1 truncate text-[10px]" style={{ color: 'var(--text-muted)' }} title={shiftLabel}>
                      {shiftLabel}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

// ── Entry point ──────────────────────────────────────────────────────────────

export default function EssAttendancePage() {
  const [isManager, setIsManager] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchCurrentUser().then((me) => { if (!cancelled) setIsManager(!!me?.isManager); });
    return () => { cancelled = true; };
  }, []);

  if (isManager === null) return <div className="flex justify-center p-6"><Spinner /></div>;
  return isManager ? <ManagerAttendanceView /> : <EmployeeAttendanceView />;
}
