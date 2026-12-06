/**
 * Monthly Attendance — employee × day grid for one month, with a month
 * summary strip, issue/verification filters, per-day detail popover,
 * pinned per-employee totals, bulk verify, and the finalise → freeze →
 * reopen lifecycle (finalise behind a pre-flight checklist).
 */

'use client';

import { usePersistedState } from '@/hooks/usePersistedState';
import { useState, useEffect, useCallback, useMemo, useRef, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CalendarCheck, Check, ChevronLeft, ChevronRight, CircleCheck, CircleX, Clock, Search, ShieldCheck, TriangleAlert, UserX, Users } from 'lucide-react';
import { ConfirmDialog, DateInput, FormModal, PersonPhoto, KPICard, OverlayModal, useToast, type FieldDef, PageHeader, Button, PreviewButton, SearchableSelect, Checkbox, EmptyState, periodStatusTone, toneColors } from '@/components/ui';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import MasterGroupTabs from '@/components/masters/MasterGroupTabs';
import { dayCode, isSandwichDay, type DayCode, type InMark, type OutMark } from '@/lib/attendanceDayMarks';
import { ON_DUTY_COLOR, WFH_COLOR } from '@/lib/attendanceTypeColors';
import { saveBlob } from '@/lib/downloadUrl';
import { cycleDates, cycleLabel, salaryCycle, type CycleRule } from '@/lib/salaryCycle';
import { attendanceGridFileName, attendanceGridXlsxBlob, type AttendanceGridSheet } from '@/lib/attendanceGrid';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { empId } from '@/lib/employeeId';
import ResetFiltersButton from '@/components/ui/ResetFiltersButton';
import { BulkStatusBar, BulkUploadModal, type MusterTemplateRow, type TemplateRow } from '@/components/attendance/AttendanceBulkTools';
import { musterCodeForStatus } from '@/lib/attendanceMusterCodes';
import { LiveOdLines, type LiveOdRow } from '@/components/attendance/LiveOdLine';
import { liveOdCornerColor, liveOdState, type LiveOdState } from '@/lib/liveOdDisplay';

interface DayRecord {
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
  otApprovalStatus?: string | null;
  otSettlementType?: string | null;
  remarks: string | null;
  source: string | null;
  inSource: string | null;
  outSource: string | null;
  // The monthly API returns whole DailyAttendance rows; these are read for the Exceptions / Shift filters.
  /** LOM as payroll will take it, and the day's permission (from the API). */
  lomMinutes?: number;
  permissionMinutes?: number;
  otPayableMinutes?: number;
  metricsManual?: boolean;
  leaveApplicationId?: number | null;
  /** LEAVE | HALF | SANDWICH — SANDWICH: an off day the sandwich rule counted as leave. */
  leaveDayKind?: string | null;
  /** Corner flags of a Present day. */
  inMark?: InMark;
  outMark?: OutMark;
  shiftMasterId?: number | null;
  /** An approved Work From Home request covers this day (the row itself stays Present). */
  wfh?: boolean;
}

/** What Freeze will do (its preview): past days with no record become LOP. */
interface FreezePreview {
  freezing: number;
  lopDays: number;
  employees: { employeeId: number; empId: string; name: string; dates: string[] }[];
}

type PeriodStatus = 'OPEN' | 'FINALIZED' | 'FROZEN' | 'READY_FOR_PAYROLL';

interface EmployeeMonth {
  employeeId: number;
  employeeCode: string;
  oldEmployeeCode: string | null;
  name: string;
  /** This employee's weekly-off dates for the month (department setting; none when nothing is set). */
  weeklyOffDates?: string[];
  /** Weekly offs / holidays that are LOP: absent or LOP on both sides (company rule "Always LOP"). */
  absenceSandwichDates?: string[];
  joinDate?: string | null;
  exitDate?: string | null;
  department?: string | null;
  designation?: string | null;
  employeeType?: string | null;
  days: DayRecord[];
  /** Days left per leave type; null without leave types or the leave permission. */
  leaveBalance?: { total: number; text: string } | null;
  summary: {
    status: PeriodStatus;
    reopenedAt: string | null;
    reopenedByName: string | null;
    reopenReason: string | null;
    verifiedAt: string | null;
    verifiedByName: string | null;
    /** Salary days the open missing punches cost at finalise (Mis-Punch Policy). */
    mispunchDeductionDays?: string | number | null;
  } | null;
}

interface GridResponse {
  data: EmployeeMonth[];
  year: number;
  month: number;
  /** Declared holiday dates in the month, YYYY-MM-DD. */
  holidays?: string[];
  /** The company's salary cycle cut-off; null = calendar month. */
  cycleRule?: CycleRule | null;
}

interface MonthRow {
  emp: EmployeeMonth;
  byDay: Map<number, DayRecord>;
  t: Totals;
  flag: string | null;
}

