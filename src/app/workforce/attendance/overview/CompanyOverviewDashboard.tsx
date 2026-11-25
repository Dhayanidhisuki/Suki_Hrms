'use client';

/**
 * Company-wide landing view for Attendance Overview — shown while the page's
 * Company-wide / Individual toggle is on Company-wide (no employee selected).
 *
 * Stitch-redesign layout:
 *   1. Headline KPI row (workforce / present / absent / LOP) with a smaller
 *      operational row underneath (early departures, OT days, approved leave)
 *      and a methodology footnote strip.
 *   2. Attendance Rate Trend — trailing-12-month line with a "Go-Live"
 *      divider: months before the HRMS went live render as a flat muted
 *      dashed segment instead of a misleading 0% line. 6M / 12M window
 *      toggle in the header.
 *   3. Attendance Composition — stacked Present / Absent / LOP / Leave bars
 *      with an explicit colour legend in the header.
 *   4. Annual Attendance Health — dark band of trailing-12-month totals with
 *      YoY deltas (the same company endpoint re-queried for the window a
 *      year earlier; "—" when there is no prior-year baseline).
 *   5. Department & Employee Attendance Breakdown — searchable, sortable,
 *      paginated per-employee table that drills into the individual view.
 *
 * Data: /api/workforce/attendance/overview/company (aggregate month counts),
 * /api/workforce/attendance/monthly (per-employee day rows — the table and
 * the OT / early-out secondary KPIs), /api/masters/shift-masters (shift
 * labels). dayStatus() classifies days the same way Monthly Attendance and
 * the company endpoint do, so all three panels can never drift apart.
 */

import { usePersistedState } from '@/hooks/usePersistedState';
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import Link from 'next/link';
import { AnimatedCountUp } from '@/components/ui/AnimatedCountUp';
import {
  AlertTriangle,
  BarChart3,
  Briefcase,
  CalendarDays,
  CircleCheck,
  CircleX,
  Clock,
  Info,
  Search,
  TrendingDown,
  TrendingUp,
  Users,
} from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ReportStackedBarChart, StatusBadge, StatusFilterTabs, TablePager, toneColors, tooltipStyle, useAccent, type BadgeTone } from '@/components/ui';
import { dayStatus, type DayStatusBucket } from '@/lib/attendanceDayStatus';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { empId } from '@/lib/employeeId';

interface MonthPoint {
  year: number;
  month: number;
  label: string;
  counts: Record<DayStatusBucket, number>;
  /** Worked days with overlapping OT / early-out sub-counts (absent on older responses). */
  worked?: { presentDays: number; otDays: number; earlyOutDays: number };
}

interface CompanyOverviewResponse {
  year: number;
  month: number;
  totalActiveEmployees: number;
  selectedMonth: MonthPoint;
  trend: MonthPoint[];
}

/** Day fields the breakdown table reads off /api/workforce/attendance/monthly. */
interface GridDay {
  status: string;
  workingMinutes: number;
  earlyOutMinutes: number;
  otMinutesCalculated: number;
  otMinutesApproved: number | null;
  shiftMasterId: number | null;
  // Whole DailyAttendance rows come back from the monthly API; read for the Exceptions filter.
  lateMinutes?: number;
  lomMinutes?: number;
}

interface EmployeeMonthRow {
  employeeId: number;
  employeeCode: string;
  oldEmployeeCode: string | null;
  name: string;
  department: string | null;
  designation: string | null;
  days: GridDay[];
}

interface ShiftLite {
  id: number;
  name: string;
  startTime: string;
  endTime: string;
}

/** The employee list the page already fetches for its picker — reused here for join-date and shift-assignment metadata the monthly grid doesn't carry. */
export interface CompanyEmployeeMeta {
  id: number;
  jobInfos?: { joinDate: string | null; shiftMasterId: number | null; shiftAssignmentType: string | null }[] | null;
}

/** Every worked day — the present, overtime and early-out buckets together. */
function workedDays(p: MonthPoint): number {
  return p.worked?.presentDays ?? p.counts.present + p.counts.overtime + p.counts['early-out'];
}

/**
 * Share of "attendance opportunities" (every day minus weekly-off/holiday)
 * that came in worked-like — present, overtime, early-out, or half-day.
 * Same exclusion convention the main company Dashboard's own attendance
 * trend uses, for a consistent app-wide reading of "rate".
 */
function attendanceRate(counts: Record<DayStatusBucket, number>): number {
  const workedLike = counts.present + counts.overtime + counts['early-out'] + counts['half-day'];
  const total = Object.values(counts).reduce((sum, v) => sum + v, 0);
  const opportunities = total - counts['weekly-off'] - counts.holiday - counts.none;
  return opportunities > 0 ? Math.round((workedLike / opportunities) * 1000) / 10 : 0;
}

function opportunities(counts: Record<DayStatusBucket, number>): number {
  const total = Object.values(counts).reduce((sum, v) => sum + v, 0);
  return total - counts['weekly-off'] - counts.holiday - counts.none;
}

function workedLikeDays(counts: Record<DayStatusBucket, number>): number {
  return counts.present + counts.overtime + counts['early-out'] + counts['half-day'];
}

const TICK = { fill: 'var(--text-muted)', fontSize: 11 };

interface ChartCardProps {
  title: string;
  subtitle: string;
  action?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}

