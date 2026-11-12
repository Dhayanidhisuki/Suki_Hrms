'use client';

/**
 * Attendance Overview — the dashboard's lead chart.
 *
 * Mirrored bars in the Suki Tools "unit-wise movements" style: present above
 * the zero line, absent below it, so a bad week reads as a shape rather than a
 * number you have to compare.
 *
 * The API returns every period x department x unit cell in one payload, so
 * department, unit and week/month/year all resolve client-side — no request
 * per dropdown change.
 */

import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BAR_ANIMATION, BAR_ANIMATION_STAGGER } from '@/components/ui/BarChartEffects';
import { OverlayModal } from '@/components/ui/OverlayModal';
import { useAccent } from '@/components/ui/ReportCharts';
import { empId } from '@/lib/employeeId';
import type {
  AttendanceDimension,
  AttendanceGranularity,
  AttendanceOverview,
  AttendanceOverviewBucket,
} from './types';

const nf = new Intl.NumberFormat('en-IN');

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-10-05" → "Oct 5–11". Null when the period key isn't a full date. */
function weekRangeLabel(sort: string): string | null {
  const start = new Date(`${sort}T00:00:00`);
  if (Number.isNaN(start.getTime())) return null;
  const end = new Date(start);
  end.setDate(end.getDate() + 6);
  const s = `${MONTH_SHORT[start.getMonth()]} ${start.getDate()}`;
  const e =
    start.getMonth() === end.getMonth()
      ? `${end.getDate()}`
      : `${MONTH_SHORT[end.getMonth()]} ${end.getDate()}`;
  return `${s}–${e}`;
}

/** "2026-09-03" → "Sep 3". Null when the key isn't a full date. */
function dayLabel(sort: string): string | null {
  const d = new Date(`${sort}T00:00:00`);
  if (Number.isNaN(d.getTime())) return null;
  return `${MONTH_SHORT[d.getMonth()]} ${d.getDate()}`;
}

interface ChartRow {
  label: string;
  sort: string;
  present: number;
  absent: number;
  other: number;
  counted: number;
  rate: number;
  /** Positive → drawn up, negative → drawn down (stackOffset="sign"). */
  presentUp?: number;
  /** Absent + leave/other folded into one below-zero capsule. */
  belowDown?: number;
  /** Untruncated name when the row is a person (employee-wise view). */
  full?: string;
}

/** Fully-rounded pill — rx capped at half the smaller side so a thin sliver
 * still reads as a capsule rather than a squared-off bar. */
function CapsuleBar(props: {
  x?: number; y?: number; width?: number; height?: number;
  fill?: string; fillOpacity?: number;
  stroke?: string; strokeWidth?: number; strokeOpacity?: number;
}) {
  let { x = 0, y = 0, width = 0, height = 0 } = props;
  const { fill, fillOpacity, stroke, strokeWidth, strokeOpacity } = props;
  // Negative bars (the below-zero capsules) arrive with a negative height —
  // recharts anchors `y` at the zero line, so flip the rect to its real box.
  if (height < 0) { y += height; height = -height; }
  if (width < 0) { x += width; width = -width; }
  if (width === 0 || height === 0) return null;
  return (
    <rect
      x={x} y={y} width={width} height={height}
      rx={Math.min(width, height) / 2}
      fill={fill}
      fillOpacity={fillOpacity}
      stroke={stroke}
      strokeWidth={strokeWidth}
      strokeOpacity={strokeOpacity}
    />
  );
}

/** X-axis tick for the period series: the hovered period is bold + primary. */
function PeriodTick({
  x,
  y,
  payload,
  activeLabel,
}: {
  x?: string | number;
  y?: string | number;
  payload?: { value?: string };
  activeLabel: string | null;
}) {
  if (x == null || y == null || !payload) return null;
  const on = activeLabel != null && payload.value === activeLabel;
  return (
    <text
      x={Number(x)}
      y={Number(y) + 8}
      dy={8}
      textAnchor="middle"
      fontSize={12}
      fontWeight={on ? 700 : 400}
      fill={on ? 'var(--text-primary)' : 'var(--text-muted)'}
    >
      {payload.value}
    </text>
  );
}