interface MasterOption {
  id: number | string;
  name: string;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAY_LETTER = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

const LOCKED: PeriodStatus[] = ['FROZEN', 'READY_FOR_PAYROLL'];
const PERIOD_LABEL: Record<PeriodStatus, string> = {
  OPEN: 'Open',
  FINALIZED: 'Finalised',
  FROZEN: 'Frozen',
  READY_FOR_PAYROLL: 'Ready for payroll',
};

/**
 * Cell look per day code (attendanceDayMarks.ts). Days that cost salary —
 * absent, LOP, missing punch — carry a solid base line so they stand out.
 */
/**
 * The shared day codes plus WFH, which this grid shows on its own: an approved
 * Work From Home day is stored as Present (P) and flagged `wfh` by the
 * monthly API. It is a paid day, counted as present.
 */
type GridCode = DayCode | 'WFH';

/**
 * A half-day LEAVE (the day is HalfDay and linked to a leave application) stays
 * "HD" with a red corner for the leave half: top left = leave 1st half +
 * present 2nd half, bottom right = present 1st half + leave 2nd half. The bulk
 * "Change to" writes which half in the remarks ("CL 1st half · Present 2nd
 * half"); a half-day leave from ESS has no half recorded ('unknown' — no corner).
 */
function halfLeaveOf(rec: { status: string; leaveApplicationId?: number | null; remarks: string | null } | undefined): 'first' | 'second' | 'unknown' | null {
  if (!rec || rec.status !== 'HalfDay' || !rec.leaveApplicationId) return null;
  const half = rec.remarks?.match(/\b(1st|2nd) half · Present\b/)?.[1];
  return half === '1st' ? 'first' : half === '2nd' ? 'second' : 'unknown';
}

const CELL: Record<Exclude<GridCode, ''>, { label: string; color: string; solid?: boolean }> = {
  P: { label: 'Present', color: 'var(--color-success)' },
  WFH: { label: 'Work from home', color: WFH_COLOR },
  A: { label: 'Absent', color: 'var(--color-danger)', solid: true },
  LOP: { label: 'Loss of pay', color: '#db2777', solid: true },
  MP: { label: 'Missing punch', color: '#ea580c', solid: true },
  HD: { label: 'Half day', color: '#d97706' },
  L: { label: 'Paid leave', color: '#8b5cf6' },
  OD: { label: 'On duty', color: ON_DUTY_COLOR },
  WO: { label: 'Week off', color: 'var(--text-muted)' },
  H: { label: 'Holiday', color: 'var(--color-info)' },
};

const LEGEND: Exclude<GridCode, ''>[] = ['P', 'WFH', 'A', 'LOP', 'MP', 'HD', 'L', 'OD', 'WO', 'H'];

/** A weekly off / holiday between two leave (or absent / LOP) days that the sandwich rule counted as leave or LOP. */
const SANDWICH_LABEL = 'Sandwiched off day';

/**
 * Corner flags. On a Present day top left is about coming in, bottom right
 * about going out. On a half-day leave (HD) the red corner is the leave half.
 */
const FLAG = {
  late: { label: 'Late in', color: 'var(--color-danger)' },
  'late-permission': { label: 'Late in, permission', color: '#f97316' },
  'early-in': { label: 'Came early', color: '#2563eb' },
  'early-out': { label: 'Early out', color: 'var(--color-danger)' },
  'early-permission': { label: 'Early out, permission', color: '#f97316' },
  ot: { label: 'Overtime', color: '#2563eb' },
  'leave-first': { label: 'Leave 1st half + Present 2nd half', color: 'var(--color-danger)' },
  'leave-second': { label: 'Present 1st half + Leave 2nd half', color: 'var(--color-danger)' },
} as const;
type InFlag = InMark | 'leave-first';
type OutFlag = OutMark | 'ot' | 'leave-second';
const FLAG_LEGEND: { corner: 'tl' | 'br'; flag: keyof typeof FLAG; on: 'P' | 'HD' }[] = [
  { corner: 'tl', flag: 'late', on: 'P' },
  { corner: 'tl', flag: 'late-permission', on: 'P' },
  { corner: 'tl', flag: 'early-in', on: 'P' },
  { corner: 'br', flag: 'early-out', on: 'P' },
  { corner: 'br', flag: 'early-permission', on: 'P' },
  { corner: 'br', flag: 'ot', on: 'P' },
  { corner: 'tl', flag: 'leave-first', on: 'HD' },
  { corner: 'br', flag: 'leave-second', on: 'HD' },
];

const ISSUE_OPTIONS = [
  { label: 'Has missing punches', value: 'missing-punch' },
  { label: 'Has loss of pay', value: 'lop' },
  { label: 'Has absences', value: 'absent' },
  { label: 'Missing records', value: 'no-record' },
];

const TOTAL_COLS = [
  { key: 'present', label: 'Present' },
  { key: 'absent', label: 'Absent' },
  { key: 'lop', label: 'LOP' },
  { key: 'leave', label: 'Leave' },
  { key: 'mp', label: 'MP' },
  { key: 'ot', label: 'OT hrs' },
  { key: 'perm', label: 'Perm hrs' },
  { key: 'lom', label: 'LOM hrs' },
  { key: 'bal', label: 'Leave bal' },
] as const;
/** Totals that are minutes, shown as h:mm. */
const HOUR_COLS = new Set<string>(['ot', 'perm', 'lom']);

const EMP_W = 250;
const DAY_W = 38;
const TOT_W = 66;
/** Room for the fold arrow, added to the first totals column (and Verification when folded). */
const FOLD_W = 24;
const VER_W = 128;
/** Remembered per browser: the totals columns are folded away. */
const TOTALS_HIDDEN_KEY = 'monthly-attendance:totals-hidden';
const totalRight = (i: number) => VER_W + (TOTAL_COLS.length - 1 - i) * TOT_W;

/** Wall-clock time stored via setUTCHours — read back in UTC, never the viewer's timezone. */
function formatTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  const hour = d.getUTCHours();
  const minute = d.getUTCMinutes();
  const period = hour >= 12 ? 'PM' : 'AM';
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${hour12}:${String(minute).padStart(2, '0')} ${period}`;
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

function hm(minutes: number): string {
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
}

/**
 * OT Pay minutes shown for a day. A day's OT reflects here only after it is
 * approved as paid overtime — until then it waits in the OT approval queue
 * and adds nothing to the grid or the totals.
 */
function otMinutes(d: DayRecord): number {
  return d.otApprovalStatus === 'approved' && d.otSettlementType === 'OT' ? d.otMinutesApproved ?? 0 : 0;
}

function initials(name: string): string {
  return name.split(/\s+/).filter((w) => w.length > 1).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';
}

const SOURCE_TOKEN_LABELS: Record<string, string> = { app: 'App', biometric: 'Biometric', hrms: 'Web' };

// Day-level `source` can be a single token ('app', 'manual', 'SYSTEM_AUTO', ...)
// or a '+'-joined combination of feeds (e.g. 'app+biometric', 'app+hrms',
// 'biometric+app+hrms') written by reconcileAttendanceDay's SOURCE_PRIORITY
// join (src/lib/attendanceMerge.ts) — parsed here token-by-token rather than
// exact-string-matched, so this stays correct regardless of that join order
// and automatically covers any source combination, present or future.
function sourceLabel(s: string | null): string | null {
  if (!s) return null;
  if (s === 'SYSTEM_AUTO') return 'Auto (finalise)';
  const tokens = s.split('+').filter(Boolean);
  if (tokens.length > 1 && tokens.every((t) => t in SOURCE_TOKEN_LABELS)) {
    return tokens.map((t) => SOURCE_TOKEN_LABELS[t]).join(' + ');
  }
  return SOURCE_TOKEN_LABELS[s] ?? s;
}

/** 0 = Sunday, from YYYY-MM-DD. */
const weekdayOf = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay();
/** "2026-10-26" → "26 Oct". */
const dayMonth = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]?.slice(0, 3) ?? ''}`;

const noSubscribe = () => () => {};
const readTotalsHidden = () => {
  try {
    return localStorage.getItem(TOTALS_HIDDEN_KEY) === '1';
  } catch {
    return false;
  }
};
const localTodayIso = () => new Date().toLocaleDateString('en-CA');

const inputStyle: CSSProperties ={ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', borderColor: 'var(--border-main)' };

interface Totals {
  present: number;
  absent: number;
  lop: number;
  /** LOP rows on days that haven't happened yet (month finalised early) — part of `lop`. */
  lopFuture: number;
  /** The same for days finalise already filled as absent — part of `absent`. */
  absentFuture: number;
  leave: number;
  mp: number;
  ot: number;
  perm: number;
  lom: number;
  noRecord: number;
  /** Days up to today that are working days for this employee — not their own weekly off, not a holiday. */
  workingDays: number;
}

/** Month-level exception flags: the employee has at least one such day in the month. */
const hasDay = (r: MonthRow, test: (d: DayRecord) => boolean) => r.emp.days.some(test);
const EXCEPTION_DEFS: FilterDef<MonthRow> = {
  key: 'exceptions',
  label: 'Exceptions',
  options: [
    { value: 'late', label: 'Has late arrivals', test: (r) => hasDay(r, (d) => d.lateMinutes > 0) },
    { value: 'early', label: 'Has early outs', test: (r) => hasDay(r, (d) => d.earlyOutMinutes > 0) },
    { value: 'lom', label: 'Has LOM', test: (r) => hasDay(r, (d) => (d.lomMinutes ?? 0) > 0) },
    { value: 'ot', label: 'Has overtime', test: (r) => hasDay(r, (d) => otMinutes(d) > 0 || (d.otPayableMinutes ?? 0) > 0) },
    { value: 'manual', label: 'Has manual override', test: (r) => hasDay(r, (d) => !!d.metricsManual) },
  ],
};

export default function MonthlyAttendancePage() {
  const toast = useToast();

  // null during server render so server and client markup agree.
  const todayIso = useSyncExternalStore(noSubscribe, localTodayIso, () => null);

  const [year, setYear] = usePersistedState('year', new Date().getFullYear());
  const [month, setMonth] = usePersistedState('month', new Date().getMonth() + 1);
  const [data, setData] = useState<EmployeeMonth[]>([]);
  const [holidays, setHolidays] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [search, setSearch] = usePersistedState('search', '');
  const [departmentFilter, setDepartmentFilter] = usePersistedState('dept', '');
  const [designationFilter, setDesignationFilter] = usePersistedState('desig', '');
  const [typeFilter, setTypeFilter] = usePersistedState('type', '');
  const [issueFilter, setIssueFilter] = usePersistedState('issue', '');
  const [verifiedFilter, setVerifiedFilter] = usePersistedState<'' | 'verified' | 'unverified'>('verified', '');
  const [departments, setDepartments] = useState<MasterOption[]>([]);
  const [designations, setDesignations] = useState<MasterOption[]>([]);
  const [employeeTypes, setEmployeeTypes] = useState<MasterOption[]>([]);
  const [shiftNames, setShiftNames] = useState<Map<number, string>>(new Map());

  const [selected, setSelected] = useState<Set<number>>(new Set());
  // Day selection (2026-11-18): "Select days" mode, or Ctrl / Cmd + click — keys `${employeeId}|${day}`.
  const [selectDays, setSelectDays] = useState(false);
  const [daySel, setDaySel] = useState<Set<string>>(new Set());
  const toggleDay = (employeeId: number, day: number) =>
    setDaySel((prev) => {
      const next = new Set(prev);
      const k = `${employeeId}|${day}`;
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  const [uploadOpen, setUploadOpen] = useState(false);
  const [verifyingId, setVerifyingId] = useState<number | null>(null);
  const [finaliseOpen, setFinaliseOpen] = useState(false);
  /** "Attendance up to" in the Finalise dialog — today for the running month, else the last day. */
  const [finaliseUpTo, setFinaliseUpTo] = useState('');
  const [reopenModalOpen, setReopenModalOpen] = useState(false);
  const [freezePreview, setFreezePreview] = useState<FreezePreview | null>(null);
  const [pushOpen, setPushOpen] = useState(false);
  const router = useRouter();

  /** "Salary cycle ends on day" from Masters > Payroll Workflow Config; null = calendar month. */
  const [cycleRule, setCycleRule] = useState<CycleRule | null>(null);
  const cycle = useMemo(() => salaryCycle(year, month, cycleRule), [year, month, cycleRule]);
  /** The month's dates in column order. A "day" below is a 1-based position in this list. */
  const dates = useMemo(() => cycleDates(cycle), [cycle]);
  const numDays = cycle.days;
  const dayList = useMemo(() => Array.from({ length: numDays }, (_, i) => i + 1), [numDays]);
  const isoAt = useCallback((d: number) => dates[d - 1] ?? '', [dates]);

  // Live On-Duty days (src/lib/liveOnDuty.ts): a coloured top-right corner, details in the day pop-up.
  const [liveOds, setLiveOds] = useState<Map<string, LiveOdRow[]>>(new Map());
  const odFrom = dates[0] ?? '';
  const odTo = dates[dates.length - 1] ?? '';
  useEffect(() => {
    if (!odFrom || !odTo) return;
    let cancelled = false;
    fetch(`/api/workforce/attendance/live-od?from=${odFrom}&to=${odTo}`)
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((j: { data?: LiveOdRow[] }) => {
        if (cancelled) return;
        const map = new Map<string, LiveOdRow[]>();
        for (const od of j.data ?? []) {
          const k = `${od.employeeId}|${od.date}`;
          map.set(k, [...(map.get(k) ?? []), od]);
        }
        setLiveOds(map);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [odFrom, odTo]);
  const monthLabel = `${MONTHS[month - 1]} ${year}`;
  const monthAbbr = MONTHS[month - 1].slice(0, 3);
  const isCalendarMonth = dates[0].endsWith('-01') && dates[numDays - 1].slice(0, 7) === dates[0].slice(0, 7);
  const rangeLabel = cycleLabel(cycle);

  const today = todayIso ? { y: Number(todayIso.slice(0, 4)), m: Number(todayIso.slice(5, 7)), d: Number(todayIso.slice(8, 10)) } : null;
  /** Position of today in the month's columns, 0 when it is not in it. */
  const todayPos = todayIso ? dates.indexOf(todayIso) + 1 : 0;
  const isCurrentMonth = todayPos > 0;
  const isFutureMonth = !!todayIso && todayIso < dates[0];
  /** Last day that has already happened in this month (0 for a future month). */
  const elapsedDays = !today ? numDays : isFutureMonth ? 0 : isCurrentMonth ? todayPos : numDays;
  // Future months can be browsed (to see declared holidays and weekly offs ahead of time), up to a year out.
  const atLatestMonth = !!today && (year - today.y) * 12 + (month - today.m) >= 12;

  /** Display-only guess; finalise resolves each employee's real weekly off server-side. */
  const isSunday = useCallback((d: number) => weekdayOf(isoAt(d)) === 0, [isoAt]);
  const isOffDay = useCallback((d: number) => isSunday(d) || holidays.has(isoAt(d)), [isSunday, holidays, isoAt]);

  const fetchSeqRef = useRef(0);
  const fetchData = useCallback(async () => {
    const seq = ++fetchSeqRef.current;
    setLoading(true);
    try {
      const res = await fetch(`/api/workforce/attendance/monthly?year=${year}&month=${month}&cycle=1`);
      if (!res.ok) throw new Error('Failed to fetch');
      const json: GridResponse = await res.json();
      if (seq !== fetchSeqRef.current) return;
      setCycleRule(json.cycleRule ?? null);
      setData(json.data);
      // Declared holidays for this month (Holiday Master + Yearly Leave Calendar).
      if (json.holidays) setHolidays((prev) => new Set([...prev, ...json.holidays!]));
    } catch (err) {
      if (seq !== fetchSeqRef.current) return;
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      if (seq === fetchSeqRef.current) setLoading(false);
    }
  }, [year, month, toast]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  useEffect(() => {
    const load = async (url: string, set: (o: MasterOption[]) => void) => {
      try {
        const res = await fetch(url);
        if (!res.ok) return;
        const json = await res.json();
        set((json.data ?? json.items ?? json ?? []).map((x: { id: number; name: string }) => ({ id: x.id, name: x.name })));
      } catch {
        // master filters are optional
      }
    };
    load('/api/masters/departments?limit=500', setDepartments);
    load('/api/masters/designations?limit=500', setDesignations);
    load('/api/masters/employee-types?limit=500', setEmployeeTypes);
    fetch('/api/masters/shift-masters?limit=100')
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((json: { data?: { id: number; name: string }[] }) => setShiftNames(new Map((json.data ?? []).map((x) => [x.id, x.name]))))
      .catch(() => {});
  }, []);

  useEffect(() => {
    fetch('/api/masters/holidays?limit=500')
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((json: { data?: { date: string; isActive?: boolean }[] }) =>
        setHolidays(new Set((json.data ?? []).filter((h) => h.isActive !== false).map((h) => h.date.slice(0, 10))))
      )
      .catch(() => {});
  }, []);

  const goMonth = (delta: number) => {
    const d = new Date(year, month - 1 + delta, 1);
    setYear(d.getFullYear());
    setMonth(d.getMonth() + 1);
    setSelected(new Set());
  };

  /** What a day cell shows: its code and, on a Present day, the corner flags. */
  const cellOf = useCallback(
    (emp: EmployeeMonth, rec: DayRecord | undefined, d: number) => {
      const iso = isoAt(d);
      const dayStart = `${iso}T00:00:00.000Z`;
      const today = isCurrentMonth && d === todayPos;
      const base = dayCode(rec, {
        holiday: holidays.has(iso),
        // This employee's own weekly off (department setting); none when nothing is set.
        weeklyOff: !!emp.weeklyOffDates?.includes(iso),
        past: d <= elapsedDays && !today,
        today,
        // Same comparison as finalise: the day against the stored join / exit date.
        employed: (!emp.joinDate || dayStart >= emp.joinDate) && (!emp.exitDate || dayStart <= emp.exitDate),
      });
      // Half-day leave: HD with a red corner on the leave half.
      const halfLeave = base === 'HD' ? halfLeaveOf(rec) : null;
      const inFlag: InFlag = base === 'P' ? rec?.inMark ?? null : halfLeave === 'first' ? 'leave-first' : null;
      const outFlag: OutFlag =
        (base === 'P' ? rec?.outMark : halfLeave === 'second' ? 'leave-second' : null) ?? (rec && otMinutes(rec) > 0 ? 'ot' : null);
      // A weekly off / holiday with absent / LOP days on both sides is LOP
      // (company rule "Always LOP") — the server decides, as the summary does.
      const absenceSandwich = (base === 'WO' || base === 'H') && !!emp.absenceSandwichDates?.includes(iso);
      // A Present day covered by approved WFH shows as WFH.
      const code: GridCode = absenceSandwich ? 'LOP' : base === 'P' && rec?.wfh ? 'WFH' : base;
      // A weekly off / holiday the sandwich rule counted as leave: dashed cell + "S".
      const sandwich = absenceSandwich || ((code === 'LOP' || code === 'L') && isSandwichDay(rec));
      return { code, inFlag, outFlag, halfLeave: halfLeave !== null, sandwich, absenceSandwich };
    },
    [isoAt, holidays, elapsedDays, isCurrentMonth, todayPos],
  );

  // ── Per-employee derived rows ──────────────────────────────────────────
  const rows = useMemo<MonthRow[]>(() => {
    return data.map((emp) => {
      const byDay = new Map<number, DayRecord>();
      for (const d of emp.days) byDay.set(dates.indexOf(d.date.slice(0, 10)) + 1, d);
      const t: Totals = { present: 0, absent: 0, absentFuture: 0, lop: 0, lopFuture: 0, leave: 0, mp: 0, ot: 0, perm: 0, lom: 0, noRecord: 0, workingDays: 0 };
      let lastRecordDay = 0;
      for (let d = 1; d <= numDays; d++) {
        const rec = byDay.get(d);
        // This employee's own weekly off (department setting); none when nothing is set.
        const wo = !!emp.weeklyOffDates?.includes(isoAt(d));
        const working = d <= elapsedDays && !wo && !holidays.has(isoAt(d));
        if (working) t.workingDays++;
        const { code, halfLeave } = cellOf(emp, rec, d);
        if (code === 'P' || code === 'OD' || code === 'WFH') t.present += 1;
        else if (code === 'HD') {
          t.present += 0.5;
          // A half-day leave: the other half is paid leave.
          if (halfLeave) t.leave += 0.5;
        } else if (code === 'A') {
          t.absent++;
          if (d > elapsedDays) t.absentFuture++;
        } else if (code === 'LOP') {
          t.lop++;
          if (d > elapsedDays) t.lopFuture++;
        } else if (code === 'L') t.leave++;
        else if (code === 'MP') t.mp++;
        if (!rec) {
          if (working) t.noRecord++;
          continue;
        }
        if (code !== 'WO' && code !== 'H') lastRecordDay = d;
        t.ot += otMinutes(rec);
        t.perm += rec.permissionMinutes ?? 0;
        t.lom += rec.lomMinutes ?? 0;
      }
      let flag: string | null = null;
      if (elapsedDays > 0 && lastRecordDay === 0) flag = 'No records this month';
      else if (lastRecordDay > 0 && lastRecordDay < elapsedDays - 7) flag = `No records since ${dayMonth(isoAt(lastRecordDay + 1))}`;
      return { emp, byDay, t, flag };
    });
  }, [data, numDays, elapsedDays, holidays, dates, isoAt, cellOf]);

  const baseFilteredRows = useMemo(() => {
    const term = search.trim().toLowerCase();
    return rows.filter(({ emp, t, flag }) => {
      if (term && !emp.employeeCode.toLowerCase().includes(term) && !emp.name.toLowerCase().includes(term) && !(emp.oldEmployeeCode ?? '').toLowerCase().includes(term)) return false;
      if (departmentFilter && (departmentFilter === '__none' ? !!emp.department : emp.department !== departmentFilter)) return false;
      if (designationFilter && emp.designation !== designationFilter) return false;
      if (typeFilter && emp.employeeType !== typeFilter) return false;
      if (issueFilter === 'missing-punch' && !t.mp) return false;
      if (issueFilter === 'lop' && !t.lop) return false;
      if (issueFilter === 'absent' && !t.absent) return false;
      if (issueFilter === 'no-record' && !flag && !t.noRecord) return false;
      if (verifiedFilter === 'verified' && !emp.summary?.verifiedAt) return false;
      if (verifiedFilter === 'unverified' && emp.summary?.verifiedAt) return false;
      return true;
    });
  }, [rows, search, departmentFilter, designationFilter, typeFilter, issueFilter, verifiedFilter]);

  // Exceptions + Shift: the dimensions the page's own selects don't cover. An employee
  // matches Shift if any day of the month ran on that shift.
  const directory = useEmployeeDirectory();
  const extraFilterDefs = useMemo<FilterDef<MonthRow>[]>(
    () => [
      EXCEPTION_DEFS,
      ...(directory.byId.size > 0
        ? ([{ key: 'unit', label: 'Units', get: (r: MonthRow) => directory.byId.get(r.emp.employeeId)?.unit }] as FilterDef<MonthRow>[])
        : []),
      ...(shiftNames.size
        ? [
            {
              key: 'shift',
              label: 'Shifts',
              options: [...shiftNames.entries()]
                .sort((x, y) => x[1].localeCompare(y[1]))
                .map(([id, name]) => ({ value: String(id), label: name, test: (r: MonthRow) => hasDay(r, (d) => d.shiftMasterId === id) })),
            },
          ]
        : []),
    ],
    [shiftNames, directory],
  );
  const extraFilters = useTableFilters(baseFilteredRows, extraFilterDefs);
  const filteredRows = extraFilters.filtered;

  const filtering = !!(search.trim() || departmentFilter || designationFilter || typeFilter || issueFilter || verifiedFilter) || extraFilters.activeCount > 0;
  // ── Export Excel: the grid exactly as on screen (rows shown, same codes) ──
  const exportSheet = (): AttendanceGridSheet => {
    const issueLabel = ISSUE_OPTIONS.find((o) => o.value === issueFilter)?.label;
    const filters = [
      ...(search.trim() ? [{ label: 'Search', value: search.trim() }] : []),
      ...(departmentFilter ? [{ label: 'Department', value: departmentFilter === '__none' ? 'No department' : departmentFilter }] : []),
      ...(designationFilter ? [{ label: 'Designation', value: designationFilter }] : []),
      ...(typeFilter ? [{ label: 'Employee type', value: typeFilter }] : []),
      ...(issueLabel ? [{ label: 'Status', value: issueLabel }] : []),
      ...(verifiedFilter ? [{ label: 'Verification', value: verifiedFilter === 'verified' ? 'Verified' : 'Not verified' }] : []),
      ...extraFilters.active,
    ];
    return {
      title: `Monthly Attendance — ${monthLabel}`,
      subtitle: `${isCalendarMonth ? '' : `${rangeLabel} · `}Status: ${PERIOD_LABEL[monthStatus] ?? monthStatus}`,
      filters,
      year,
      month,
      dates,
      lead: [{ header: 'Emp ID', width: 11 }, { header: 'Name', width: 24 }, { header: 'Department', width: 16 }, { header: 'Designation', width: 16 }],
      tail: [...TOTAL_COLS.map((c) => ({ header: c.label, width: c.key === 'bal' ? 20 : HOUR_COLS.has(c.key) ? 9 : 7.5 })), { header: 'Verified', width: 10 }],
      rows: filteredRows.map(({ emp, byDay, t }) => ({
        lead: [empId(emp), emp.name, emp.department ?? '', emp.designation ?? ''],
        days: dayList.map((d) => cellOf(emp, byDay.get(d), d).code),
        tail: [t.present, t.absent, t.lop, t.leave, t.mp, hm(t.ot), hm(t.perm), hm(t.lom), emp.leaveBalance?.text ?? '', emp.summary?.verifiedAt ? 'Yes' : 'No'],
      })),
      legend: LEGEND,
    };
  };
  const [exporting, setExporting] = useState(false);
  const exportExcel = async () => {
    if (!filteredRows.length) {
      toast.error('There is nothing to export for this selection.');
      return;
    }
    setExporting(true);
    try {
      const sheet = exportSheet();
      saveBlob(await attendanceGridXlsxBlob(sheet), attendanceGridFileName(sheet, 'xlsx'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Export failed');
    } finally {
      setExporting(false);
    }
  };

  const clearFilters = () => {
    extraFilters.reset();
    setSearch('');
    setDepartmentFilter('');
    setDesignationFilter('');
    setTypeFilter('');
    setIssueFilter('');
    setVerifiedFilter('');
  };

  // ── Month summary (whole month, not the filtered view) ─────────────────
  const stats = useMemo(() => {
    const sum = (k: keyof Totals) => rows.reduce((a, r) => a + r.t[k], 0);
    // Each employee's own working days (their weekly off, not a blanket Sunday), added up.
    const expected = sum('workingDays');
    const presentDays = sum('present');
    const count = (test: (t: Totals) => boolean) => rows.filter((r) => test(r.t)).length;
    return {
      employees: rows.length,
      presentDays,
      expectedDays: expected,
      rate: expected ? Math.round((presentDays / expected) * 100) : null,
      // Days up to today only — LOP already stamped on days still to come is reported apart.
      lop: sum('lop') - sum('lopFuture'),
      lopEmployees: count((t) => t.lop - t.lopFuture > 0),
      lopFuture: sum('lopFuture'),
      absent: sum('absent') - sum('absentFuture'),
      absentEmployees: count((t) => t.absent - t.absentFuture > 0),
      absentFuture: sum('absentFuture'),
      leave: sum('leave'),
      leaveEmployees: count((t) => t.leave > 0),
      ot: sum('ot'),
      otEmployees: count((t) => t.ot > 0),
      mp: sum('mp'),
      mpEmployees: rows.filter((r) => r.t.mp).length,
      noRecordDays: sum('noRecord'),
      noRecordEmployees: rows.filter((r) => r.flag || r.t.noRecord).length,
      verified: rows.filter((r) => r.emp.summary?.verifiedAt).length,
      withSummary: rows.filter((r) => r.emp.summary).length,
    };
  }, [rows]);

  // A month can be mixed: after payroll is approved for some employees, the
  // rest can be reopened and sent again. The month shows the earliest step
  // anyone is still on, so the next action (Finalise / Freeze) appears.
  const summaryStatuses = new Set(data.map((e) => e.summary?.status).filter(Boolean) as PeriodStatus[]);
  const monthStatus: PeriodStatus =
    (['OPEN', 'FINALIZED', 'FROZEN', 'READY_FOR_PAYROLL'] as PeriodStatus[]).find((s) => summaryStatuses.has(s)) ?? 'OPEN';
  const locked = LOCKED.includes(monthStatus);
  const anyLocked = LOCKED.some((s) => summaryStatuses.has(s));

  // The month in view as bulk-upload rows: one per employee per day, current values filled in.
  const uploadTemplateRows = (): TemplateRow[] =>
    filteredRows.flatMap(({ emp, byDay }) =>
      Array.from({ length: numDays }, (_, i) => {
        const rec = byDay.get(i + 1);
        return {
          empId: empId(emp),
          name: emp.name,
          date: isoAt(i + 1),
          shift: rec?.shiftMasterId ? shiftNames.get(rec.shiftMasterId) ?? null : null,
          status: rec?.status ?? '',
          inTime: rec?.inTime ? rec.inTime.slice(11, 16) : null,
          outTime: rec?.outTime ? rec.outTime.slice(11, 16) : null,
          remarks: rec?.remarks ?? null,
          leaveBalance: emp.leaveBalance?.text ?? null,
          otMinutes: rec?.otMinutesCalculated ?? null,
          permissionMinutes: rec?.permissionMinutes ?? null,
          lomMinutes: rec?.lomMinutes ?? null,
        };
      }),
    );
  // Muster format (2026-11-20): one row per employee, a day code per day.
  const musterTemplateRows = (list: MonthRow[] = filteredRows): MusterTemplateRow[] =>
    list.map(({ emp, byDay }) => {
      const shiftCount = new Map<number, number>();
      for (const rec of byDay.values()) if (rec.shiftMasterId) shiftCount.set(rec.shiftMasterId, (shiftCount.get(rec.shiftMasterId) ?? 0) + 1);
      const usual = [...shiftCount.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
      return {
        empId: empId(emp),
        name: emp.name,
        shift: usual ? shiftNames.get(usual) ?? null : null,
        cells: dayList.map((d) => musterCodeForStatus(byDay.get(d)?.status)),
        leaveBalance: emp.leaveBalance?.text ?? null,
        // Paid OT, like the OT hrs column; OT still waiting for approval counts too.
        otMinutes: dayList.map((d) => {
          const rec = byDay.get(d);
          return rec ? (rec.otApprovalStatus?.startsWith('pending') ? rec.otMinutesCalculated : otMinutes(rec)) : null;
        }),
        permissionMinutes: dayList.map((d) => byDay.get(d)?.permissionMinutes ?? null),
        lomMinutes: dayList.map((d) => byDay.get(d)?.lomMinutes ?? null),
        offDays: dayList.filter((d) => {
          const iso = isoAt(d);
          return holidays.has(iso) || !!emp.weeklyOffDates?.includes(iso);
        }),
      };
    });
  const reopenInfo = data.find((e) => e.summary?.reopenedAt)?.summary ?? null;

  // ── Push to Salary Processing (after the month is frozen) ──────────────
  // Only verified employees go; unverified ones stay frozen and can be pushed
  // later, once verified, with the same button.
  const push = useMemo(() => ({
    ready: data.filter((e) => e.summary?.status === 'FROZEN' && e.summary.verifiedAt).length,
    notVerified: data.filter((e) => e.summary?.status === 'FROZEN' && !e.summary.verifiedAt).length,
    pushed: data.filter((e) => e.summary?.status === 'READY_FOR_PAYROLL').length,
  }), [data]);
  const salaryProcessingUrl = `/payroll/processing/salary?year=${year}&month=${month}`;
  const pushToPayroll = async () => {
    setBusy(true);
    try {
      const res = await fetch('/api/workforce/attendance/monthly/push-to-payroll', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ year, month }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Could not push to Salary Processing');
      toast.success(json.message ?? 'Pushed to Salary Processing');
      setPushOpen(false);
      router.push(salaryProcessingUrl);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not push to Salary Processing');
    } finally {
      setBusy(false);
    }
  };

  const openFreeze = async () => {
    setBusy(true);
    try {
      const res = await fetch('/api/workforce/attendance/monthly/freeze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ year, month, preview: true }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Could not check the month');
      setFreezePreview(json);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not check the month');
    } finally {
      setBusy(false);
    }
  };

  const runAction = async (url: string, body: Record<string, unknown>, successMsg: string) => {
    setBusy(true);
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Action failed');
      toast.success(json.message ?? successMsg);
      fetchData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setBusy(false);
    }
  };

  // ── Verification ───────────────────────────────────────────────────────
  // The verify/unverify endpoints only stamp an existing monthly summary, so
  // an employee with none (month not finalised, nothing synced yet) can't be
  // verified — the control is disabled for them rather than silently no-op.
  const toggleEmployeeVerified = async (emp: EmployeeMonth) => {
    const on = !emp.summary?.verifiedAt;
    setVerifyingId(emp.employeeId);
    try {
      const res = await fetch(`/api/workforce/attendance/monthly/${on ? 'verify' : 'unverify'}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ year, month, employeeId: emp.employeeId }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Action failed');
      toast.success(`${emp.name} ${on ? 'verified' : 'marked unverified'}.`);
      fetchData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setVerifyingId(null);
    }
  };

  const selectedRows = filteredRows.filter((r) => selected.has(r.emp.employeeId));
  // Verifying stays open on a frozen month (same rule as the per-row control); only employees already handed to payroll are closed.
  const verifiable = selectedRows.filter((r) => r.emp.summary && (!LOCKED.includes(r.emp.summary.status as PeriodStatus) || r.emp.summary.status === 'FROZEN'));

  const bulkVerify = async (on: boolean) => {
    const targets = verifiable.filter((r) => !!r.emp.summary?.verifiedAt !== on);
    if (!targets.length) {
      toast.success(on ? 'Everyone selected is already verified.' : 'No one selected is verified.');
      setSelected(new Set());
      return;
    }
    setBusy(true);
    const results = await Promise.allSettled(
      targets.map((r) =>
        fetch(`/api/workforce/attendance/monthly/${on ? 'verify' : 'unverify'}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ year, month, employeeId: r.emp.employeeId }),
        }).then(async (res) => {
          if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            throw new Error(`${empId(r.emp)} — ${err.error ?? 'failed'}`);
          }
        })
      )
    );
    setBusy(false);
    const failed = results.filter((x): x is PromiseRejectedResult => x.status === 'rejected');
    const skipped = selectedRows.length - verifiable.length;
    const done = targets.length - failed.length;
    const skippedNote = skipped ? ` ${skipped} skipped — no monthly summary yet.` : '';
    if (failed.length) {
      const first = failed[0].reason instanceof Error ? failed[0].reason.message : 'failed';
      toast.error(`${done} updated, ${failed.length} failed. ${first}${skippedNote}`);
    } else {
      toast.success(`${done} employee${done === 1 ? '' : 's'} ${on ? 'verified' : 'marked unverified'}.${skippedNote}`);
    }
    setSelected(new Set());
    setDaySel(new Set());
    fetchData();
  };

  const allVisibleSelected = filteredRows.length > 0 && filteredRows.every((r) => selected.has(r.emp.employeeId));
  const someVisibleSelected = !allVisibleSelected && filteredRows.some((r) => selected.has(r.emp.employeeId));
  /**
   * Ticking an employee (2026-11-20) selects every working day of theirs that has
   * already happened — weekly offs, holidays and future days stay unticked — so
   * HR can untick the odd day and mark the rest in one go.
   */
  const workingDayKeys = (row: (typeof filteredRows)[number]) =>
    dayList
      .filter((d) => {
        if (d > elapsedDays) return false;
        const iso = isoAt(d);
        const holiday = holidays.has(iso);
        const rec = row.byDay.get(d);
        if (rec) {
          const { code } = cellOf(row.emp, rec, d);
          return code !== 'WO' && code !== 'H';
        }
        const weeklyOff = !!row.emp.weeklyOffDates?.includes(iso);
        return !weeklyOff && !holiday;
      })
      .map((d) => `${row.emp.employeeId}|${d}`);
  const setEmployeeDays = (rows: typeof filteredRows, on: boolean) =>
    setDaySel((prev) => {
      const next = new Set(prev);
      const ids = new Set(rows.map((r) => r.emp.employeeId));
      if (on) for (const r of rows) for (const k of workingDayKeys(r)) next.add(k);
      else for (const k of prev) if (ids.has(Number(k.split('|')[0]))) next.delete(k);
      return next;
    });
  const toggleAll = (checked: boolean) => {
    setSelected(checked ? new Set(filteredRows.map((r) => r.emp.employeeId)) : new Set());
    if (checked) setEmployeeDays(filteredRows, true);
    else setDaySel(new Set());
    setPop(null);
  };
  const toggleOne = (id: number) => {
    const row = filteredRows.find((r) => r.emp.employeeId === id);
    const on = !selected.has(id);
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
    if (row) setEmployeeDays([row], on);
    setPop(null);
  };
  /** With anyone ticked, a click on a day adds / removes it instead of opening the popup. */
  const pickingDays = selectDays || selected.size > 0;

  // ── Day popover ────────────────────────────────────────────────────────
  const [pop, setPop] = useState<{ empId: number; day: number; left: number; top: number; above: boolean } | null>(null);
  const popRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!pop) return;
    const onDown = (e: MouseEvent) => {
      if (popRef.current?.contains(e.target as Node)) return;
      if ((e.target as HTMLElement).closest('[data-daycell]')) return;
      setPop(null);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setPop(null);
    const onScroll = () => setPop(null);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [pop]);

  const openPop = (empId: number, day: number, el: HTMLElement) => {
    if (pop?.empId === empId && pop.day === day) return setPop(null);
    const r = el.getBoundingClientRect();
    const width = 260;
    const left = Math.max(8, Math.min(r.left + r.width / 2 - width / 2, window.innerWidth - width - 8));
    const above = r.bottom + 280 > window.innerHeight;
    setPop({ empId, day, left, top: above ? r.top - 6 : r.bottom + 6, above });
  };

  const popRow = pop ? rows.find((r) => r.emp.employeeId === pop.empId) : null;
  const popRec = pop && popRow ? popRow.byDay.get(pop.day) : undefined;

  // ── Finalise pre-flight ────────────────────────────────────────────────
  const remainingDays = isCurrentMonth ? Array.from({ length: numDays - todayPos }, (_, i) => todayPos + 1 + i).filter((d) => !isOffDay(d)).length : 0;
  const checks = [
    {
      ok: stats.mp === 0,
      text: stats.mp ? `${stats.mp} missing punch${stats.mp === 1 ? '' : 'es'} across ${stats.mpEmployees} employee${stats.mpEmployees === 1 ? '' : 's'} — any left are not paid` : 'No missing punches',
    },
    {
      ok: stats.noRecordDays === 0,
      text: stats.noRecordDays
        ? `About ${stats.noRecordDays} working day${stats.noRecordDays === 1 ? '' : 's'} with no punch will be marked absent (not paid)`
        : 'Every past working day has a record',
    },
    ...(remainingDays > 0
      ? [{ ok: false, text: `${MONTHS[month - 1]} isn't over — the remaining ${remainingDays} working day${remainingDays === 1 ? '' : 's'} will be marked absent (not paid) too` }]
      : []),
    {
      ok: stats.withSummary > 0 && stats.verified === stats.employees,
      text: stats.verified === stats.employees && stats.employees ? 'All employees verified' : `${stats.employees - stats.verified} of ${stats.employees} employees not verified`,
    },
  ];
  const allClear = checks.every((c) => c.ok);

  const reopenFields: FieldDef[] = [{ name: 'reason', label: 'Reopen Reason', type: 'textarea', required: true }];

  const optionList = (opts: MasterOption[]) => opts.map((o) => ({ label: o.name, value: o.name }));

  const cellVisual = (code: GridCode): { bg: string; fg: string; solid: boolean } => {
    if (!code) return { bg: 'transparent', fg: 'var(--text-muted)', solid: false };
    const c = CELL[code];
    return { bg: code === 'WO' ? 'var(--bg-subtle)' : `color-mix(in srgb, ${c.color} ${c.solid ? 17 : 10}%, transparent)`, fg: c.color, solid: !!c.solid };
  };

  // Pin the right-hand columns only when the grid is wide enough to still
  // show some days between them and the pinned employee column.
  const [gridWidth, setGridWidth] = useState(0);
  const gridRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = gridRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setGridWidth(entry.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // The arrow beside the totals folds them away (more days visible) and back.
  const savedTotalsHidden = useSyncExternalStore(noSubscribe, readTotalsHidden, () => false);
  const [totalsChoice, setTotalsChoice] = useState<boolean | null>(null);
  const totalsHidden = totalsChoice ?? savedTotalsHidden;
  const toggleTotals = () => {
    setTotalsChoice(!totalsHidden);
    try {
      localStorage.setItem(TOTALS_HIDDEN_KEY, totalsHidden ? '0' : '1');
    } catch {
      /* private mode — the choice just isn't remembered */
    }
  };
  const totalCols = totalsHidden ? [] : TOTAL_COLS;
  const gridColSpan = numDays + totalCols.length + 2;
  const totalsToggle = (
    <button
      type="button"
      onClick={toggleTotals}
      aria-expanded={!totalsHidden}
      aria-label={totalsHidden ? 'Show the totals columns' : 'Hide the totals columns'}
      title={totalsHidden ? 'Show the totals' : 'Hide the totals'}
      className="absolute top-1/2 grid h-[22px] w-[22px] -translate-y-1/2 place-items-center rounded-full border shadow-sm transition-colors hover:!bg-[var(--bg-hover)]"
      style={{ left: 5, borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)', color: 'var(--primary)' }}
    >
      {totalsHidden ? <ChevronLeft size={15} strokeWidth={2.5} aria-hidden /> : <ChevronRight size={15} strokeWidth={2.5} aria-hidden />}
    </button>
  );
  const pinVerification = gridWidth >= EMP_W + VER_W + 8 * DAY_W;
  const pinTotals = pinVerification && gridWidth >= EMP_W + VER_W + TOTAL_COLS.length * TOT_W + FOLD_W + 10 * DAY_W;
  const totalCell = (i: number): CSSProperties => (pinTotals ? totalCellBase(i) : { ...totalCellBase(i), position: 'static', boxShadow: undefined });
  const verCell: CSSProperties = { minWidth: VER_W, width: VER_W, ...(pinVerification ? { position: 'sticky', right: 0, ...(totalsHidden ? { boxShadow: PIN_SHADOW } : {}) } : {}) };

  const stickyEmp: CSSProperties ={ position: 'sticky', left: 0, minWidth: EMP_W, maxWidth: EMP_W, boxShadow: '8px 0 10px -8px rgba(0,0,0,.18)' };

  return (
    <div className="space-y-4 pb-20">
      <MasterGroupTabs moduleLabel="Workforce" groupLabel="Attendance" />
      <PageHeader
        eyebrow="Attendance"
        title="Monthly Attendance"
        description={
          <span className="flex flex-wrap items-center gap-2 text-[13px]">
            <span
              className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-medium"
              style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}
            >
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: toneColors(periodStatusTone(monthStatus)).fg }} aria-hidden />
              {PERIOD_LABEL[monthStatus] ?? monthStatus}
            </span>
            <span style={{ color: 'var(--text-secondary)' }}>
              {reopenInfo?.reopenedAt ? (
                <>
                  Reopened by {reopenInfo.reopenedByName ?? 'Unknown'},{' '}
                  {new Date(reopenInfo.reopenedAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })}
                  {reopenInfo.reopenReason ? <>. Reason: &ldquo;{reopenInfo.reopenReason}&rdquo;</> : null}
                </>
              ) : monthStatus === 'OPEN' ? (
                'Not finalised yet'
              ) : null}
            </span>
          </span>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={() => setUploadOpen(true)} title="Download the month as Excel, edit, upload">
              Bulk upload
            </Button>
            <div
              role="group"
              aria-label="Month"
              className="flex items-center overflow-hidden rounded-lg border"
              style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}
            >
              <button type="button" aria-label="Previous month" onClick={() => goMonth(-1)} className="px-2.5 py-2 transition-colors hover:bg-[var(--bg-hover)]" style={{ color: 'var(--text-secondary)' }}>
                <ChevronLeft size={16} />
              </button>
              <span className="min-w-[150px] border-x px-3 py-1.5 text-center text-sm font-medium" style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}>
                {monthLabel}
                {!isCalendarMonth && (
                  <span className="block text-xs font-normal" style={{ color: 'var(--text-secondary)' }}>
                    {rangeLabel} · {numDays} days
                  </span>
                )}
              </span>
              <button
                type="button"
                aria-label="Next month"
                onClick={() => goMonth(1)}
                disabled={atLatestMonth}
                className="px-2.5 py-2 transition-colors hover:bg-[var(--bg-hover)] disabled:cursor-default disabled:opacity-35 disabled:hover:bg-transparent"
                style={{ color: 'var(--text-secondary)' }}
              >
                <ChevronRight size={16} />
              </button>
            </div>
            <PreviewButton
              size="md"
              disabled={!filteredRows.length}
              source={() => attendanceGridXlsxBlob(exportSheet())}
              title={`Monthly Attendance — ${monthLabel}`}
              fileName={`Monthly Attendance - ${monthLabel}.xlsx`}
            />
            <Button loading={exporting} disabled={loading || !filteredRows.length} onClick={() => void exportExcel()}>Export Excel</Button>
            {monthStatus === 'OPEN' && (
              <Button variant="primary" disabled={busy || loading || !data.length || isFutureMonth} title={isFutureMonth ? 'A month can only be finalised once it has started' : undefined} onClick={() => { setFinaliseUpTo(isoAt(Math.max(1, elapsedDays))); setFinaliseOpen(true); }}>
                Finalise month
              </Button>
            )}
            {monthStatus === 'FINALIZED' && (
              <Button variant="danger" disabled={busy} onClick={() => void openFreeze()}>
                Freeze month
              </Button>
            )}
            {anyLocked && (
              <Button
                disabled={busy}
                onClick={() => setReopenModalOpen(true)}
                title="Reopens every employee not yet approved or processed in payroll"
              >
                Reopen month
              </Button>
            )}
            {push.ready > 0 && (
              <Button
                variant="primary"
                disabled={busy || loading}
                onClick={() => setPushOpen(true)}
                title="Send the verified employees' attendance to Salary Processing"
              >
                Push to Salary Processing ({push.ready})
              </Button>
            )}
            {push.pushed > 0 && (
              <Button variant={push.ready > 0 ? undefined : 'primary'} onClick={() => router.push(salaryProcessingUrl)} title={`${push.pushed} employee(s) already pushed`}>
                Open Salary Processing
              </Button>
            )}
          </div>
        }
      />

      {!loading && data.length > 0 && (
        <section aria-label="Month summary" className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <KPICard
            label="Employees"
            value={stats.employees}
            tone="info"
            icon={<Users />}
            subtitle={`Active in ${monthAbbr} ${year}`}
            title="Active employees counted in this month's attendance."
          />
          <KPICard
            label="Attendance"
            badge="P"
            value={stats.rate === null ? '—' : stats.rate}
            count={stats.rate ?? undefined}
            format={(n) => `${Math.round(n)}%`}
            tone="success"
            icon={<CircleCheck />}
            subtitle={
              stats.expectedDays
                ? `${stats.presentDays} of ${stats.expectedDays} working days present${isCurrentMonth ? ' so far' : ''}`
                : 'No working days yet'
            }
            wrapFooter
            title="Days present (P and on duty; half day = ½) out of all working days so far — weekly offs and holidays are not counted."
          />
          <KPICard
            label="Paid leave"
            badge="L"
            value={stats.leave}
            suffix="days"
            tone="info"
            icon={<CalendarCheck />}
            subtitle={stats.leave ? `${plural(stats.leaveEmployees, 'employee')} · no salary cut` : 'No paid leave this month'}
            wrapFooter
            title="Approved paid leave (CL, EL, SL, comp-off…). Paid as normal — not deducted."
          />
          <KPICard
            label="Loss of pay"
            badge="LOP"
            value={stats.lop}
            suffix="days"
            tone={stats.lop ? 'danger' : 'success'}
            icon={<CircleX />}
            subtitle={
              stats.lop || stats.lopFuture
                ? `${stats.lop ? `${plural(stats.lopEmployees, 'employee')} · deducted from salary` : 'None so far'}${stats.lopFuture ? ` · +${stats.lopFuture} future days already marked` : ''}`
                : 'No loss of pay'
            }
            wrapFooter
            title="Approved unpaid leave, or a day HR set to Loss of pay: deducted from salary. Days with no punch and no approved leave count as Absent. Counts days up to today only."
            action={stats.lop ? { label: issueFilter === 'lop' ? 'Show all' : 'Show them', onClick: () => setIssueFilter(issueFilter === 'lop' ? '' : 'lop') } : undefined}
          />
          <KPICard
            label="Absent"
            badge="A"
            value={stats.absent}
            suffix="days"
            tone={stats.absent ? 'danger' : 'success'}
            icon={<UserX />}
            subtitle={
              stats.absent || stats.absentFuture
                ? `${stats.absent ? `${plural(stats.absentEmployees, 'employee')} · not paid` : 'None so far'}${stats.absentFuture ? ` · +${stats.absentFuture} future days already marked` : ''}`
                : 'No absences'
            }
            wrapFooter
            title="No punch data and no approved leave. Approve a leave to change it; otherwise the day is not paid. Counts days up to today only."
            action={stats.absent ? { label: issueFilter === 'absent' ? 'Show all' : 'Show them', onClick: () => setIssueFilter(issueFilter === 'absent' ? '' : 'absent') } : undefined}
          />
          <KPICard
            label="Missing punches"
            badge="MP"
            value={stats.mp}
            tone={stats.mp ? 'warning' : 'success'}
            icon={<TriangleAlert />}
            highlight={stats.mp > 0}
            subtitle={stats.mp ? `${plural(stats.mpEmployees, 'employee')} · fix before finalising` : 'None this month'}
            wrapFooter
            title="Only an in or only an out punch was recorded. Correct them — a day with no punches at all counts as Absent."
            action={stats.mp ? { label: issueFilter === 'missing-punch' ? 'Show all' : 'Show them', onClick: () => setIssueFilter(issueFilter === 'missing-punch' ? '' : 'missing-punch') } : undefined}
          />
          <KPICard
            label="Overtime"
            value={stats.ot}
            count={stats.ot}
            format={(n) => `${Math.floor(Math.round(n) / 60)}h ${Math.round(n) % 60}m`}
            tone="accent"
            icon={<Clock />}
            subtitle={stats.ot ? `Approved OT pay · ${plural(stats.otEmployees, 'employee')}` : 'No approved overtime'}
            wrapFooter
            title="Overtime approved for payment. OT still waiting for approval is not counted."
          />
          <KPICard
            label="Verified"
            value={stats.verified}
            tone="success"
            icon={<ShieldCheck />}
            progress={{ max: stats.employees, label: 'employees checked by HR' }}
            title="Employees whose month HR has checked and marked Verified."
          />
        </section>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-[220px] max-w-[320px] flex-1">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--text-muted)' }} aria-hidden />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name or code"
            aria-label="Search employees"
            className="w-full rounded-lg border py-2 pl-9 pr-3 text-sm"
            style={inputStyle}
          />
        </label>
        <div className="w-44">
          <SearchableSelect value={departmentFilter} onChange={(v) => setDepartmentFilter(String(v))} placeholder="All departments" options={[...optionList(departments), { label: 'Not assigned', value: '__none' }]} />
        </div>
        <div className="w-44">
          <SearchableSelect value={designationFilter} onChange={(v) => setDesignationFilter(String(v))} placeholder="All designations" options={optionList(designations)} />
        </div>
        <div className="w-36">
          <SearchableSelect value={typeFilter} onChange={(v) => setTypeFilter(String(v))} placeholder="All types" options={optionList(employeeTypes)} />
        </div>
        <div className="w-48">
          <SearchableSelect value={issueFilter} onChange={(v) => setIssueFilter(String(v))} placeholder="All statuses" options={ISSUE_OPTIONS} />
        </div>
        <div className="w-52">
          <SearchableSelect
            value={verifiedFilter}
            onChange={(v) => setVerifiedFilter(v as typeof verifiedFilter)}
            placeholder="Verified and unverified"
            options={[
              { label: 'Verified', value: 'verified' },
              { label: 'Unverified', value: 'unverified' },
            ]}
          />
        </div>
        {extraFilters.controls}
        {/* Beside the filters (2026-12-01): pick days in the grid below. */}
        <Button
          variant={selectDays ? 'primary' : undefined}
          onClick={() => {
            setSelectDays((v) => !v);
            setDaySel(new Set());
            setSelected(new Set());
            setPop(null);
          }}
          title="Click days to select them, then change their status (Ctrl / Cmd + click also selects). Ticking an employee selects all their working days."
        >
          {selectDays ? 'Done selecting' : 'Select days'}
        </Button>
        <span className="ml-auto text-[13px]" style={{ color: 'var(--text-secondary)' }}>
          {filtering ? (
            <>
              Showing {filteredRows.length} of {rows.length} ·{' '}
              <ResetFiltersButton count={[!!search.trim(), !!departmentFilter, !!designationFilter, !!typeFilter, !!issueFilter, !!verifiedFilter].filter(Boolean).length + extraFilters.activeCount} onClick={clearFilters} />
            </>
          ) : (
            `${rows.length} employees`
          )}
        </span>
      </div>

      <div className="overflow-hidden rounded-2xl border shadow-sm" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
        <div className="flex flex-wrap gap-x-4 gap-y-1.5 border-b px-4 py-2.5 text-xs" style={{ borderColor: 'var(--border-main)', color: 'var(--text-secondary)' }}>
          {LEGEND.map((b) => {
            const v = cellVisual(b);
            return (
              <span key={b} className="inline-flex items-center gap-1.5">
                <span
                  className="inline-grid h-[22px] w-7 place-items-center rounded-[3px] text-[10px] font-semibold"
                  style={{ backgroundColor: v.bg, color: v.fg, boxShadow: v.solid ? `inset 0 -3px 0 ${v.fg}` : undefined }}
                >
                  {b}
                </span>
                {CELL[b].label}
              </span>
            );
          })}
          <span className="inline-flex items-center gap-1.5">
            <span
              className="relative inline-grid h-[22px] w-7 place-items-center rounded-[3px] text-[10px] font-semibold"
              style={{ backgroundColor: cellVisual('LOP').bg, color: cellVisual('LOP').fg, outline: `1.5px dashed ${cellVisual('LOP').fg}`, outlineOffset: -3 }}
            >
              LOP
              <SandwichBadge color={cellVisual('LOP').fg} small />
            </span>
            {SANDWICH_LABEL}
          </span>
          {FLAG_LEGEND.map(({ corner, flag, on }) => (
            <span key={flag} className="inline-flex items-center gap-1.5">
              <span
                className="relative inline-grid h-[22px] w-7 place-items-center overflow-hidden rounded-[3px] text-[10px] font-semibold"
                style={{ backgroundColor: cellVisual(on).bg, color: cellVisual(on).fg }}
              >
                {on}
                <CornerFlag corner={corner} color={FLAG[flag].color} />
              </span>
              {FLAG[flag].label}
            </span>
          ))}
          {(['pending', 'approved', 'rejected'] as LiveOdState[]).map((st) => (
            <span key={`od-${st}`} className="inline-flex items-center gap-1.5">
              <span
                className="relative inline-grid h-[22px] w-7 place-items-center overflow-hidden rounded-[3px] text-[10px] font-semibold"
                style={{ backgroundColor: cellVisual('P').bg, color: cellVisual('P').fg }}
              >
                P
                <CornerFlag corner="tr" color={liveOdCornerColor(st)} />
              </span>
              {st === 'pending' ? 'OD pending' : st === 'approved' ? 'OD approved' : 'OD rejected'}
            </span>
          ))}
        </div>

        <div ref={gridRef} className="max-h-[calc(100vh-150px)] overflow-auto">
          <table className="min-w-full border-separate border-spacing-0 text-xs">
            <thead>
              <tr>
                <th className="border-b border-r px-3 text-left font-medium" style={{ ...stickyEmp, ...headCell, top: 0, zIndex: 5 }}>
                  <span className="flex items-center gap-2.5">
                    <Checkbox
                      checked={allVisibleSelected}
                      indeterminate={someVisibleSelected}
                      onChange={toggleAll}
                      disabled={locked || !filteredRows.length}
                      aria-label="Select all"
                    />
                    Employee
                  </span>
                </th>
                {dayList.map((d) => {
                  const isToday = isCurrentMonth && d === todayPos;
                  return (
                    <th
                      key={d}
                      className="border-b border-r px-0 py-1 text-center font-medium leading-tight"
                      style={{
                        ...headCell,
                        position: 'sticky',
                        top: 0,
                        zIndex: 3,
                        minWidth: DAY_W,
                        width: DAY_W,
                        color: isSunday(d) ? 'var(--text-muted)' : 'var(--text-secondary)',
                        boxShadow: isToday ? 'inset 0 -2px 0 var(--primary)' : undefined,
                      }}
                    >
                      <b className="block text-[13px] font-medium" style={{ color: isToday ? 'var(--primary)' : isSunday(d) ? 'var(--text-muted)' : 'var(--text-primary)' }}>
                        {Number(isoAt(d).slice(8, 10))}
                      </b>
                      {!isCalendarMonth && (d === 1 || isoAt(d).endsWith('-01')) ? MONTHS[Number(isoAt(d).slice(5, 7)) - 1].slice(0, 3) : WEEKDAY_LETTER[weekdayOf(isoAt(d))]}
                    </th>
                  );
                })}
                {totalCols.map((c, i) => (
                  <th
                    key={c.key}
                    className="border-b px-2 text-right font-medium"
                    style={{ ...headCell, ...totalCellBase(i), top: 0, zIndex: 4, ...(pinTotals ? {} : { right: "auto", boxShadow: undefined }) }}
                  >
                    {i === 0 && totalsToggle}
                    {c.label}
                  </th>
                ))}
                <th className="border-b border-l px-3 text-left font-medium" style={{ ...headCell, position: "sticky", top: 0, zIndex: 4, minWidth: VER_W, width: VER_W, right: pinVerification ? 0 : "auto", boxShadow: totalsHidden && pinVerification ? PIN_SHADOW : undefined, ...(totalsHidden ? { paddingLeft: FOLD_W + 10 } : {}) }}>
                  {totalsHidden && totalsToggle}
                  Verification
                </th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={gridColSpan} className="px-4 py-10 text-center" style={{ color: 'var(--text-secondary)' }}>
                    Loading…
                  </td>
                </tr>
              ) : data.length === 0 ? (
                <tr>
                  <td colSpan={gridColSpan}>
                    <EmptyState title={`No attendance data for ${monthLabel}`} description="Nothing has been recorded yet for this period." />
                  </td>
                </tr>
              ) : filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={gridColSpan}>
                    <EmptyState title="No employees match these filters" description="Try a different search or clear the filters." />
                  </td>
                </tr>
              ) : (
                filteredRows.map(({ emp, byDay, t, flag }) => {
                  const isSel = selected.has(emp.employeeId);
                  const rowBg: CSSProperties = isSel
                    ? { backgroundColor: 'var(--bg-card)', backgroundImage: 'linear-gradient(color-mix(in srgb, var(--primary) 8%, transparent), color-mix(in srgb, var(--primary) 8%, transparent))' }
                    : { backgroundColor: 'var(--bg-card)' };
                  const verified = !!emp.summary?.verifiedAt;
                  return (
                    <tr key={emp.employeeId} className="group">
                      <td className="border-b border-r px-3 py-2 group-hover:!bg-[var(--bg-hover)]" style={{ ...stickyEmp, zIndex: 2, ...rowBg, borderColor: 'var(--border-main)' }}>
                        <div className="flex items-center gap-2.5">
                          <Checkbox checked={isSel} onChange={() => toggleOne(emp.employeeId)} disabled={locked} aria-label={`Select ${emp.name}`} />
                          <PersonPhoto employeeId={emp.employeeId} employeeCode={emp.employeeCode} name={emp.name} size={30}>
                            <span
                              className="grid h-[30px] w-[30px] flex-none place-items-center rounded-full text-[11px] font-semibold"
                              style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}
                              aria-hidden
                            >
                              {initials(emp.name)}
                            </span>
                          </PersonPhoto>
                          <div className="min-w-0">
                            <Link
                              href={`/workforce/attendance/overview?employeeId=${emp.employeeId}&year=${year}&month=${month}`}
                              title={`${emp.name} — open day-by-day overview`}
                              className="block max-w-[170px] truncate text-[13px] font-medium capitalize hover:underline"
                              style={{ color: 'var(--text-primary)' }}
                            >
                              {emp.name.toLowerCase()}
                            </Link>
                            <span className="block max-w-[170px] truncate text-xs" style={{ color: 'var(--text-muted)' }}>
                              {empId(emp)}
                              {emp.department ? ` · ${emp.department}` : ''}
                            </span>
                            {flag && (
                              <span className="block text-[11.5px]" style={{ color: 'var(--color-warning)' }}>
                                {flag}
                              </span>
                            )}
                          </div>
                        </div>
                      </td>
                      {dayList.map((d) => {
                        const rec = byDay.get(d);
                        const { code, inFlag, outFlag, sandwich } = cellOf(emp, rec, d);
                        const odState = dayOdState(liveOds.get(`${emp.employeeId}|${isoAt(d)}`));
                        const live = !!rec && isCurrentMonth && d === todayPos && !!rec.inTime && !rec.outTime;
                        const v = cellVisual(code);
                        const ot = rec ? otMinutes(rec) : 0;
                        // Days still to come, and days outside employment, stay empty.
                        const blank = !rec && !code && !(isCurrentMonth && d === todayPos);
                        return (
                          <td key={d} className="border-b border-r p-0" style={{ borderColor: 'var(--border-main)', minWidth: DAY_W, width: DAY_W }}>
                            {blank ? (
                              <span className="block h-10" />
                            ) : (
                              <button
                                type="button"
                                data-daycell
                                onClick={(e) =>
                                  pickingDays || e.ctrlKey || e.metaKey ? toggleDay(emp.employeeId, d) : openPop(emp.employeeId, d, e.currentTarget)
                                }
                                aria-pressed={daySel.has(`${emp.employeeId}|${d}`) || undefined}
                                aria-label={`${dayMonth(isoAt(d))}: ${live ? 'At work' : code ? CELL[code].label : 'No record yet'}${sandwich ? `, ${SANDWICH_LABEL}` : ''}${inFlag ? `, ${FLAG[inFlag].label}` : ''}${outFlag ? `, ${FLAG[outFlag].label}${outFlag === 'ot' ? ` ${hm(ot)}` : ''}` : ''}`}
                                className="relative grid h-10 w-full place-items-center text-[11px] font-semibold tracking-wide transition-[filter,box-shadow] hover:saturate-150"
                                style={{
                                  // Own layer at 0 so a cell never paints over the pinned columns (z 2+).
                                  zIndex: 0,
                                  backgroundColor: live ? 'transparent' : v.bg,
                                  color: v.fg,
                                  fontWeight: v.solid ? 700 : !rec ? 400 : 600,
                                  boxShadow: daySel.has(`${emp.employeeId}|${d}`)
                                    ? 'inset 0 0 0 2.5px var(--text-primary)'
                                    : live
                                    ? `inset 0 0 0 1.5px ${v.fg}`
                                    : v.solid
                                      ? `inset 0 -3px 0 ${v.fg}`
                                      : pop?.empId === emp.employeeId && pop.day === d
                                        ? `inset 0 0 0 1.5px ${v.fg}`
                                        : undefined,
                                  ...(sandwich ? { outline: `1.5px dashed ${v.fg}`, outlineOffset: -4 } : {}),
                                }}
                              >
                                {code || '·'}
                                {sandwich && <SandwichBadge color={v.fg} />}
                                {inFlag && <CornerFlag corner="tl" color={FLAG[inFlag].color} />}
                                {outFlag && <CornerFlag corner="br" color={FLAG[outFlag].color} />}
                                {odState && <CornerFlag corner="tr" color={liveOdCornerColor(odState)} />}
                              </button>
                            )}
                          </td>
                        );
                      })}
                      {totalCols.map((c, i) => {
                        const raw = c.key === 'bal' ? emp.leaveBalance?.total ?? 0 : t[c.key];
                        const shown = c.key === 'bal' ? (emp.leaveBalance ? raw : '—') : HOUR_COLS.has(c.key) ? (raw ? hm(raw) : 0) : raw;
                        const alarm = raw > 0 && (c.key === 'absent' || c.key === 'lop' || c.key === 'mp' || c.key === 'lom');
                        return (
                          <td
                            key={c.key}
                            title={c.key === 'bal' ? emp.leaveBalance?.text : undefined}
                            className="border-b px-2 text-right text-[13px] font-medium tabular-nums group-hover:!bg-[var(--bg-hover)]"
                            style={{ ...totalCell(i), zIndex: pinTotals ? 2 : undefined, ...rowBg, borderColor: 'var(--border-main)', color: raw ? (alarm ? 'var(--color-danger)' : 'var(--text-primary)') : 'var(--text-muted)', fontWeight: raw ? 500 : 400 }}
                          >
                            {shown}
                            {c.key === 'mp' && Number(emp.summary?.mispunchDeductionDays ?? 0) > 0 && (
                              <span className="block text-[10px] font-normal" style={{ color: 'var(--color-danger)' }} title="Salary days deducted for missing punches left open (Masters > Mis-Punch Policy)">
                                −{Number(emp.summary!.mispunchDeductionDays)} d
                              </span>
                            )}
                          </td>
                        );
                      })}
                      <td className="border-b border-l px-3 group-hover:!bg-[var(--bg-hover)]" style={{ ...rowBg, ...verCell, zIndex: pinVerification ? 2 : undefined, borderColor: "var(--border-main)" }}>
                        <button
                          type="button"
                          onClick={() => toggleEmployeeVerified(emp)}
                          // Verifying stays open on a frozen month, so a late employee can still be verified and pushed;
                          // once pushed to Salary Processing it is fixed.
                          disabled={(locked && emp.summary?.status !== 'FROZEN') || !emp.summary || verifyingId === emp.employeeId}
                          title={
                            emp.summary?.status === 'READY_FOR_PAYROLL'
                              ? 'Pushed to Salary Processing'
                              : !emp.summary
                              ? 'No monthly summary yet — finalise the month first'
                              : verified
                                ? `Verified by ${emp.summary?.verifiedByName ?? 'unknown'}, ${new Date(emp.summary!.verifiedAt!).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })} — click to unverify`
                                : 'Mark as verified'
                          }
                          className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[12.5px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                          style={
                            verified
                              ? { borderColor: 'color-mix(in srgb, var(--color-success) 45%, transparent)', backgroundColor: 'var(--color-success-bg)', color: 'var(--color-success)' }
                              : { borderColor: 'color-mix(in srgb, var(--primary) 45%, var(--border-main))', color: 'var(--primary)' }
                          }
                        >
                          {verified && <Check size={12} strokeWidth={3} aria-hidden />}
                          {verified ? 'Verified' : 'Verify'}
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {pop && popRow && (
        <div
          ref={popRef}
          role="dialog"
          aria-label="Day details"
          className="fixed z-50 w-[260px] rounded-xl border p-4 text-[13px] shadow-xl"
          style={{
            left: pop.left,
            top: pop.top,
            transform: pop.above ? 'translateY(-100%)' : undefined,
            borderColor: 'var(--border-main)',
            backgroundColor: 'var(--bg-card)',
            color: 'var(--text-primary)',
          }}
        >
          <h3 className="text-sm font-semibold capitalize">{popRow.emp.name.toLowerCase()}</h3>
          <p className="mb-2.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
            {new Date(`${isoAt(pop.day)}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })}
          </p>
          <PopBody rec={popRec} cell={cellOf(popRow.emp, popRec, pop.day)} live={!!popRec && isCurrentMonth && pop.day === todayPos && !!popRec.inTime && !popRec.outTime} />
          {(() => {
            const ods = liveOds.get(`${popRow.emp.employeeId}|${isoAt(pop.day)}`);
            return ods?.length ? <div className="mb-3"><LiveOdLines ods={ods} /></div> : null;
          })()}
          <Link
            href={`/workforce/attendance/daily?date=${isoAt(pop.day)}&employeeId=${popRow.emp.employeeId}`}
            className="inline-flex rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
            style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}
          >
            Edit this day
          </Link>
        </div>
      )}

      {daySel.size > 0 && !locked && (
        // Any status for the selected days: Present / Half day / On duty take the
        // shift timing, Leave asks for the leave type and deducts the balance.
        <BulkStatusBar
          targets={[...daySel].map((k) => {
            const [employeeId, day] = k.split('|').map(Number);
            return { employeeId, date: isoAt(day) };
          })}
          onApplied={() => {
            setDaySel(new Set());
            setSelected(new Set());
            fetchData();
          }}
          onClear={() => {
            setDaySel(new Set());
            setSelected(new Set());
          }}
        >
          {selectedRows.length > 0 && (
            <>
              <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                · {selectedRows.length} employee{selectedRows.length === 1 ? '' : 's'} (click a day to untick it)
              </span>
              <Button size="sm" disabled={busy || !verifiable.length} onClick={() => bulkVerify(true)}>
                Verify
              </Button>
              <Button size="sm" disabled={busy || !verifiable.length} onClick={() => bulkVerify(false)}>
                Unverify
              </Button>
            </>
          )}
        </BulkStatusBar>
      )}

      <BulkUploadModal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        title="Bulk upload attendance"
        subtitle={`${monthLabel} · ${filteredRows.length} employee${filteredRows.length === 1 ? '' : 's'}`}
        getTemplateRows={uploadTemplateRows}
        fileName={`attendance-${year}-${String(month).padStart(2, '0')}`}
        onDone={fetchData}
        muster={{ year, month, dates, getRows: () => musterTemplateRows(), getSaved: () => musterTemplateRows(rows) }}
      />

      {selected.size > 0 && daySel.size === 0 && (!locked || monthStatus === 'FROZEN') && (
        <div
          role="region"
          aria-label="Bulk actions"
          className="fixed bottom-5 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-xl border py-2 pl-4 pr-2 shadow-xl"
          style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}
        >
          <span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
            {selectedRows.length} selected
          </span>
          <Button variant="primary" size="sm" disabled={busy || !verifiable.length} onClick={() => bulkVerify(true)}>
            Verify
          </Button>
          <Button size="sm" disabled={busy || !verifiable.length} onClick={() => bulkVerify(false)}>
            Unverify
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>
            Clear
          </Button>
        </div>
      )}

      <OverlayModal
        open={finaliseOpen}
        onClose={() => !busy && setFinaliseOpen(false)}
        title={`Finalise ${monthLabel}`}
        subtitle="Finalised attendance is used for payroll. Freeze it afterwards to lock it."
        size="md"
      >
        <div className="space-y-4 pb-4">
          <ul className="space-y-2.5">
            {checks.map((c) => (
              <li key={c.text} className="flex gap-2.5 text-sm" style={{ color: 'var(--text-primary)' }}>
                <span
                  className="grid h-5 w-5 flex-none place-items-center rounded-full"
                  style={{ backgroundColor: c.ok ? 'var(--color-success)' : 'var(--color-warning)', color: 'var(--bg-card)' }}
                  aria-hidden
                >
                  {c.ok ? <Check size={12} strokeWidth={3} /> : <TriangleAlert size={11} strokeWidth={3} />}
                </span>
                {c.text}
              </li>
            ))}
          </ul>
          <p className="text-xs italic" style={{ color: 'var(--text-secondary)' }}>
            Day counts are an estimate; finalise uses each employee&apos;s own weekly off (Department Weekly Off) and joining date.
          </p>
          <div className="rounded-lg border p-3" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
            <label className="block text-sm font-medium" style={{ color: 'var(--text-primary)' }} htmlFor="finalise-up-to">
              Attendance up to
            </label>
            <div className="mt-1.5 max-w-[220px]">
              <DateInput
                id="finalise-up-to"
                value={finaliseUpTo}
                min={isoAt(1)}
                max={isoAt(Math.max(1, elapsedDays))}
                onChange={(e) => setFinaliseUpTo(e.target.value)}
              />
            </div>
            <p className="mt-1.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
              Present, absent, LOP, leave, weekly off and holiday are counted up to this date. Later days are left empty. Those already over when the month is frozen become LOP; days still to come are paid.
            </p>
          </div>
          <div className="flex justify-end gap-2">
            <Button onClick={() => setFinaliseOpen(false)} disabled={busy}>Cancel</Button>
            <Button
              variant="primary"
              loading={busy}
              disabled={busy || !finaliseUpTo}
              onClick={async () => {
                await runAction('/api/workforce/attendance/monthly/finalize', { year, month, upTo: finaliseUpTo }, 'Finalised');
                setFinaliseOpen(false);
                setSelected(new Set());
              }}
            >
              {allClear ? 'Finalise month' : 'Finalise anyway'}
            </Button>
          </div>
        </div>
      </OverlayModal>

      <ConfirmDialog
        isOpen={pushOpen}
        title={`Push ${monthLabel} to Salary Processing`}
        tone="primary"
        confirmLabel={busy ? 'Pushing…' : `Push ${push.ready} verified`}
        onClose={() => { if (!busy) setPushOpen(false); }}
        onConfirm={() => void pushToPayroll()}
        message={
          <div className="space-y-2 text-sm" style={{ color: 'var(--text-primary)' }}>
            <p>
              <strong>{push.ready}</strong> verified employee{push.ready === 1 ? '' : 's'} will go to Salary Processing, and payroll for {monthLabel} is calculated from their attendance.
            </p>
            {push.notVerified > 0 && (
              <p style={{ color: 'var(--color-warning)' }}>
                {push.notVerified} employee{push.notVerified === 1 ? ' is' : 's are'} not verified and will be left out (held in payroll). Verify them later and push again.
              </p>
            )}
            <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>Salary Processing opens next.</p>
          </div>
        }
      />
      <ConfirmDialog
        isOpen={!!freezePreview}
        title={`Freeze ${monthLabel}`}
        confirmLabel={busy ? 'Freezing…' : 'Freeze month'}
        onClose={() => { if (!busy) setFreezePreview(null); }}
        onConfirm={() => {
          if (busy) return;
          void runAction('/api/workforce/attendance/monthly/freeze', { year, month }, 'Frozen').then(() => setFreezePreview(null));
        }}
        message={
          freezePreview && (
            <div className="space-y-2 text-sm" style={{ color: 'var(--text-primary)' }}>
              <p>
                Attendance of <strong>{freezePreview.freezing}</strong> employee{freezePreview.freezing === 1 ? '' : 's'} will be locked.
              </p>
              {freezePreview.lopDays > 0 ? (
                <>
                  <p style={{ color: 'var(--color-warning)' }}>
                    <strong>{freezePreview.lopDays}</strong> past working day{freezePreview.lopDays === 1 ? '' : 's'} with no record will become LOP and not be paid:
                  </p>
                  <ul className="max-h-48 space-y-1 overflow-y-auto rounded-lg border p-2 text-xs" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
                    {freezePreview.employees.map((e) => (
                      <li key={e.employeeId}>
                        <span className="font-medium">{e.empId} · {e.name}</span>
                        <span style={{ color: 'var(--text-secondary)' }}> — {e.dates.length} day{e.dates.length === 1 ? '' : 's'}: {e.dates.map(dayMonth).join(', ')}</span>
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <p style={{ color: 'var(--text-secondary)' }}>Every past working day has a record.</p>
              )}
              <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>Days before joining or after exit are not paid.</p>
            </div>
          )
        }
      />
      <FormModal
        title={`Reopen ${monthLabel}`}
        fields={reopenFields}
        initialValues={{}}
        isOpen={reopenModalOpen}
        onClose={() => setReopenModalOpen(false)}
        onSubmit={async (values) => {
          await runAction('/api/workforce/attendance/monthly/reopen', { year, month, reason: values.reason }, 'Reopened');
        }}
        submitLabel="Reopen"
      />
    </div>
  );
}

const headCell: CSSProperties = { backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-main)', color: 'var(--text-secondary)', height: 46 };

/** Edge shadow on the first pinned right-hand column. */
const PIN_SHADOW = '-8px 0 10px -8px rgba(0,0,0,.25)';

function totalCellBase(i: number): CSSProperties {
  const w = i === 0 ? TOT_W + FOLD_W : TOT_W;
  return {
    position: 'sticky',
    right: totalRight(i),
    minWidth: w,
    maxWidth: w,
    width: w,
    whiteSpace: 'nowrap',
    ...(i === 0 ? { borderLeft: '1px solid var(--border-main)', boxShadow: PIN_SHADOW } : {}),
  };
}

/** Worst state of a day's live ODs: any pending shows pending, else approved, else rejected. */
function dayOdState(ods: LiveOdRow[] | undefined): LiveOdState | null {
  if (!ods?.length) return null;
  const states = ods.map((o) => liveOdState(o.status));
  if (states.includes('pending')) return 'pending';
  if (states.includes('approved')) return 'approved';
  return 'rejected';
}

function CornerFlag({ corner, color }: { corner: 'tl' | 'br' | 'tr'; color: string }) {
  const side = `11px solid ${color}`;
  return (
    <i
      className={`absolute h-0 w-0 ${corner === 'tl' ? 'left-0 top-0' : corner === 'tr' ? 'right-0 top-0' : 'bottom-0 right-0'}`}
      style={corner === 'tl' ? { borderTop: side, borderRight: '11px solid transparent' } : corner === 'tr' ? { borderTop: side, borderLeft: '11px solid transparent' } : { borderBottom: side, borderLeft: '11px solid transparent' }}
      aria-hidden
    />
  );
}

/** The "S" tag on a sandwiched off day (top-right, clear of the corner flags). */
function SandwichBadge({ color, small }: { color: string; small?: boolean }) {
  return (
    <span
      className={`absolute right-0.5 top-0.5 grid place-items-center rounded-[3px] font-bold leading-none text-white ${small ? 'h-2.5 w-2.5 text-[7px]' : 'h-3 w-3 text-[8px]'}`}
      style={{ backgroundColor: color }}
      aria-hidden
    >
      S
    </span>
  );
}

function PopBody({ rec, cell, live }: { rec: DayRecord | undefined; cell: { code: GridCode; inFlag: InFlag; outFlag: OutFlag; sandwich?: boolean; absenceSandwich?: boolean }; live: boolean }) {
  if (cell.absenceSandwich) {
    const fg = CELL.LOP.color;
    return (
      <>
        <div className="mb-2 inline-flex items-center gap-1.5 font-semibold" style={{ color: fg }}>
          <span className="h-2 w-2 rounded-full" style={{ backgroundColor: fg }} aria-hidden />
          {CELL.LOP.label}
        </div>
        <p className="mb-3 text-xs" style={{ color: 'var(--text-secondary)' }}>
          {SANDWICH_LABEL}: this week off / holiday sits between absent or loss-of-pay days, so the sandwich rule counts it as loss of pay.
        </p>
      </>
    );
  }
  if (!rec) {
    const msg =
      cell.code === 'WO'
        ? 'Week off.'
        : cell.code === 'H'
          ? 'Holiday.'
          : cell.code === 'A'
            ? 'Absent: no punches or approved leave for this day. Not paid once the month is finalised.'
            : 'No punches for this day.';
    return <p className="mb-3" style={{ color: 'var(--text-secondary)' }}>{msg}</p>;
  }
  const fg = cell.code ? CELL[cell.code].color : 'var(--text-muted)';
  const flags = [cell.inFlag, cell.outFlag].filter((f): f is NonNullable<typeof f> => f !== null);
  const ot = otMinutes(rec);
  const hasPunch = !!(rec.inTime || rec.outTime);
  return (
    <>
      <div className="mb-2 inline-flex items-center gap-1.5 font-semibold" style={{ color: fg }}>
        <span className="h-2 w-2 rounded-full" style={{ backgroundColor: fg }} aria-hidden />
        {live ? 'At work' : cell.code ? CELL[cell.code].label : 'No record'}
      </div>
      {cell.sandwich && (
        <p className="mb-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
          {SANDWICH_LABEL}: this week off / holiday sits between two leave days, so the sandwich rule counts it as{' '}
          {cell.code === 'LOP' ? 'loss of pay' : 'leave'}
          {rec.leaveApplicationId ? ` (leave #${rec.leaveApplicationId})` : ''}.
        </p>
      )}
      {flags.length > 0 && (
        <p className="mb-2 flex flex-wrap gap-x-3 gap-y-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
          {flags.map((f) => (
            <span key={f} className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2" style={{ backgroundColor: FLAG[f].color }} aria-hidden />
              {FLAG[f].label}
            </span>
          ))}
        </p>
      )}
      {hasPunch ? (
        <dl className="mb-3 grid grid-cols-[auto_1fr] gap-x-3.5 gap-y-1">
          <Row k="In" v={formatTime(rec.inTime)} />
          <Row
            k="Out"
            v={rec.outTime ? formatTime(rec.outTime) : live ? 'At work' : <span style={{ color: 'var(--color-warning)' }}>Missing</span>}
          />
          <Row k="Late" v={`${rec.lateMinutes}m`} />
          <Row k="Early out" v={`${rec.earlyOutMinutes}m`} />
          <Row k="Overtime" v={ot ? `${hm(ot)} hrs${rec.otMinutesApproved !== null ? '' : ' (not approved)'}` : '0'} />
          {sourceLabel(rec.source) && <Row k="Source" v={sourceLabel(rec.source)} />}
        </dl>
      ) : (
        <p className="mb-3" style={{ color: 'var(--text-secondary)' }}>No punches recorded.</p>
      )}
      {rec.remarks && (
        <p className="mb-3 text-xs" style={{ color: 'var(--text-secondary)' }}>
          {rec.remarks}
        </p>
      )}
    </>
  );
}

function Row({ k, v }: { k: string; v: ReactNode }) {
  return (
    <>
      <dt style={{ color: 'var(--text-secondary)' }}>{k}</dt>
      <dd className="text-right font-medium">{v}</dd>
    </>
  );
}