/** Same chrome as ReportChartCard plus a footer strip, for the two chart cards here whose headers/footers are part of the Stitch layout. */
function ChartCard({ title, subtitle, action, footer, children }: ChartCardProps) {
  return (
    <article className="card flex flex-col p-5">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b pb-3" style={{ borderColor: 'var(--border-main)' }}>
        <div>
          <h2 className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>{title}</h2>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{subtitle}</p>
        </div>
        {action}
      </div>
      {/* Inline height like ReportChartCard — a class utility on this
          auto-height flex child can resolve to 0 and the chart renders
          nothing at all. A definite height is not optional here. */}
      <div className="mt-4 w-full shrink-0" style={{ height: 256 }}>{children}</div>
      {footer && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t pt-2 text-[11px]" style={{ borderColor: 'var(--border-main)', color: 'var(--text-muted)' }}>
          {footer}
        </div>
      )}
    </article>
  );
}

/** Large headline KPI — big number, icon chip, top accent bar, footer stat + status chip. */
function HeadlineKpi({
  label,
  value,
  icon,
  tone,
  stat,
  chip,
}: {
  label: string;
  value: ReactNode;
  icon: ReactNode;
  /** Accent colour pair; 'neutral'-ish info used when the card carries no health signal. */
  tone: BadgeTone;
  stat: ReactNode;
  chip?: ReactNode;
}) {
  const t = toneColors(tone);
  // Same card as the shared KPICard: tone wash fading to the card colour, a
  // tinted corner tab behind a white icon chip. A card with no health signal
  // takes the theme accent.
  const accent = tone === 'neutral' ? 'var(--primary)' : t.fg;
  return (
    <article
      className="relative flex flex-col justify-between overflow-hidden rounded-2xl border p-5 transition-all duration-200 hover:-translate-y-0.5"
      style={{
        background: `linear-gradient(135deg, color-mix(in srgb, ${accent} 11%, var(--bg-card)) 0%, var(--bg-card) 88%)`,
        borderColor: `color-mix(in srgb, ${accent} 14%, var(--border-main))`,
        boxShadow: `0 6px 18px -8px color-mix(in srgb, ${accent} 38%, transparent), 0 1px 2px rgba(16,24,40,0.05)`,
      }}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute right-0 top-0 h-[52px] w-[78px] rounded-bl-[28px]"
        style={{ backgroundColor: `color-mix(in srgb, ${accent} 9%, transparent)` }}
      />
      <div className="relative flex items-start justify-between gap-3">
        <p className="pt-1 text-[13px] font-medium leading-tight" style={{ color: 'var(--text-secondary)' }}>
          {label}
        </p>
        <div
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl [&_svg]:h-5 [&_svg]:w-5"
          style={{ backgroundColor: 'var(--bg-card)', color: accent, boxShadow: '0 2px 8px -2px rgba(16,24,40,0.14)' }}
        >
          {icon}
        </div>
      </div>
      <h3 className="relative mt-2 text-[26px] font-bold leading-none tracking-tight tabular-nums" style={{ color: 'var(--text-primary)' }}>
        {typeof value === 'number' ? <AnimatedCountUp value={value} /> : value}
      </h3>
      <div className="relative mt-4 flex items-center justify-between gap-2 border-t pt-3 text-xs" style={{ borderColor: 'color-mix(in srgb, var(--border-main) 70%, transparent)' }}>
        <span className="truncate" style={{ color: 'var(--text-secondary)' }}>{stat}</span>
        {chip}
      </div>
    </article>
  );
}

/** Small operational KPI — icon, label + context line on the left, number on the right. */
function CompactKpi({ label, sub, value, icon, tone }: { label: string; sub: string; value: ReactNode; icon: ReactNode; tone: BadgeTone }) {
  const t = toneColors(tone);
  const accent = tone === 'neutral' ? 'var(--primary)' : t.fg;
  return (
    <div
      className="relative flex items-center justify-between overflow-hidden rounded-2xl border px-4 py-3 transition-all duration-200 hover:-translate-y-0.5"
      style={{
        background: `linear-gradient(135deg, color-mix(in srgb, ${accent} 9%, var(--bg-card)) 0%, var(--bg-card) 85%)`,
        borderColor: `color-mix(in srgb, ${accent} 14%, var(--border-main))`,
        boxShadow: `0 6px 18px -10px color-mix(in srgb, ${accent} 34%, transparent), 0 1px 2px rgba(16,24,40,0.05)`,
      }}
    >
      <div className="relative flex min-w-0 items-center gap-3">
        <div
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl [&_svg]:h-[18px] [&_svg]:w-[18px]"
          style={{ backgroundColor: 'var(--bg-card)', color: accent, boxShadow: '0 2px 8px -2px rgba(16,24,40,0.14)' }}
        >
          {icon}
        </div>
        <div className="min-w-0">
          <div className="truncate text-[13px] font-medium" style={{ color: 'var(--text-secondary)' }}>{label}</div>
          <div className="truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>{sub}</div>
        </div>
      </div>
      <div className="relative text-xl font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>
        {typeof value === 'number' ? <AnimatedCountUp value={value} /> : value}
      </div>
    </div>
  );
}

interface TrendChartPoint {
  label: string;
  /** Attendance rate for months with records; null pre go-live. */
  rate: number | null;
  /** Flat 0 line drawn through pre-go-live months (and up to the go-live tick) as a muted dashed segment. */
  pre: number | null;
  workedLike: number;
  opp: number;
}

function RateTooltip({ active, payload }: { active?: boolean; payload?: Array<{ payload: TrendChartPoint }> }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <div style={{ ...tooltipStyle, padding: '8px 12px' }}>
      <div className="font-semibold" style={{ color: 'var(--text-primary)' }}>{p.label}</div>
      {p.rate != null ? (
        <>
          <div>{p.rate}% attendance rate</div>
          <div style={{ color: 'var(--text-muted)' }}>{p.workedLike.toLocaleString()} / {p.opp.toLocaleString()} active days</div>
        </>
      ) : (
        <div style={{ color: 'var(--text-muted)' }}>Pre go-live — no records</div>
      )}
    </div>
  );
}