function OverviewTooltip({
  active,
  payload,
  presentColor,
  absentColor,
  otherColor,
}: {
  active?: boolean;
  payload?: Array<{ payload?: ChartRow }>;
  presentColor: string;
  absentColor: string;
  otherColor: string;
}) {
  if (!active || !payload?.length) return null;
  const row = payload[0]?.payload;
  if (!row) return null;

  return (
    <div className="min-w-[168px] max-w-[220px] rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] px-3.5 py-3 shadow-[0_12px_28px_-8px_rgba(15,23,42,0.22)]">
      <div className="flex items-start justify-between gap-3 border-b border-[var(--border-main)] pb-2">
        <span className="text-[13px] font-bold leading-tight text-[var(--text-primary)]">
          {row.full ?? row.label}
        </span>
        <span
          className="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums"
          style={{
            color: presentColor,
            backgroundColor: `color-mix(in srgb, ${presentColor} 12%, transparent)`,
          }}
        >
          {row.rate}%
        </span>
      </div>
      <div className="mt-2 space-y-1.5 text-[12px]">
        <div className="flex items-center justify-between gap-4">
          <span className="text-[var(--text-secondary)]">Present:</span>
          <span className="font-bold tabular-nums text-[var(--text-primary)]">{nf.format(row.present)}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-[var(--text-secondary)]">Absent:</span>
          <span className="font-bold tabular-nums" style={{ color: absentColor }}>
            {nf.format(row.absent)}
          </span>
        </div>
        {(row.other ?? 0) > 0 && (
          <div className="flex items-center justify-between gap-4">
            <span className="text-[var(--text-secondary)]">Leave:</span>
            <span className="font-bold tabular-nums" style={{ color: otherColor }}>
              {nf.format(row.other)}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

const ALL = 'All';

/** Sum the cells matching the current department / unit / granularity. */
function rollUp(
  buckets: AttendanceOverviewBucket[],
  g: AttendanceGranularity,
  department: string,
  unit: string,
  employee: string
): ChartRow[] {
  const byPeriod = new Map<string, ChartRow>();

  for (const b of buckets) {
    if (b.g !== g) continue;
    if (department !== ALL && b.department !== department) continue;
    if (unit !== ALL && b.unit !== unit) continue;
    if (employee !== ALL && b.employee !== employee) continue;

    let row = byPeriod.get(b.sort);
    if (!row) {
      row = {
        label: g === 'week' ? (weekRangeLabel(b.sort) ?? b.label) : g === 'day' ? (dayLabel(b.sort) ?? b.label) : b.label,
        sort: b.sort,
        present: 0,
        absent: 0,
        other: 0,
        counted: 0,
        rate: 0,
      };
      byPeriod.set(b.sort, row);
    }
    row.present += b.present;
    row.absent += b.absent;
    row.counted += b.counted;
  }

  return Array.from(byPeriod.values())
    .sort((a, b) => (a.sort < b.sort ? -1 : a.sort > b.sort ? 1 : 0))
    .map((r) => ({
      ...r,
      rate: r.counted > 0 ? Number(((r.present / r.counted) * 100).toFixed(1)) : 0,
      other: r.counted - r.present - r.absent,
    }));
}

const GRANULARITY_TITLE: Record<AttendanceGranularity, string> = {
  day: 'Daily',
  week: 'Weekly',
  month: 'Monthly',
  year: 'Yearly',
};

// ── week register ────────────────────────────────────────────────────────────

/** One day's cell in the employee × day register. */
interface RegCell {
  letter: string;
  color: string;
  fg: string;
  title: string;
}

interface RegRow {
  name: string;
  cells: RegCell[];
  present: number;
  absent: number;
}

const REG_NONE: RegCell = { letter: '·', color: 'transparent', fg: 'var(--text-muted)', title: 'No record' };

/** Status → register letter. Same semantic colours as the Attendance gauge. */
function regCell(status: string, lateMinutes: number | null): RegCell {
  const late = (lateMinutes ?? 0) > 0;
  if (status === 'NoRecord') return REG_NONE;
  if (status === 'Present' || status === 'HalfDay' || status === 'OnDuty') {
    return {
      letter: 'P',
      color: '#22c55e',
      fg: '#fff',
      title: late ? `${status} · late ${lateMinutes}m` : status,
    };
  }
  if (status === 'Leave' || status === 'Permission') {
    return { letter: 'L', color: '#facc15', fg: '#713f12', title: status };
  }
  if (status === 'Absent' || status === 'LOP') {
    return { letter: 'A', color: '#f26b6b', fg: '#fff', title: status };
  }
  if (status === 'WeeklyOff' || status === 'Holiday') {
    return { letter: status === 'WeeklyOff' ? 'W' : 'H', color: '#cbd5e1', fg: '#475569', title: status };
  }
  return { letter: 'O', color: '#94a3b8', fg: '#fff', title: status };
}

interface DailyApiRow {
  status: string;
  lateMinutes: number | null;
  employee?: { employeeCode: string; oldEmployeeCode?: string | null; firstName: string; lastName: string | null } | null;
}

/** One row of the employee-wise view — the period series' shape plus the full name. */
interface EmployeeRow extends ChartRow {
  /** Untruncated "CODE · Name", matching the employee dropdown's values. */
  full: string;
}

function shortLabel(s: string) {
  return s.length > 22 ? `${s.slice(0, 21)}…` : s;
}

/**
 * Bar value labels that adapt to the bar's rendered size: tall/wide bars get
 * the count inside near the end (clean, no zero-line clutter); thin slivers
 * get it outside in muted text. `viewBox` is the bar's own rect, so the
 * threshold is in real pixels rather than data units.
 */
function renderBarLabel(
  side: 'top' | 'bottom' | 'right' | 'left',
  insideFill: string
) {
  return function BarLabel(props: { viewBox?: unknown; value?: unknown }) {
    // Recharts' ViewBox union includes polar boxes that lack x/y; the checks
    // below guard those out, so a loose cast keeps the signature assignable.
    const vb = props.viewBox as
      | { x?: number; y?: number; width?: number; height?: number }
      | undefined;
    const v = typeof props.value === 'number' ? props.value : Number(props.value);
    if (
      vb?.x == null ||
      vb.y == null ||
      vb.width == null ||
      vb.height == null ||
      !Number.isFinite(v) ||
      v === 0
    ) {
      return null;
    }
    // Recharts hands negative-value bars a negative-height viewBox — the
    // same normalisation CapsuleBar does, so the maths below always sees
    // the capsule's real box.
    let { x, y, width, height } = { x: vb.x, y: vb.y, width: vb.width, height: vb.height };

    if (height < 0) { y += height; height = -height; }
    if (width < 0) { x += width; width = -width; }
    // Inside labels must fit within the pill's straight body — the capsule
    // can be ~13px wide, far narrower than a 3-char value, so width AND
    // height both gate "inside"; anything smaller renders outside instead
    // of spilling over the rounded cap.
    const capR = Math.min(width, height) / 2;
    const horizontal = side === 'right' || side === 'left';
    const inside = horizontal
      ? width >= Math.max(30, capR * 2 + 14)
      : width >= 28 && height >= 26;
    let anchor: 'start' | 'middle' | 'end';
    if (!horizontal) {
      anchor = 'middle';
      x = x + width / 2;
      if (side === 'top') {
        y = inside ? y + capR + 3.5 : y - 7;
      } else {
        y = inside ? y + height - capR + 3.5 : y + height + 14;
      }
    } else {
      y = y + height / 2 + 3.5;
      if (side === 'right') {
        anchor = inside ? 'end' : 'start';
        x = inside ? x + width - capR : x + width + 6;
      } else {
        anchor = inside ? 'start' : 'end';
        x = inside ? x + capR : x - 6;
      }
    }
    return (
      <text
        x={x}
        y={y}
        textAnchor={anchor}
        fontSize={10}
        fontWeight={inside ? 700 : 600}
        fill={inside ? insideFill : 'var(--text-muted)'}
        pointerEvents="none"
      >
        {v < 0 ? `-${nf.format(-v)}` : nf.format(v)}
      </text>
    );
  };
}

/** Two-line y-axis tick for the employee-wise view: full name, then code · rate · days. */
function EmployeeTick({
  x,
  y,
  payload,
  rows,
}: {
  x?: string | number;
  y?: string | number;
  payload?: { value?: string; index?: number };
  rows: EmployeeRow[];
}) {
  if (x == null || y == null || !payload) return null;
  const row = payload.index != null ? rows[payload.index] : undefined;
  // Split "EMP002 · Name" so the name gets the prominent line and the code
  // moves into the muted stats line — the old "CODE · Nam…" truncation lost
  // both the code's meaning and the name's end at once.
  const full = row?.full ?? payload.value ?? '';
  const sep = full.indexOf('·');
  const code = sep >= 0 ? full.slice(0, sep).trim() : '';
  const name = sep >= 0 ? full.slice(sep + 1).trim() : full;
  return (
    <g transform={`translate(${x},${y})`}>
      <text
        x={0}
        y={-4}
        textAnchor="end"
        fontSize={11}
        fill="var(--text-primary)"
        fontWeight={600}
      >
        {name.length > 26 ? `${name.slice(0, 25)}…` : name}
      </text>
      <text x={0} y={10} textAnchor="end" fontSize={10} fill="var(--text-muted)">
        {row
          ? `${code ? `${code} · ` : ''}${row.rate}% · ${row.counted}d`
          : code || name}
      </text>
    </g>
  );
}

export function AttendanceOverviewChart({
  overview,
  orgQuery = '',
  period,
  presetDepartment,
  presetUnit,
  bare = false,
}: {
  overview?: AttendanceOverview;
  /** Admin Overview's global org filter as query params, for the lazy employee fetch. */
  orgQuery?: string;
  /**
   * Admin Overview's global Date range. When set it replaces the
   * Week/Month/Year switch: up to ~5 weeks shows weeks, up to ~13 months
   * shows months, anything longer shows years — always clipped to the range.
   */
  period?: { from: string; to: string };
  /** Global Department / Unit names: the chart's own pickers start on them. */
  presetDepartment?: string;
  presetUnit?: string;
  /** Rendered inside a shared container (no card of its own). */
  bare?: boolean;
}) {
  const [granState, setGranularity] = useState<AttendanceGranularity>('week');
  const DAY = 86400000;
  const rangeStart = period ? new Date(`${period.from}T00:00:00Z`).getTime() : 0;
  const rangeEnd = period ? new Date(`${period.to}T00:00:00Z`).getTime() : 0;
  const spanDays = period ? Math.round((rangeEnd - rangeStart) / DAY) + 1 : 0;
  const granularity: AttendanceGranularity = period ? (spanDays <= 35 ? 'day' : spanDays <= 400 ? 'month' : 'year') : granState;
  /** Does a bucket's period (week start / YYYY-MM / YYYY) overlap the global range? */
  const inPeriod = (sort: string) => {
    if (!period) return true;
    let start: number;
    let end: number;
    if (/^\d{4}-\d{2}-\d{2}$/.test(sort)) {
      start = new Date(`${sort}T00:00:00Z`).getTime();
      end = start + (granularity === 'day' ? 0 : 6) * DAY;
    } else if (/^\d{4}-\d{2}$/.test(sort)) {
      const [y, m] = sort.split('-').map(Number);
      start = Date.UTC(y, m - 1, 1);
      end = Date.UTC(y, m, 0);
    } else {
      start = Date.UTC(Number(sort), 0, 1);
      end = Date.UTC(Number(sort), 11, 31);
    }
    return start <= rangeEnd && end >= rangeStart;
  };
  const [dimension, setDimension] = useState<AttendanceDimension>('department');
  const [department, setDepartment] = useState(presetDepartment || ALL);
  const [unit, setUnit] = useState(presetUnit || ALL);
  const [employee, setEmployee] = useState(ALL);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  // Period bar clicked in the series view — drives the breakdown dialog.
  const [selected, setSelected] = useState<ChartRow | null>(null);
  // Employee-grouped buckets are not in the dashboard payload: grouping by
  // employee multiplies the row count by headcount, so it is fetched once, on
  // demand, and cached for the rest of the session.
  const [byEmployee, setByEmployee] = useState<AttendanceOverview | null>(null);
  const [loadingEmployees, setLoadingEmployees] = useState(false);
  const accent = useAccent();
  const presentColor = accent;
  /** Below-zero capsule — the dark navy pill from the reference. */
  const belowColor = 'color-mix(in srgb, var(--text-primary) 82%, var(--bg-card))';
  const absentColor = 'var(--color-danger)';
  const otherColor = 'var(--color-warning)';

  // Defaulted rather than required: a client holding an older cached payload
  // has no attendanceOverview, and one missing field must not take the whole
  // dashboard down with it.
  // A ref, not the loading flag, guards against a second request. Putting
  // `loadingEmployees` in the dependency array made setting it re-run the
  // effect, whose cleanup then cancelled the very request it had just started
  // — so the picker sat on "Loading…" forever.
  const employeeFetchStarted = useRef(false);

  /** Employee-grouped buckets arrive lazily — needed by the Employee dimension
      and by the detail dialog's per-department/unit expansion. */
  const loadEmployees = () => {
    if (employeeFetchStarted.current) return;
    employeeFetchStarted.current = true;
    setLoadingEmployees(true);
    // A short range also needs per-day buckets for the employee view.
    const rangeQuery = period && spanDays <= 35 ? `&from=${period.from}&to=${period.to}` : '';
    fetch(`/api/dashboard/attendance-overview?groupBy=employee${orgQuery ? `&${orgQuery}` : ''}${rangeQuery}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => { if (json) setByEmployee(json); })
      .catch(() => { employeeFetchStarted.current = false; })
      .finally(() => setLoadingEmployees(false));
  };

  useEffect(() => {
    if (dimension === 'employee') loadEmployees();
  }, [dimension]);

  const active = dimension === 'employee' ? byEmployee : overview;
  const departments = active?.departments ?? overview?.departments ?? [];
  const units = active?.units ?? overview?.units ?? [];
  const employees = byEmployee?.employees ?? [];

  const chartData = useMemo<ChartRow[]>(
    () => rollUp(active?.buckets ?? [], granularity, department, unit, employee).filter((r) => inPeriod(r.sort)),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- inPeriod reads `period`
    [active, granularity, department, unit, employee, period?.from, period?.to]
  );

  const scopeLabel = [
    // Under a global filter the payload itself is narrowed, so "All" here
    // means all of the filtered employees, not the whole company.
    department === ALL ? (orgQuery ? 'All filtered departments' : 'All departments') : department,
    unit === ALL ? (orgQuery ? 'filtered units' : 'all units') : unit,
    ...(employee === ALL ? [] : [employee]),
  ].join(' · ');

  // Employee view draws one bar pair PER EMPLOYEE (the category axis is the
  // person, not the period) for the latest period carrying data — "who was
  // in this month" is what the Employee dimension is picked for. Picking a
  // name in the dropdown drills back into that employee's period series.
  const employeeWise = dimension === 'employee' && employee === ALL;

  /** Latest period carrying data for the current granularity. */
  const empPeriod = useMemo(() => {
    let best: { sort: string; label: string } | null = null;
    for (const b of active?.buckets ?? []) {
      if (b.g !== granularity || !inPeriod(b.sort)) continue;
      if (department !== ALL && b.department !== department) continue;
      if (unit !== ALL && b.unit !== unit) continue;
      if (!best || b.sort > best.sort) best = { sort: b.sort, label: b.label };
    }
    return best;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- inPeriod reads `period`
  }, [active, granularity, department, unit, period?.from, period?.to]);

  const employeeRows = useMemo<EmployeeRow[]>(() => {
    if (!employeeWise || !empPeriod || !active) return [];
    const map = new Map<string, EmployeeRow>();
    for (const b of active.buckets) {
      if (b.g !== granularity || b.sort !== empPeriod.sort) continue;
      if (department !== ALL && b.department !== department) continue;
      if (unit !== ALL && b.unit !== unit) continue;
      let r = map.get(b.employee);
      if (!r) {
        r = {
          label: shortLabel(b.employee),
          full: b.employee,
          sort: b.employee,
          present: 0, absent: 0, other: 0, counted: 0, rate: 0,
        };
        map.set(b.employee, r);
      }
      r.present += b.present;
      r.absent += b.absent;
      r.counted += b.counted;
    }
    return Array.from(map.values())
      .sort((a, b) => b.counted - a.counted || (a.full < b.full ? -1 : 1))
      .map((r) => ({
        ...r,
        rate: r.counted > 0 ? Number(((r.present / r.counted) * 100).toFixed(1)) : 0,
        other: r.counted - r.present - r.absent,
      }));
  }, [employeeWise, empPeriod, active, granularity, department, unit]);

  const plotRows: ChartRow[] = employeeWise ? employeeRows : chartData;

  /** Totals behind the legend — the view's whole story in one line. */
  const totals = useMemo(
    () =>
      plotRows.reduce(
        (t, r) => ({
          present: t.present + r.present,
          absent: t.absent + r.absent,
          other: t.other + r.other,
          counted: t.counted + r.counted,
        }),
        { present: 0, absent: 0, other: 0, counted: 0 }
      ),
    [plotRows]
  );
  const avgRate =
    totals.counted > 0 ? Number(((totals.present / totals.counted) * 100).toFixed(1)) : null;

  /** Week buckets read better as a range ("Oct 5–11") than a lone start date. */
  const empPeriodLabel = empPeriod
    ? granularity === 'week'
      ? (weekRangeLabel(empPeriod.sort) ?? empPeriod.label)
      : empPeriod.label
    : null;

  /** Breakdown of the clicked period, grouped by the current dimension. */
  const detailRows = useMemo(() => {
    if (!selected || !active) return [];
    const map = new Map<string, { name: string; present: number; absent: number; counted: number }>();
    for (const b of active.buckets) {
      if (b.g !== granularity || b.sort !== selected.sort) continue;
      if (department !== ALL && b.department !== department) continue;
      if (unit !== ALL && b.unit !== unit) continue;
      if (employee !== ALL && b.employee !== employee) continue;
      const key = b[dimension];
      let r = map.get(key);
      if (!r) {
        r = { name: key, present: 0, absent: 0, counted: 0 };
        map.set(key, r);
      }
      r.present += b.present;
      r.absent += b.absent;
      r.counted += b.counted;
    }
    return Array.from(map.values()).sort((a, b) => b.counted - a.counted);
  }, [selected, active, granularity, department, unit, employee, dimension]);

  // Rows the user has expanded in the detail dialog to see employee splits.
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());

  const openDetail = (row: ChartRow | null) => {
    setSelected(row);
    setExpanded(new Set());
  };

  const toggleExpand = (name: string) => {
    if (dimension === 'employee') return;
    loadEmployees(); // expansion needs the employee-grouped buckets
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };

  /** Employee-level attendance inside each expanded department/unit row. */
  const expandedEmployees = useMemo(() => {
    const map = new Map<string, Array<{ name: string; present: number; absent: number; counted: number }>>();
    if (!selected || !byEmployee || expanded.size === 0 || dimension === 'employee') return map;
    const group = new Map<string, Map<string, { name: string; present: number; absent: number; counted: number }>>();
    for (const b of byEmployee.buckets) {
      if (b.g !== granularity || b.sort !== selected.sort) continue;
      if (department !== ALL && b.department !== department) continue;
      if (unit !== ALL && b.unit !== unit) continue;
      const rowKey = b[dimension];
      if (!expanded.has(rowKey)) continue;
      let perEmp = group.get(rowKey);
      if (!perEmp) {
        perEmp = new Map();
        group.set(rowKey, perEmp);
      }
      let r = perEmp.get(b.employee);
      if (!r) {
        r = { name: b.employee, present: 0, absent: 0, counted: 0 };
        perEmp.set(b.employee, r);
      }
      r.present += b.present;
      r.absent += b.absent;
      r.counted += b.counted;
    }
    for (const [k, m] of group) {
      map.set(k, Array.from(m.values()).sort((a, b) => b.counted - a.counted));
    }
    return map;
  }, [selected, byEmployee, expanded, granularity, department, unit, dimension]);

  // Consolidated employee × day register for a clicked week bar — 7 parallel
  // calls to the existing daily endpoint, re-fetched per week key.
  const [register, setRegister] = useState<
    | { key: string; days: Array<{ date: string; label: string }>; rows: RegRow[] }
    | { key: string; error: string }
    | null
  >(null);
  const registerFetchedFor = useRef<string | null>(null);

  useEffect(() => {
    if (!selected || granularity !== 'week' || registerFetchedFor.current === selected.sort) return;
    registerFetchedFor.current = selected.sort;
    const key = selected.sort;
    const start = new Date(`${key}T00:00:00Z`);
    const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const dates = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(start);
      d.setUTCDate(d.getUTCDate() + i);
      return d.toISOString().slice(0, 10);
    });
    Promise.all(
      dates.map((d) =>
        fetch(`/api/workforce/attendance/daily?date=${d}`).then(async (res) => {
          if (!res.ok) {
            const body = await res.json().catch(() => ({}));
            throw new Error(body.error ?? `Request failed (${res.status})`);
          }
          const json = await res.json();
          // Late-in after the shift grace, as Daily Attendance shows it.
          return ((json.data ?? []) as Array<DailyApiRow & { lateAfterGraceMinutes?: number }>).map((r) => ({ ...r, lateMinutes: r.lateAfterGraceMinutes ?? r.lateMinutes }));
        })
      )
    )
      .then((dayRows) => {
        const days = dates.map((d) => ({
          date: d,
          label: `${DOW[new Date(`${d}T00:00:00Z`).getUTCDay()]} ${Number(d.slice(8))}`,
        }));
        const empMap = new Map<string, RegRow>();
        dayRows.forEach((rows, dayIdx) => {
          for (const r of rows) {
            const code = empId(r.employee);
            const full = [r.employee?.firstName, r.employee?.lastName].filter(Boolean).join(' ');
            const name = code && full ? `${code} · ${full}` : code || full || 'Unknown';
            let row = empMap.get(name);
            if (!row) {
              row = { name, cells: Array.from({ length: 7 }, () => REG_NONE), present: 0, absent: 0 };
              empMap.set(name, row);
            }
            const cell = regCell(r.status, r.lateMinutes);
            row.cells[dayIdx] = cell;
            if (cell.letter === 'P') row.present += 1;
            if (cell.letter === 'A') row.absent += 1;
          }
        });
        const rows = Array.from(empMap.values()).sort((a, b) => a.name.localeCompare(b.name));
        setRegister({ key, days, rows });
      })
      .catch((e) =>
        setRegister({ key, error: e instanceof Error ? e.message : 'Could not load the week register' })
      );
  }, [selected, granularity]);

  // A symmetric domain keeps the zero line centred: the tallest upper band
  // (present) and the tallest lower column (absent + leave/other) share one
  // scale, and the padding leaves room for the capsule gaps.
  // Asymmetric domain (reference: +300 up, -100 down): present and
  // absent+leave each get their own nice-rounded ceiling, so a small absent
  // count isn't squeezed into half the plot.
  const niceMax = (max: number) => {
    const padded = max * 1.15;
    if (max === 0) return 4;
    if (padded <= 5) return Math.max(2, Math.ceil(padded));
    if (padded <= 10) return Math.ceil(padded / 2) * 2;
    if (padded <= 50) return Math.ceil(padded / 10) * 10;
    if (padded <= 100) return Math.ceil(padded / 25) * 25;
    if (padded <= 500) return Math.ceil(padded / 50) * 50;
    return Math.ceil(padded / 100) * 100;
  };
  const upMax = useMemo(() => niceMax(plotRows.reduce((m, r) => Math.max(m, r.present), 0)), [plotRows]);
  const downMax = useMemo(
    () => niceMax(plotRows.reduce((m, r) => Math.max(m, r.absent + r.other), 0)),
    [plotRows]
  );
  const yTicks = (() => {
    const step = Math.max(1, Math.round(downMax / (downMax >= 50 ? 2 : 1)));
    const t: number[] = [];
    for (let v = -downMax; v <= upMax; v += step) t.push(v);
    if (!t.includes(0)) t.push(0);
    return t.sort((x, y) => x - y);
  })();

  /** Rows extended with the capsule values: present up, absent+leave folded
      into a single below-zero pill (dark). */
  const capsuleRows = useMemo(
    () =>
      plotRows.map((r) => ({
        ...r,
        presentUp: r.present,
        belowDown: -(r.absent + r.other),
      })),
    [plotRows]
  );

  return (
    <section className={bare ? 'flex flex-col' : 'flex flex-col card p-6'}>
      <div className="mb-1 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-[var(--text-primary)]">
            {GRANULARITY_TITLE[granularity]} Attendance Overview
          </h2>
          <p className="mt-0.5 text-xs text-[var(--text-muted)]">
            {employeeWise
              ? `${empPeriodLabel ? `${empPeriodLabel} · ` : ''}per employee · ${scopeLabel}`
              : `Present above · absent & leave below · ${scopeLabel}`}
          </p>
        </div>

        {period ? (
          <span className="rounded-md border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-secondary)]">
            {`${GRANULARITY_TITLE[granularity]} · ${period.from} → ${period.to}`}
          </span>
        ) : (
        <div className="inline-flex rounded-md border border-[var(--border-main)] bg-[var(--bg-subtle)] p-0.5">
          {(['week', 'month', 'year'] as const).map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => setGranularity(option)}
              className={`cursor-pointer rounded px-2.5 py-1 text-[11px] font-semibold capitalize transition-colors ${
                granularity === option
                  ? 'bg-[var(--primary)] text-white'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              {option}
            </button>
          ))}
        </div>
        )}
      </div>

      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-md border border-[var(--border-main)] bg-[var(--bg-subtle)] p-0.5">
            {(['department', 'unit', 'employee'] as const).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => {
                  setDimension(d);
                  // The employee filter belongs to the employee row set only.
                  if (d !== 'employee') setEmployee(ALL);
                }}
                className={`cursor-pointer rounded px-2 py-1 text-[11px] font-semibold capitalize transition-colors ${
                  dimension === d
                    ? 'bg-[var(--primary)] text-white'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                {d}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
          {dimension === 'employee' && (
            <select
              value={employee}
              onChange={(e) => setEmployee(e.target.value)}
              aria-label="Filter attendance by employee"
              disabled={loadingEmployees}
              className="h-7 max-w-[200px] cursor-pointer rounded-md border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2 text-[11px] font-semibold text-[var(--text-secondary)] outline-none focus:border-[var(--primary)] disabled:opacity-50"
            >
              <option value={ALL}>{loadingEmployees ? 'Loading…' : 'All Employees'}</option>
              {employees.map((e) => <option key={e} value={e}>{e}</option>)}
            </select>
          )}

          {dimension === 'employee' && employee !== ALL && (
            <button
              type="button"
              onClick={() => setEmployee(ALL)}
              className="h-7 cursor-pointer rounded-md border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2 text-[11px] font-semibold text-[var(--text-secondary)] transition-colors hover:border-[var(--primary)] hover:text-[var(--primary)]"
            >
              ← All employees
            </button>
          )}

          <select
            value={department}
            onChange={(e) => setDepartment(e.target.value)}
            aria-label="Filter attendance by department"
            className="h-7 cursor-pointer rounded-md border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2 text-[11px] font-semibold text-[var(--text-secondary)] outline-none focus:border-[var(--primary)]"
          >
            <option value={ALL}>All Departments</option>
            {departments.map((d) => (
              <option key={d} value={d}>{d}</option>
            ))}
          </select>

          <select
            value={unit}
            onChange={(e) => setUnit(e.target.value)}
            aria-label="Filter attendance by unit"
            className="h-7 cursor-pointer rounded-md border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2 text-[11px] font-semibold text-[var(--text-secondary)] outline-none focus:border-[var(--primary)]"
          >
            <option value={ALL}>All Units</option>
            {units.map((u) => (
              <option key={u} value={u}>{u}</option>
            ))}
          </select>
          </div>
      </div>

      <div className="mb-2 mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-[var(--border-main)] pt-2.5">
        <div className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: presentColor }} />
          <span className="text-xs text-[var(--text-secondary)]">
            Present <b className="font-semibold tabular-nums text-[var(--text-primary)]">{nf.format(totals.present)}</b>
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: absentColor }} />
          <span className="text-xs text-[var(--text-secondary)]">
            Absent <b className="font-semibold tabular-nums text-[var(--text-primary)]">{nf.format(totals.absent)}</b>
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: otherColor }} />
          <span className="text-xs text-[var(--text-secondary)]">
            Leave / Other <b className="font-semibold tabular-nums text-[var(--text-primary)]">{nf.format(totals.other)}</b>
          </span>
        </div>
        <span className="ml-auto text-[11px] tabular-nums text-[var(--text-muted)]">
          {avgRate != null ? `Avg ${avgRate}% · ` : ''}
          {nf.format(totals.counted)} marked
        </span>
      </div>

      {/* Shorter than a full-width chart would be: this card now shares its row
          with the live gauge, so the two stay close in height. */}
      {/* Height as an inline style, not an arbitrary Tailwind class:
          ResponsiveContainer measures its parent, so if that utility is ever
          missing from the generated CSS the container collapses to zero and
          the chart silently draws nothing. A style attribute cannot be
          purged. */}
      {employeeWise ? (
        loadingEmployees ? (
          <div
            className="flex items-center justify-center text-[12.5px] text-[var(--text-muted)]"
            style={{ height: 268 }}
          >
            Loading employees…
          </div>
        ) : employeeRows.length === 0 ? (
          <div
            className="flex items-center justify-center rounded-xl border border-dashed px-4 text-center text-[12.5px]"
            style={{ height: 268, borderColor: 'var(--border-main)', color: 'var(--text-muted)' }}
          >
            No attendance marked for {scopeLabel.toLowerCase()}
            {empPeriodLabel ? ` in ${empPeriodLabel}` : ''}.
          </div>
        ) : (
          // Long employee names read better sideways — one mirrored bar pair
          // per person, list scrolls when it outgrows the card. Clicking a
          // person drills into their period series.
          <div
            className={`chart-clickable max-h-[340px] overflow-y-auto ${
              employeeRows.length * 36 > 340 ? 'chart-scroll' : ''
            }`}
          >
            <div className="w-full" style={{ height: Math.max(268, employeeRows.length * 36) }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  layout="vertical"
                  data={capsuleRows}
                  margin={{ top: 4, right: 34, left: 34, bottom: 4 }}
                  barCategoryGap="30%"
                  stackOffset="sign"
                  onMouseLeave={() => setActiveIndex(null)}
                  onClick={(state) => {
                    // Whole-row click: anywhere across the person's row drills
                    // into them — the bars themselves are often thin slivers.
                    const i = Number((state as { activeTooltipIndex?: unknown })?.activeTooltipIndex);
                    const r = Number.isInteger(i) ? employeeRows[i] : undefined;
                    if (r) setEmployee(r.full ?? r.label);
                  }}
                >
                  <XAxis
                    type="number"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fill: 'var(--text-muted)', fontSize: 12 }}
                    tickFormatter={(v: number) => String(Math.abs(Math.round(v)))}
                    domain={[-downMax, upMax]}
                    ticks={yTicks}
                    padding={{ left: 14, right: 14 }}
                    allowDataOverflow
                  />
                  <YAxis
                    type="category"
                    dataKey="label"
                    width={204}
                    axisLine={false}
                    tickLine={false}
                    tick={(props) => <EmployeeTick {...props} rows={employeeRows} />}
                    interval={0}
                  />
                  <ReferenceLine x={0} stroke="var(--border-main)" strokeWidth={1.25} />
                  <Tooltip
                    cursor={{ fill: 'var(--bg-hover)' }}
                    shared
                    isAnimationActive={false}
                    content={(props) => (
                      <OverviewTooltip
                        active={props.active}
                        payload={props.payload as unknown as Array<{ payload?: ChartRow }>}
                        presentColor={presentColor}
                        absentColor={absentColor}
                        otherColor={otherColor}
                      />
                    )}
                  />
                  <Bar
                    dataKey="presentUp"
                    name="Present"
                    stackId="mirror"
                    className="grow-x"
                    fill={presentColor}
                    maxBarSize={16}
                    shape={<CapsuleBar />}
                    {...BAR_ANIMATION}
                    onMouseEnter={(_, index) => setActiveIndex(index)}
                  >
                    <LabelList
                      dataKey="presentUp"
                      position="right"
                      content={renderBarLabel('right', '#fff')}
                    />
                    {employeeRows.map((_, index) => (
                      <Cell
                        key={`present-${index}`}
                        fill={presentColor}
                        fillOpacity={activeIndex == null || activeIndex === index ? 1 : 0.28}
                      />
                    ))}
                  </Bar>
                  <Bar
                    dataKey="belowDown"
                    name="Absent + Leave"
                    stackId="mirror"
                    className="grow-left"
                    fill={belowColor}
                    maxBarSize={16}
                    shape={<CapsuleBar />}
                    {...BAR_ANIMATION_STAGGER}
                    onMouseEnter={(_, index) => setActiveIndex(index)}
                  >
                    <LabelList
                      dataKey="belowDown"
                      position="left"
                      content={renderBarLabel('left', '#fff')}
                    />
                    {employeeRows.map((_, index) => (
                      <Cell
                        key={`below-${index}`}
                        fill={belowColor}
                        fillOpacity={activeIndex == null || activeIndex === index ? 1 : 0.28}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )
      ) : (
        <div className="chart-clickable w-full" style={{ height: 440 }}>
          {chartData.length === 0 ? (
            <div className="flex h-full items-center justify-center rounded-xl border border-dashed px-4 text-center text-[12.5px]"
                 style={{ borderColor: 'var(--border-main)', color: 'var(--text-muted)' }}>
              No attendance marked for {scopeLabel.toLowerCase()} in this period.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={capsuleRows}
                margin={{ top: 20, right: 8, left: 4, bottom: 4 }}
                barCategoryGap="30%"
                stackOffset="sign"
                onMouseMove={(state) => {
                  const i = Number((state as { activeTooltipIndex?: unknown })?.activeTooltipIndex);
                  setActiveIndex(Number.isInteger(i) ? i : null);
                }}
                onMouseLeave={() => setActiveIndex(null)}
                onClick={(state) => {
                  // Whole-band click: anywhere in the period column opens the
                  // breakdown — no pixel-perfect bar hit needed.
                  const i = Number((state as { activeTooltipIndex?: unknown })?.activeTooltipIndex);
                  if (Number.isInteger(i)) openDetail(chartData[i] ?? null);
                }}
              >
                <CartesianGrid
                  vertical={false}
                  stroke="var(--border-main)"
                  strokeDasharray="3 6"
                  strokeOpacity={0.55}
                />
                <XAxis
                  dataKey="label"
                  axisLine={false}
                  tickLine={false}
                  tick={(props) => (
                    <PeriodTick
                      {...props}
                      activeLabel={activeIndex != null ? (capsuleRows[activeIndex]?.label ?? null) : null}
                    />
                  )}
                />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: 'var(--text-muted)', fontSize: 12 }}
                  // The lower half counts absences, so it reads as a magnitude
                  // rather than a negative number of people.
                  tickFormatter={(v: number) => String(Math.abs(Math.round(v)))}
                  domain={[-downMax, upMax]}
                  ticks={yTicks}
                  width={42}
                  allowDataOverflow
                />
                <ReferenceLine y={0} stroke="var(--border-main)" strokeWidth={1.25} />
                <Tooltip
                  cursor={false}
                  shared
                  isAnimationActive={false}
                  content={(props) => (
                    <OverviewTooltip
                      active={props.active}
                      payload={props.payload as unknown as Array<{ payload?: ChartRow }>}
                      presentColor={presentColor}
                      absentColor={absentColor}
                      otherColor={otherColor}
                    />
                  )}
                />
                <Bar
                  dataKey="presentUp"
                  name="Present"
                  stackId="mirror"
                  fill={presentColor}
                  maxBarSize={68}
                  shape={<CapsuleBar />}
                  {...BAR_ANIMATION}
                  onMouseEnter={(_, index) => setActiveIndex(index)}
                >
                  <LabelList
                    dataKey="presentUp"
                    position="top"
                    content={renderBarLabel('top', '#fff')}
                  />
                  {capsuleRows.map((_, index) => {
                    const on = activeIndex === index;
                    return (
                      <Cell
                        key={`present-${index}`}
                        fill={on ? `color-mix(in srgb, ${presentColor} 82%, white)` : presentColor}
                        stroke={on ? presentColor : undefined}
                        strokeWidth={on ? 3 : 0}
                        strokeOpacity={0.3}
                      />
                    );
                  })}
                </Bar>
                <Bar
                  dataKey="belowDown"
                  name="Absent + Leave"
                  stackId="mirror"
                  className="grow-down"
                  fill={belowColor}
                  maxBarSize={68}
                  shape={<CapsuleBar />}
                  {...BAR_ANIMATION_STAGGER}
                  onMouseEnter={(_, index) => setActiveIndex(index)}
                >
                  <LabelList
                    dataKey="belowDown"
                    position="bottom"
                    content={renderBarLabel('bottom', '#fff')}
                  />
                  {capsuleRows.map((_, index) => {
                    const on = activeIndex === index;
                    return (
                      <Cell
                        key={`below-${index}`}
                        fill={belowColor}
                        stroke={on ? 'var(--text-muted)' : undefined}
                        strokeWidth={on ? 3 : 0}
                        strokeOpacity={0.45}
                      />
                    );
                  })}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      )}

      {/* Clicked-period breakdown, grouped by the active dimension. */}
      <OverlayModal
        open={selected != null}
        onClose={() => setSelected(null)}
        title={selected ? `${selected.label} attendance` : 'Attendance'}
        subtitle={`${GRANULARITY_TITLE[granularity]} view · by ${dimension} · ${scopeLabel}${dimension !== 'employee' ? ' · click a row for employees' : ''}`}
        size="lg"
      >
        {detailRows.length === 0 ? (
          <p className="pb-6 text-[12.5px] text-[var(--text-muted)]">
            No marked rows in this period.
          </p>
        ) : (
          <table className="w-full text-[12.5px]">
            <thead>
              <tr
                className="border-b text-left text-[11px] uppercase tracking-wide"
                style={{ borderColor: 'var(--border-main)', color: 'var(--text-muted)' }}
              >
                <th className="pb-2 font-semibold capitalize">{dimension}</th>
                <th className="pb-2 text-right font-semibold">Present</th>
                <th className="pb-2 text-right font-semibold">Absent</th>
                <th className="pb-2 text-right font-semibold">Leave / Other</th>
                <th className="pb-2 text-right font-semibold">Marked</th>
                <th className="pb-2 text-right font-semibold">Rate</th>
              </tr>
            </thead>
            <tbody>
              {detailRows.map((r) => {
                const isOpen = expanded.has(r.name);
                const expandable = dimension !== 'employee';
                const subs = expandedEmployees.get(r.name) ?? [];
                return (
                  <Fragment key={r.name}>
                    <tr
                      onClick={expandable ? () => toggleExpand(r.name) : undefined}
                      className={`border-b last:border-b-0 ${expandable ? 'cursor-pointer hover:bg-[var(--bg-hover)]' : ''}`}
                      style={{ borderColor: 'var(--border-main)' }}
                    >
                      <td className="py-2.5 pr-3 font-medium" style={{ color: 'var(--text-primary)' }}>
                        <span className="inline-flex items-center gap-1.5">
                          {expandable && (
                            <ChevronRight
                              className={`h-3.5 w-3.5 shrink-0 transition-transform ${isOpen ? 'rotate-90' : ''}`}
                              style={{ color: 'var(--text-muted)' }}
                            />
                          )}
                          {r.name}
                        </span>
                      </td>
                      <td className="py-2.5 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>
                        {nf.format(r.present)}
                      </td>
                      <td className="py-2.5 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>
                        {nf.format(r.absent)}
                      </td>
                      <td className="py-2.5 text-right tabular-nums" style={{ color: 'var(--text-muted)' }}>
                        {nf.format(r.counted - r.present - r.absent)}
                      </td>
                      <td className="py-2.5 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>
                        {nf.format(r.counted)}
                      </td>
                      <td className="py-2.5 text-right font-semibold tabular-nums" style={{ color: 'var(--text-primary)' }}>
                        {r.counted > 0 ? `${((r.present / r.counted) * 100).toFixed(1)}%` : '—'}
                      </td>
                    </tr>
                    {isOpen && loadingEmployees && !byEmployee && (
                      <tr className="border-b last:border-b-0" style={{ borderColor: 'var(--border-main)' }}>
                        <td colSpan={6} className="pb-3 pl-10 pt-0 text-[11.5px] text-[var(--text-muted)]">
                          Loading employees…
                        </td>
                      </tr>
                    )}
                    {isOpen && !(!byEmployee && loadingEmployees) && subs.length === 0 && (
                      <tr className="border-b last:border-b-0" style={{ borderColor: 'var(--border-main)' }}>
                        <td colSpan={6} className="pb-3 pl-10 pt-0 text-[11.5px] text-[var(--text-muted)]">
                          No employee records in this period.
                        </td>
                      </tr>
                    )}
                    {isOpen &&
                      // Real <tr>s in the same table — the columns stay aligned
                      // with the headers, which a nested table cannot do.
                      subs.map((s) => (
                        <tr
                          key={s.name}
                          onClick={() => {
                            setDimension('employee');
                            setEmployee(s.name);
                            setSelected(null);
                          }}
                          title={`View ${s.name}'s trend`}
                          className="cursor-pointer border-b bg-[var(--bg-subtle)] text-[12px] last:border-b-0 transition-colors hover:bg-[var(--bg-hover)]"
                          style={{ borderColor: 'var(--border-main)' }}
                        >
                          <td className="py-1.5 pl-10 pr-3" style={{ color: 'var(--text-secondary)' }}>
                            {s.name}
                          </td>
                          <td className="py-1.5 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>
                            {nf.format(s.present)}
                          </td>
                          <td className="py-1.5 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>
                            {nf.format(s.absent)}
                          </td>
                          <td className="py-1.5 text-right tabular-nums" style={{ color: 'var(--text-muted)' }}>
                            {nf.format(s.counted - s.present - s.absent)}
                          </td>
                          <td className="py-1.5 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>
                            {nf.format(s.counted)}
                          </td>
                          <td className="py-1.5 text-right font-semibold tabular-nums" style={{ color: 'var(--text-primary)' }}>
                            {s.counted > 0 ? `${((s.present / s.counted) * 100).toFixed(1)}%` : '—'}
                          </td>
                        </tr>
                      ))}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        )}
        {granularity === 'week' && selected && (
          <div className="py-3">
            <p
              className="mb-2 text-[11px] font-semibold uppercase tracking-wide"
              style={{ color: 'var(--text-muted)' }}
            >
              Week register · all employees
            </p>
            {!register || register.key !== selected.sort ? (
              <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                Loading week register…
              </p>
            ) : 'error' in register ? (
              <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>{register.error}</p>
            ) : register.rows.length === 0 ? (
              <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                No attendance records this week.
              </p>
            ) : (
              <>
                <div
                  className="overflow-x-auto rounded-xl border"
                  style={{ borderColor: 'var(--border-main)' }}
                >
                  <table className="w-full border-collapse text-[11.5px]">
                    <thead>
                      <tr
                        className="border-b"
                        style={{ borderColor: 'var(--border-main)', color: 'var(--text-muted)' }}
                      >
                        <th className="px-2.5 py-2 text-left font-semibold">Employee</th>
                        {register.days.map((d) => (
                          <th key={d.date} className="whitespace-nowrap px-1 py-2 text-center font-semibold">
                            {d.label}
                          </th>
                        ))}
                        <th className="px-2 py-2 text-center font-semibold">P</th>
                        <th className="px-2 py-2 text-center font-semibold">A</th>
                      </tr>
                    </thead>
                    <tbody>
                      {register.rows.map((r) => (
                        <tr
                          key={r.name}
                          className="border-b last:border-b-0"
                          style={{ borderColor: 'var(--border-main)' }}
                        >
                          <td
                            className="whitespace-nowrap px-2.5 py-1.5 font-medium"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            {r.name}
                          </td>
                          {r.cells.map((c, i) => (
                            <td key={i} className="px-1 py-1.5 text-center">
                              <span
                                className="inline-flex h-[18px] w-[18px] items-center justify-center rounded-md text-[9.5px] font-bold"
                                style={{ background: c.color, color: c.fg }}
                                title={c.title}
                              >
                                {c.letter}
                              </span>
                            </td>
                          ))}
                          <td
                            className="px-2 py-1.5 text-center font-semibold tabular-nums"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            {r.present}
                          </td>
                          <td
                            className="px-2 py-1.5 text-center tabular-nums"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            {r.absent}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="mt-2 text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                  P present · L leave / permission · A absent · W weekly-off · H holiday · O other ·
                  &nbsp;·&nbsp; no record
                </p>
              </>
            )}
          </div>
        )}
      </OverlayModal>
    </section>
  );
}