type RowStatus = 'Excellent' | 'Normal' | 'Attention' | 'High OT';
const ROW_STATUS_TONE: Record<RowStatus, BadgeTone> = { Excellent: 'success', Normal: 'neutral', Attention: 'danger', 'High OT': 'success' };
const ROW_STATUSES: RowStatus[] = ['Attention', 'High OT', 'Normal', 'Excellent'];
// Pill tones follow the row badge (keys are lower-cased by the hook).
const ROW_STATUS_PILL_TONES = { attention: 'danger', 'high ot': 'success', normal: 'neutral', excellent: 'success' } as const;
const getRowStatus = (r: { status: RowStatus }) => r.status;

/** One row of the Department & Employee breakdown table. */
interface BreakdownRow {
  id: number;
  code: string;
  refCode: string;
  name: string;
  designation: string | null;
  department: string;
  shiftLabel: string;
  present: number;
  absent: number;
  lop: number;
  earlyOut: number;
  lateDays: number;
  lomDays: number;
  otMinutes: number;
  otHours: number;
  missing: number;
  status: RowStatus;
}

/** Pastel avatar colour hashed off the name, like the reference's varied initial chips. */
const AVATAR_TONES: BadgeTone[] = ['neutral', 'info', 'accent', 'success', 'warning'];
function avatarTone(name: string): BadgeTone {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_TONES[h % AVATAR_TONES.length];
}

type SortKey = 'name' | 'present' | 'absent' | 'lop' | 'earlyOut' | 'otMinutes';
const PAGE_SIZE = 10;

export default function CompanyOverviewDashboard({
  year,
  month,
  employees,
  onSelectEmployee,
}: {
  year: number;
  month: number;
  employees: CompanyEmployeeMeta[];
  onSelectEmployee: (employeeId: number) => void;
}) {
  const accent = useAccent();
  const [data, setData] = useState<CompanyOverviewResponse | null>(null);
  const [prior, setPrior] = useState<CompanyOverviewResponse | null>(null);
  const [grid, setGrid] = useState<EmployeeMonthRow[] | null>(null);
  const [shifts, setShifts] = useState<Map<number, ShiftLite>>(new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [range, setRange] = usePersistedState<6 | 12>('range', 12);
  const [query, setQuery] = usePersistedState('query', '');
  const [dept, setDept] = usePersistedState('dept', '');
  const [sort, setSort] = usePersistedState<{ key: SortKey; dir: 'asc' | 'desc' }>('sort', { key: 'name', dir: 'asc' });
  const [page, setPage] = useState(1);

  useEffect(() => {
    fetch('/api/masters/shift-masters?limit=200')
      .then((r) => r.json())
      .then((j: { data?: ShiftLite[] }) => setShifts(new Map((j.data ?? []).map((s) => [s.id, s]))))
      .catch(() => {});
  }, []);

  useEffect(() => {
    let ignore = false;
    const companyUrl = (y: number) => `/api/workforce/attendance/overview/company?year=${y}&month=${month}`;
    // Same trailing-12-month endpoint re-queried for the window a year back —
    // the YoY baseline for the health band. Missing prior data just means the
    // system wasn't live then, which the band shows as "no baseline".
    Promise.all([
      fetch(companyUrl(year)).then(async (r) => {
        const j = await r.json().catch(() => null);
        if (!r.ok) throw new Error(j?.error ?? 'Failed to load company overview');
        return j as CompanyOverviewResponse;
      }),
      fetch(companyUrl(year - 1)).then(async (r) => (r.ok ? ((await r.json()) as CompanyOverviewResponse) : null)).catch(() => null),
      fetch(`/api/workforce/attendance/monthly?year=${year}&month=${month}`).then(async (r) => {
        const j = await r.json().catch(() => null);
        return r.ok ? (j?.data as EmployeeMonthRow[] | undefined) ?? [] : [];
      }).catch(() => [] as EmployeeMonthRow[]),
    ])
      .then(([cur, prev, monthRows]) => {
        if (ignore) return;
        setData(cur);
        setPrior(prev);
        setGrid(monthRows);
        setError(null);
      })
      .catch((err) => {
        if (!ignore) setError(err instanceof Error ? err.message : 'Unknown error');
      })
      .finally(() => {
        if (!ignore) setLoading(false);
      });
    return () => {
      ignore = true;
    };
  }, [year, month]);

  const employeeMeta = useMemo(() => new Map(employees.map((e) => [e.id, e])), [employees]);

  const monthLabel = new Date(Date.UTC(year, month - 1, 1)).toLocaleString('default', { month: 'long', year: 'numeric', timeZone: 'UTC' });

  const derived = useMemo(() => {
    if (!data) return null;
    const { selectedMonth, trend } = data;
    const points = trend.map((p) => {
      const opp = opportunities(p.counts);
      return {
        label: p.label,
        rate: opp > 0 ? attendanceRate(p.counts) : null,
        workedLike: workedLikeDays(p.counts),
        opp,
        present: workedDays(p),
        absent: p.counts.absent,
        lop: p.counts.lop,
        leave: p.counts.leave,
        otDays: p.worked?.otDays ?? 0,
      };
    });
    const goIdx = points.findIndex((p) => p.opp > 0);
    const chartPoints: TrendChartPoint[] = points.map((p, i) => ({
      ...p,
      pre: goIdx === -1 || i <= goIdx ? 0 : null,
    }));
    const live = points.filter((p) => p.opp > 0);
    const avg = live.length ? Math.round((live.reduce((s, p) => s + (p.rate ?? 0), 0) / live.length) * 10) / 10 : null;
    const peak = live.length ? live.reduce((a, b) => ((b.rate ?? 0) > (a.rate ?? 0) ? b : a)) : null;
    return { selectedMonth, trend, points, chartPoints, goIdx, avg, peak };
  }, [data]);

  /** Annual (trailing-12) totals for the health band, computed for an arbitrary trend so the prior-year window goes through the same reduction. */
  const annualOf = (trend: MonthPoint[] | undefined) =>
    (trend ?? []).reduce(
      (acc, p) => ({
        present: acc.present + workedDays(p),
        absent: acc.absent + p.counts.absent,
        lop: acc.lop + p.counts.lop,
        opp: acc.opp + opportunities(p.counts),
        otDays: acc.otDays + (p.worked?.otDays ?? 0),
      }),
      { present: 0, absent: 0, lop: 0, opp: 0, otDays: 0 }
    );

  // ── Per-employee breakdown rows (from the monthly grid) ────────────────
  const table = useMemo<BreakdownRow[]>(() => {
    const rows = (grid ?? []).map((e): BreakdownRow => {
      let present = 0, absent = 0, lop = 0, missing = 0, earlyOut = 0, otMinutes = 0, lateDays = 0, lomDays = 0;
      const shiftUse = new Map<number, number>();
      for (const d of e.days) {
        const b = dayStatus(d);
        if (b === 'present' || b === 'overtime' || b === 'early-out') present++;
        else if (b === 'absent') absent++;
        else if (b === 'lop') lop++;
        else if (b === 'missing-punch') missing++;
        if (d.earlyOutMinutes > 0) earlyOut++;
        if ((d.lateMinutes ?? 0) > 0) lateDays++;
        if ((d.lomMinutes ?? 0) > 0) lomDays++;
        otMinutes += d.otMinutesApproved ?? d.otMinutesCalculated;
        if (d.shiftMasterId) shiftUse.set(d.shiftMasterId, (shiftUse.get(d.shiftMasterId) ?? 0) + 1);
      }
      // Shift label: the shift most days were recorded against this month,
      // falling back to the employee's Job Profile assignment. Rotational
      // staff say so rather than naming one slot.
      const meta = employeeMeta.get(e.employeeId);
      const rotational = meta?.jobInfos?.[0]?.shiftAssignmentType === 'ROTATIONAL';
      const modalShiftId = [...shiftUse.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
      const shift = (modalShiftId != null ? shifts.get(modalShiftId) : undefined) ?? (meta?.jobInfos?.[0]?.shiftMasterId != null ? shifts.get(meta.jobInfos[0].shiftMasterId) : undefined);
      const shiftLabel = shift ? `${shift.name} (${shift.startTime}–${shift.endTime})` : rotational ? 'Rotational' : '—';
      const otHours = Math.round(otMinutes / 6) / 10;
      // Heuristic badge for scan order only — no stored "status" field exists.
      // Attention: enough absent/LOP/missing-punch days to warrant a look;
      // High OT: heavy overtime; Excellent: clean month; else Normal.
      const exceptions = absent + lop + missing;
      const status: RowStatus = exceptions >= 3 ? 'Attention' : otHours >= 5 ? 'High OT' : exceptions === 0 && earlyOut <= 1 ? 'Excellent' : 'Normal';
      return {
        id: e.employeeId,
        code: empId(e),
        refCode: e.employeeCode,
        name: e.name,
        designation: e.designation,
        department: e.department ?? '—',
        shiftLabel,
        present,
        absent,
        lop,
        earlyOut,
        lateDays,
        lomDays,
        otMinutes,
        otHours,
        missing,
        status,
      };
    });
    return rows;
  }, [grid, shifts, employeeMeta]);

  // Grid-driven month totals for the secondary KPI row (same source as the
  // table so card and table always agree).
  const gridTotals = useMemo(() => {
    let earlyCount = 0, earlyMin = 0, otDays = 0, otMin = 0, leaveDays = 0, tracked = 0;
    for (const e of grid ?? []) {
      for (const d of e.days) {
        tracked++;
        if (d.earlyOutMinutes > 0) { earlyCount++; earlyMin += d.earlyOutMinutes; }
        const ot = d.otMinutesApproved ?? d.otMinutesCalculated;
        if (ot > 0) { otDays++; otMin += ot; }
        if (d.status === 'Leave') leaveDays++;
      }
    }
    return { earlyCount, earlyAvg: earlyCount ? Math.round(earlyMin / earlyCount) : 0, otDays, otHours: Math.round(otMin / 6) / 10, leaveDays, tracked };
  }, [grid]);

  const departments = useMemo(() => Array.from(new Set(table.map((r) => r.department).filter((d) => d !== '—'))).sort(), [table]);

  const searched = useMemo(() => {
    const q = query.trim().toLowerCase();
    return table.filter(
      (r) =>
        (!dept || r.department === dept) &&
        (!q || r.name.toLowerCase().includes(q) || r.code.toLowerCase().includes(q) || r.refCode.toLowerCase().includes(q) || (r.designation ?? '').toLowerCase().includes(q))
    );
  }, [table, query, dept]);

  // Designation / Employee Type / Shift / Exceptions dropdowns sit beside the department select. Employee type comes
  // from the employee directory (the monthly grid rows don't carry it). They narrow the rows first, so the status
  // pills below still count exactly what the table shows.
  const directory = useEmployeeDirectory();
  const hasDirectory = directory.byId.size > 0;
  const filterDefs = useMemo<FilterDef<BreakdownRow>[]>(
    () => [
      { key: 'designation', label: 'Designations', get: (r) => r.designation },
      ...(hasDirectory ? ([{ key: 'employeeType', label: 'Employee Types', get: (r) => directory.byId.get(r.id)?.employeeType }] as FilterDef<BreakdownRow>[]) : []),
      ...(hasDirectory ? ([{ key: 'unit', label: 'Units', get: (r) => directory.byId.get(r.id)?.unit }] as FilterDef<BreakdownRow>[]) : []),
      { key: 'shift', label: 'Shifts', get: (r) => r.shiftLabel },
      {
        key: 'exceptions',
        label: 'Exceptions',
        options: [
          { value: 'late', label: 'Has late arrivals', test: (r) => r.lateDays > 0 },
          { value: 'early', label: 'Has early outs', test: (r) => r.earlyOut > 0 },
          { value: 'lom', label: 'Has LOM', test: (r) => r.lomDays > 0 },
          { value: 'ot', label: 'Has OT', test: (r) => r.otMinutes > 0 },
          { value: 'missing', label: 'Has missing punches', test: (r) => r.missing > 0 },
        ],
      },
    ],
    [directory, hasDirectory],
  );
  const dropdowns = useTableFilters(searched, filterDefs);

  // Status pills count what the search/department filters leave, so they always add up to the table below.
  const tabs = useStatusTabs(dropdowns.filtered, getRowStatus, { statuses: ROW_STATUSES, tones: ROW_STATUS_PILL_TONES, includeUnknown: false });

  const filtered = useMemo(() => {
    const base = tabs.filtered;
    const dir = sort.dir === 'asc' ? 1 : -1;
    return [...base].sort((a, b) => {
      const va = a[sort.key];
      const vb = b[sort.key];
      return typeof va === 'number' && typeof vb === 'number' ? (va - vb) * dir : String(va).localeCompare(String(vb)) * dir;
    });
  }, [tabs.filtered, sort]);

  // Filter changes reset to page 1 in their onChange handlers; the clamp
  // covers the other shrink case (month switch cutting the dataset).
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const effectivePage = Math.min(page, totalPages);
  const paged = filtered.slice((effectivePage - 1) * PAGE_SIZE, effectivePage * PAGE_SIZE);

  const toggleSort = (key: SortKey) =>
    setSort((s) => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: key === 'name' ? 'asc' : 'desc' }));

  if (loading && !data) {
    return (
      <div className="py-12 text-center text-sm" style={{ color: 'var(--text-secondary)' }}>
        Loading company overview…
      </div>
    );
  }
  if (error) {
    return (
      <div className="rounded-lg border p-4 text-sm" style={{ borderColor: 'var(--color-danger)', backgroundColor: 'var(--color-danger-bg)', color: 'var(--color-danger)' }}>
        {error}
      </div>
    );
  }
  if (!data || !derived) return null;

  const { selectedMonth } = data;
  const c = selectedMonth.counts;
  const presentDays = workedDays(selectedMonth);
  const rate = attendanceRate(c);
  const absentRate = opportunities(c) > 0 ? Math.round((c.absent / opportunities(c)) * 1000) / 10 : 0;
  const prevLive = derived.points.filter((p) => p.opp > 0).slice(0, -1).pop();
  const momDelta = prevLive && prevLive.rate != null ? Math.round((rate - prevLive.rate) * 10) / 10 : null;
  const joinedThisMonth = employees.filter((e) => {
    const jd = e.jobInfos?.[0]?.joinDate;
    if (!jd) return false;
    const d = new Date(jd);
    return d.getUTCFullYear() === year && d.getUTCMonth() + 1 === month;
  }).length;

  const visible = range === 6 ? derived.chartPoints.slice(-6) : derived.chartPoints;
  const goLivePoint = derived.goIdx !== -1 ? derived.chartPoints[derived.goIdx] : null;
  const goLiveInView = goLivePoint ? visible.includes(goLivePoint) : false;
  const composition = derived.points.map((p) => ({ label: p.label, present: p.present, absent: p.absent, lop: p.lop, leave: p.leave }));
  const totalRecorded = derived.points.reduce((s, p) => s + p.opp, 0);

  const cur = annualOf(data.trend);
  const prev = prior ? annualOf(prior.trend) : null;
  const hasBaseline = Boolean(prev && prev.opp > 0);
  const pctDelta = (a: number, b: number) => (b > 0 ? `${a >= b ? '+' : ''}${Math.round(((a - b) / b) * 1000) / 10}%` : null);
  const curAbsentRate = cur.opp > 0 ? Math.round((cur.absent / cur.opp) * 1000) / 10 : 0;
  const prevAbsentRate = prev && prev.opp > 0 ? Math.round((prev.absent / prev.opp) * 1000) / 10 : null;
  const absentPts = prevAbsentRate != null ? Math.round((curAbsentRate - prevAbsentRate) * 10) / 10 : null;

  return (
    <div className="space-y-5">
      {/* ── Headline KPI row ─────────────────────────────────────────── */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <HeadlineKpi
          label="Total Workforce"
          value={data.totalActiveEmployees}
          icon={<Users />}
          tone="neutral"
          stat="Active headcount"
          chip={
            joinedThisMonth > 0 ? (
              <span className="inline-flex shrink-0 items-center rounded border px-2 py-0.5 font-medium" style={badgeStyle('success')}>
                +{joinedThisMonth} joined {new Date(Date.UTC(year, month - 1, 1)).toLocaleString('default', { month: 'short', timeZone: 'UTC' })}
              </span>
            ) : undefined
          }
        />
        <HeadlineKpi
          label="Present Days"
          value={presentDays}
          icon={<CircleCheck />}
          tone="success"
          stat={`${rate}% attendance rate`}
          chip={
            momDelta != null ? (
              <span className="inline-flex shrink-0 items-center gap-0.5 rounded px-1.5 py-0.5 font-semibold" style={badgeStyle(momDelta >= 0 ? 'success' : 'danger')}>
                {momDelta >= 0 ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
                {momDelta >= 0 ? '+' : ''}{momDelta}% MoM
              </span>
            ) : undefined
          }
        />
        <HeadlineKpi
          label="Absent Days"
          value={c.absent}
          icon={<CircleX />}
          tone="danger"
          stat={`${absentRate}% unexcused rate`}
          chip={
            <span className="inline-flex shrink-0 items-center rounded border px-1.5 py-0.5 font-medium" style={badgeStyle(c.absent > 0 ? 'danger' : 'success')}>
              {c.absent > 0 ? 'Needs Review' : 'On Track'}
            </span>
          }
        />
        <HeadlineKpi
          label="LOP (Loss of Pay)"
          value={c.lop}
          tone="warning"
          stat={c.lop > 0 ? `${c.lop} employee-day${c.lop === 1 ? '' : 's'} without pay` : 'Zero salary deduction'}
          icon={<AlertTriangle />}
          chip={
            <span className="inline-flex shrink-0 items-center rounded border px-2 py-0.5 font-semibold" style={badgeStyle(c.lop > 0 ? 'warning' : 'success')}>
              {c.lop > 0 ? 'Review' : 'Compliant'}
            </span>
          }
        />
      </section>

      {/* ── Secondary operational row + methodology footnote ─────────── */}
      <section className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <CompactKpi
          label="Early Departures"
          sub={gridTotals.earlyCount ? `Avg ${gridTotals.earlyAvg}m early per instance` : 'No early departures recorded'}
          value={gridTotals.earlyCount}
          icon={<Clock />}
          tone="warning"
        />
        <CompactKpi
          label="Overtime (OT) Days"
          sub={`+${gridTotals.otHours.toFixed(1)} hours total OT logged`}
          value={gridTotals.otDays}
          icon={<Briefcase />}
          tone="info"
        />
        <CompactKpi
          label="Approved Leave"
          sub={`${gridTotals.tracked ? Math.round((gridTotals.leaveDays / gridTotals.tracked) * 1000) / 10 : 0}% of tracked employee-days`}
          value={gridTotals.leaveDays}
          icon={<CalendarDays />}
          tone="success"
        />
      </section>
      <div className="flex items-center gap-2 rounded-md border px-3 py-1.5 text-[11px]" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' }}>
        <Info className="h-3.5 w-3.5 shrink-0" />
        <span>Employee-days calculated for {monthLabel}. Overtime and early departure days overlap with active present days, so the cards do not sum to a total.</span>
      </div>

      {/* ── Charts ───────────────────────────────────────────────────── */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <ChartCard
          title="Attendance Rate Trend"
          subtitle={`Trailing 12 months · Ending ${selectedMonth.label}`}
          action={
            <div className="flex items-center gap-2">
              {derived.avg != null && <StatusBadge tone="success">Avg: {derived.avg}%</StatusBadge>}
              <div className="inline-flex rounded border p-0.5 text-[10px]" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
                {([6, 12] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setRange(r)}
                    className="rounded px-2 py-0.5 font-semibold transition"
                    style={{
                      backgroundColor: range === r ? 'var(--bg-card)' : 'transparent',
                      color: range === r ? 'var(--text-primary)' : 'var(--text-muted)',
                      boxShadow: range === r ? '0 1px 2px rgba(0,0,0,0.08)' : 'none',
                    }}
                  >
                    {r}M
                  </button>
                ))}
              </div>
            </div>
          }
          footer={
            <>
              <span className="flex items-center gap-1.5">
                <span className="inline-block h-0.5 w-4 border-t-2 border-dashed" style={{ borderColor: 'var(--text-muted)' }} aria-hidden />
                Months prior to HRMS Go-Live
              </span>
              {derived.peak && (
                <span className="font-medium" style={{ color: 'var(--color-success)' }}>
                  {derived.peak.rate}% Peak in {derived.peak.label}
                </span>
              )}
            </>
          }
        >
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={visible} margin={{ top: 10, right: 16, left: -12, bottom: 0 }}>
              <CartesianGrid stroke="var(--border-light)" vertical={false} />
              <XAxis dataKey="label" axisLine={false} tickLine={false} tick={TICK} />
              <YAxis axisLine={false} tickLine={false} tick={TICK} domain={[0, 100]} tickFormatter={(v: number) => `${v}%`} width={44} />
              <Tooltip content={<RateTooltip />} isAnimationActive={false} />
              {goLiveInView && goLivePoint && (
                <ReferenceLine
                  x={goLivePoint.label}
                  stroke="var(--text-muted)"
                  strokeDasharray="4 4"
                  label={{ value: `Go-Live: ${goLivePoint.label}`, position: 'insideTopLeft', fill: 'var(--text-muted)', fontSize: 10 }}
                />
              )}
              {/* Flat muted segment across pre-go-live months — deliberately
                  dashed rather than a 0% data line, so early empty months are
                  never misread as 0% attendance. */}
              <Line type="monotone" dataKey="pre" stroke="var(--text-muted)" strokeDasharray="3 3" strokeWidth={1.5} dot={false} activeDot={false} isAnimationActive={false} />
              <Line
                type="monotone"
                dataKey="rate"
                stroke={accent}
                strokeWidth={3}
                dot={{ r: 4, fill: 'var(--bg-card)', stroke: accent, strokeWidth: 2 }}
                activeDot={{ r: 5 }}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard
          title="Attendance Composition"
          subtitle={`Monthly breakdown · Trailing 12 months`}
          action={
            <div className="flex items-center gap-3 text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
              {[
                { label: 'Present', color: 'var(--color-success)' },
                { label: 'Absent', color: 'var(--color-danger)' },
                { label: 'LOP', color: 'var(--color-warning)' },
                { label: 'Leave', color: 'var(--color-info)' },
              ].map((l) => (
                <span key={l.label} className="flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: l.color }} aria-hidden />
                  {l.label}
                </span>
              ))}
            </div>
          }
          footer={
            <>
              <span>
                {selectedMonth.label} in-progress: {workedDays(selectedMonth).toLocaleString()} Present · {c.absent.toLocaleString()} Absent
              </span>
              <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>
                Total Days Recorded: {totalRecorded.toLocaleString()}
              </span>
            </>
          }
        >
          <ReportStackedBarChart
            data={composition}
            xKey="label"
            // Absent and LOP share the same "danger" badge tone everywhere
            // else in the app (attendanceStatusTone) — fine for a single
            // badge, but two stacked segments need to be tellable apart, so
            // this chart alone trades 1:1 tone-matching for legibility.
            series={[
              { key: 'present', name: 'Present', color: 'var(--color-success)' },
              { key: 'absent', name: 'Absent', color: 'var(--color-danger)' },
              { key: 'lop', name: 'LOP', color: 'var(--color-warning)' },
              { key: 'leave', name: 'Leave', color: 'var(--color-info)' },
            ]}
          />
        </ChartCard>
      </section>

      {/* ── Annual health band ───────────────────────────────────────── */}
      <section className="rounded-2xl p-5 text-white shadow-sm" style={{ background: 'linear-gradient(90deg, #0f172a 0%, #1e293b 100%)' }}>
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
          <div className="space-y-0.5">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--primary)' }}>
              <BarChart3 className="h-3.5 w-3.5" />
              Annual Attendance Health
            </div>
            <h4 className="text-base font-bold text-white">Trailing 12-Month Performance &amp; YoY Comparison</h4>
          </div>
          <div className="grid grid-cols-2 gap-4 text-xs sm:grid-cols-4">
            <AnnualStat
              label="Total Present Days"
              value={cur.present}
              delta={hasBaseline && prev ? pctDelta(cur.present, prev.present) : null}
              deltaSuffix="YoY"
              goodWhenUp
            />
            <AnnualStat
              label="Absenteeism Rate"
              value={curAbsentRate}
              format={(n) => `${n.toFixed(1)}%`}
              delta={absentPts != null ? `${absentPts > 0 ? '+' : ''}${absentPts} pts` : null}
              deltaSuffix={absentPts != null && absentPts <= 0 ? 'Better' : 'vs PY'}
              goodWhenUp={false}
            />
            <AnnualStat
              label="LOP Days Incurred"
              value={cur.lop}
              delta={hasBaseline && prev ? pctDelta(cur.lop, prev.lop) : null}
              deltaSuffix="vs PY"
              goodWhenUp={false}
            />
            <AnnualStat
              label="Overtime (OT) Days Logged"
              value={cur.otDays}
              delta={hasBaseline && prev ? pctDelta(cur.otDays, prev.otDays) : null}
              deltaSuffix="YoY"
              neutral
            />
          </div>
        </div>
      </section>

      {/* ── Department & employee breakdown ──────────────────────────── */}
      <section className="card overflow-hidden">
        <div className="flex flex-col justify-between gap-3 border-b p-4 md:flex-row md:items-center" style={{ borderColor: 'var(--border-main)' }}>
          <div className="space-y-0.5">
            <h3 className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>Department &amp; Employee Attendance Breakdown</h3>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Individual logs for {monthLabel}</p>
          </div>
          <div className="flex items-center gap-2.5">
            <label
              className="flex w-48 items-center gap-2 rounded-lg border px-3 py-1.5 text-xs sm:w-56"
              style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' }}
            >
              <Search className="h-3.5 w-3.5 shrink-0" />
              <input
                type="text"
                value={query}
                onChange={(e) => { setQuery(e.target.value); setPage(1); }}
                placeholder="Search name or ID..."
                className="w-full bg-transparent focus:outline-none"
                style={{ color: 'var(--text-primary)' }}
              />
            </label>
            <select
              value={dept}
              onChange={(e) => { setDept(e.target.value); setPage(1); }}
              className="rounded-lg border px-2.5 py-1.5 text-xs focus:outline-none"
              style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)', color: 'var(--text-primary)' }}
              aria-label="Filter by department"
            >
              <option value="">All Departments</option>
              {departments.map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-4 py-3" style={{ borderColor: 'var(--border-main)' }}>
          <StatusFilterTabs tabs={{ ...tabs, setValue: (v) => { tabs.setValue(v); setPage(1); } }} className="" />
          <div className="flex flex-wrap items-center gap-2">{dropdowns.controls}</div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="text-[10px] font-semibold uppercase tracking-wider" style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)', borderBottom: '1px solid var(--border-main)' }}>
                <SortTh label="Employee" k="name" sort={sort} onSort={toggleSort} className="px-4 py-3" />
                <th className="px-3 py-3">Department</th>
                <th className="px-3 py-3">Shift</th>
                <SortTh label="Present" k="present" sort={sort} onSort={toggleSort} numeric />
                <SortTh label="Absent" k="absent" sort={sort} onSort={toggleSort} numeric />
                <SortTh label="LOP" k="lop" sort={sort} onSort={toggleSort} numeric />
                <SortTh label="Early Out" k="earlyOut" sort={sort} onSort={toggleSort} numeric />
                <SortTh label="OT Hours" k="otMinutes" sort={sort} onSort={toggleSort} numeric />
                <th className="px-3 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {paged.length === 0 && (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center" style={{ color: 'var(--text-muted)' }}>
                    {grid == null ? 'Loading…' : tabs.value ? `No ${tabs.value} employees match the current filters.` : 'No employees match the current filters.'}
                  </td>
                </tr>
              )}
              {paged.map((r) => {
                const at = toneColors(avatarTone(r.name));
                const initials = r.name.split(/\s+/).map((w) => w[0]).filter(Boolean).slice(0, 2).join('').toUpperCase();
                const attention = r.status === 'Attention';
                return (
                  <tr
                    key={r.id}
                    className="transition hover:bg-[var(--bg-hover)]"
                    style={{ borderTop: '1px solid var(--border-main)', ...(attention ? { backgroundColor: 'var(--color-danger-bg)' } : {}) }}
                  >
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold" style={{ backgroundColor: at.bg, color: at.fg, boxShadow: `0 0 0 1px ${at.fg}55` }}>
                          {initials}
                        </div>
                        <div className="min-w-0">
                          <div className="truncate font-bold" style={{ color: 'var(--text-primary)' }}>{r.name}</div>
                          <div className="truncate text-[10px]" style={{ color: 'var(--text-muted)' }}>
                            {r.code}{r.designation ? ` • ${r.designation}` : ''}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-3 font-medium" style={{ color: 'var(--text-secondary)' }}>{r.department}</td>
                    <td className="whitespace-nowrap px-3 py-3" style={{ color: 'var(--text-muted)' }}>{r.shiftLabel}</td>
                    <td className="px-3 py-3 text-center font-bold tabular-nums" style={{ color: 'var(--color-success)' }}>{r.present}</td>
                    <td className="px-3 py-3 text-center tabular-nums" style={{ color: r.absent > 0 ? 'var(--color-danger)' : 'var(--text-muted)', fontWeight: r.absent > 0 ? 700 : 400 }}>{r.absent}</td>
                    <td className="px-3 py-3 text-center tabular-nums" style={{ color: r.lop > 0 ? 'var(--color-danger)' : 'var(--text-muted)' }}>{r.lop}</td>
                    <td className="px-3 py-3 text-center tabular-nums" style={{ color: r.earlyOut > 1 ? 'var(--color-warning)' : 'var(--text-secondary)', fontWeight: r.earlyOut > 1 ? 700 : 400 }}>{r.earlyOut}</td>
                    <td className="px-3 py-3 text-center font-semibold tabular-nums" style={{ color: r.otMinutes > 0 ? 'var(--text-primary)' : 'var(--text-muted)' }}>{r.otHours.toFixed(1)} hrs</td>
                    <td className="px-3 py-3">
                      <StatusBadge tone={ROW_STATUS_TONE[r.status]} dot>{r.status}</StatusBadge>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      {attention && r.missing > 0 ? (
                        <Link href={`/workforce/mispunch?employeeId=${r.id}`} className="text-xs font-bold hover:underline" style={{ color: 'var(--color-danger)' }}>
                          Resolve
                        </Link>
                      ) : (
                        <button type="button" onClick={() => onSelectEmployee(r.id)} className="cursor-pointer text-xs font-semibold hover:underline" style={{ color: 'var(--primary)' }}>
                          View Log
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="px-4">
          <TablePager page={effectivePage} pageSize={PAGE_SIZE} total={filtered.length} onPageChange={setPage} idPrefix="att-ovw" />
        </div>
      </section>
    </div>
  );
}

/** Tinted chip used inside headline KPI footers (the "+N joined", "Needs Review" markers). */
function badgeStyle(tone: BadgeTone): CSSProperties {
  const t = toneColors(tone);
  return { backgroundColor: t.bg, color: t.fg, borderColor: `${t.fg}55` };
}

function SortTh({
  label,
  k,
  sort,
  onSort,
  numeric,
  className = '',
}: {
  label: string;
  k: SortKey;
  sort: { key: SortKey; dir: 'asc' | 'desc' };
  onSort: (k: SortKey) => void;
  numeric?: boolean;
  className?: string;
}) {
  const active = sort.key === k;
  return (
    <th className={`cursor-pointer select-none px-3 py-3 ${numeric ? 'text-center' : 'text-left'} ${className}`} onClick={() => onSort(k)}>
      <span className="inline-flex items-center gap-1">
        {label}
        <span aria-hidden style={{ opacity: active ? 1 : 0.35 }}>
          {active && sort.dir === 'desc' ? '▼' : '▲'}
        </span>
      </span>
    </th>
  );
}

/** One stat in the dark annual band — label, big figure, coloured YoY delta. */
function AnnualStat({
  label,
  value,
  delta,
  deltaSuffix,
  goodWhenUp,
  neutral,
  format,
}: {
  label: string;
  value: number;
  /** Per-frame renderer — lets the "Absenteeism Rate" figure count up with its % intact. */
  format?: (n: number) => string;
  delta: string | null;
  deltaSuffix: string;
  /** Whether an upward delta is good news (present days) or bad (LOP, absenteeism). Unused when `neutral`. */
  goodWhenUp?: boolean;
  /** OT has no good/bad direction — always amber, like the reference. */
  neutral?: boolean;
}) {
  const up = delta != null && !delta.startsWith('-');
  const color = delta == null
    ? '#94a3b8'
    : neutral
      ? '#fcd34d'
      : up === (goodWhenUp ?? true)
        ? '#4ade80'
        : '#fb7185';
  return (
    <div className="border-l pl-3" style={{ borderColor: '#334155' }}>
      <span className="block text-[11px]" style={{ color: '#94a3b8' }}>{label}</span>
      <span className="block text-base font-bold tabular-nums text-white">
        <AnimatedCountUp value={value} format={format} />
      </span>
      <span className="block text-[10px] font-medium" style={{ color }} title={delta == null ? 'No prior-year baseline recorded' : undefined}>
        {delta != null ? `${delta} ${deltaSuffix}` : '— no prior-year baseline'}
      </span>
    </div>
  );
}
