'use client';

import { useState, type CSSProperties } from 'react';
import fx from './FlagBars.module.css';

export interface FlagSeries {
  name: string;
  color?: string;
  values: number[];
}

/** Statuses listed in this order in the hover card and legend. */
const STACK_ORDER = ['Present', 'On Duty', 'Late', 'Early Out', 'Short Day', 'Half Day', 'Leave', 'Holiday', 'Off', 'Missing', 'Absent', 'LOP'];
const rank = (name: string) => {
  const i = STACK_ORDER.indexOf(name);
  return i < 0 ? STACK_ORDER.length : i;
};

/** Days that count as worked, and days that are not working days at all. */
const WORKED: Record<string, number> = { Present: 1, 'On Duty': 1, WFH: 1, Late: 1, 'Early Out': 1, 'Short Day': 1, 'Half Day': 0.5 };
// Shift Pending is still undecided, so it counts neither for nor against the rate.
const NON_WORKING = new Set(['Off', 'Holiday', 'Shift Pending']);
const TROUBLE = new Set(['LOP', 'Absent', 'Missing']);

/** Worked days ÷ working days for one period, as a whole percentage (null when there were no working days). */
function attendanceRate(series: FlagSeries[], i: number): number | null {
  let worked = 0;
  let working = 0;
  for (const s of series) {
    const v = s.values[i] ?? 0;
    if (!NON_WORKING.has(s.name)) working += v;
    worked += v * (WORKED[s.name] ?? 0);
  }
  return working > 0 ? Math.round((worked / working) * 100) : null;
}

/**
 * Attendance Flag Summary — headline figures (attendance rate, days worked,
 * leave, absent/LOP), then attendance % per period as a smooth trend line,
 * then the status totals. Hover a point for the day split; click it for the
 * full breakdown.
 */
export function FlagBars({
  columns,
  series,
  onSelect,
  focus,
  focusLabel,
}: {
  columns: string[];
  series: FlagSeries[];
  onSelect: (index: number) => void;
  /**
   * The period the page's month/year picker points at. The headline figures
   * and the legend count that period only; the trend line still shows every
   * period for comparison. Omit (or null) to count every column — used when
   * all columns already belong to the picked period (the weeks of one month).
   * -1 means the picked period has no attendance rows at all.
   */
  focus?: number | null;
  /** Shown above the headline so it is clear which period the figures cover. */
  focusLabel?: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const ordered = [...series].sort((a, b) => rank(a.name) - rank(b.name));
  const totals = columns.map((_, i) => ordered.reduce((sum, s) => sum + (s.values[i] ?? 0), 0));
  const inFocus = (values: number[]) =>
    focus == null ? values.reduce((a, b) => a + b, 0) : focus >= 0 ? (values[focus] ?? 0) : 0;
  const grand = ordered.map((s) => ({ ...s, total: inFocus(s.values) })).filter((s) => s.total > 0);

  if (columns.length === 0) {
    return (
      <p className="py-12 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
        No attendance recorded for this period yet.
      </p>
    );
  }

  // Headline: the picked period's rate, plus the figures people look for.
  // Days worked uses the same weights as the rate (a half day is half a day
  // worked), so the two always agree.
  const overall = attendanceRate(grand.map((s) => ({ ...s, values: [s.total] })), 0);
  const sumOf = (...names: string[]) => grand.filter((s) => names.includes(s.name)).reduce((n, s) => n + s.total, 0);
  const worked = grand.reduce((n, s) => n + s.total * (WORKED[s.name] ?? 0), 0);
  const headline = [
    { label: 'Days worked', value: worked, color: 'var(--color-info)' },
    { label: 'Leave', value: sumOf('Leave'), color: '#a855f7' },
    { label: 'Absent / LOP', value: sumOf('Absent', 'LOP'), color: 'var(--color-danger)' },
    { label: 'Missing punch', value: sumOf('Missing'), color: '#ec4899' },
  ];

  return (
    <div>
      {focusLabel && (
        <p className="mb-2 text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
          {focusLabel}
        </p>
      )}
      <div className={fx.headline}>
        <div className={fx.rate} style={{ '--pct': overall ?? 0 } as CSSProperties}>
          <span className={fx.ring} aria-hidden />
          <span>
            <b>{overall == null ? '—' : `${overall}%`}</b>
            <small>Attendance rate</small>
          </span>
        </div>
        {headline.map((h) => (
          <div key={h.label} className={fx.stat}>
            <b style={{ color: h.color }}>{h.value}</b>
            <small>{h.label}</small>
          </div>
        ))}
      </div>

      <TrendLine columns={columns} series={ordered} totals={totals} hover={hover} setHover={setHover} onSelect={onSelect} />

      <div className={fx.legend}>
        {grand.map((s) => (
          <span key={s.name} className={fx.chip}>
            <i style={{ backgroundColor: s.color ?? 'var(--text-muted)' }} />
            {s.name} <b>{s.total}</b>
          </span>
        ))}
      </div>
    </div>
  );
}

/** Smooth curve through the points (monotone cubic, so it never overshoots 100%). */
function smoothPath(pts: { x: number; y: number }[]): string {
  if (pts.length === 0) return '';
  if (pts.length === 1) return `M${pts[0].x} ${pts[0].y}`;
  const n = pts.length;
  const dx = (i: number) => pts[i + 1].x - pts[i].x;
  const slope = (i: number) => (pts[i + 1].y - pts[i].y) / dx(i);
  const m: number[] = [];
  for (let i = 0; i < n; i++) {
    if (i === 0) m.push(slope(0));
    else if (i === n - 1) m.push(slope(n - 2));
    else {
      const a = slope(i - 1);
      const b = slope(i);
      m.push(a * b <= 0 ? 0 : (a + b) / 2);
    }
  }
  let d = `M${pts[0].x} ${pts[0].y}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx(i) / 3;
    d += ` C${pts[i].x + h} ${pts[i].y + m[i] * h}, ${pts[i + 1].x - h} ${pts[i + 1].y - m[i + 1] * h}, ${pts[i + 1].x} ${pts[i + 1].y}`;
  }
  return d;
}

const W = 1000;
const H = 200;
const PAD_X = 40;

/**
 * Attendance % per period as one smooth line with a soft fill. Each period
 * is a dot (red where the employee had LOP / absence); hover shows the day
 * split, click opens the breakdown. The line draws itself in on load and
 * whenever the range changes.
 */
function TrendLine({
  columns,
  series,
  totals,
  hover,
  setHover,
  onSelect,
}: {
  columns: string[];
  series: FlagSeries[];
  totals: number[];
  hover: number | null;
  setHover: (i: number | null) => void;
  onSelect: (index: number) => void;
}) {
  const rates = columns.map((_, i) => attendanceRate(series, i));
  const known = rates.filter((r): r is number => r != null);
  // Show the spread, not a flat line at the top: floor the scale near the lowest period.
  const floor = Math.max(0, Math.min(60, (known.length ? Math.min(...known) : 100) - 10));
  const n = columns.length;
  const xOf = (i: number) => (n === 1 ? W / 2 : PAD_X + (i * (W - PAD_X * 2)) / (n - 1));
  const yOf = (r: number) => 18 + (1 - (r - floor) / (100 - floor)) * (H - 30);
  const pts = rates
    .map((r, i) => (r == null ? null : { x: xOf(i), y: yOf(r), i, r }))
    .filter((p): p is { x: number; y: number; i: number; r: number } => p !== null);
  const line = smoothPath(pts);
  const area = pts.length > 1 ? `${line} L${pts[pts.length - 1].x} ${H} L${pts[0].x} ${H} Z` : '';
  const trouble = (i: number) => series.some((s) => TROUBLE.has(s.name) && (s.values[i] ?? 0) > 0);
  const guides = [...new Set([floor, Math.round((floor + 100) / 2), 100])];
  const pct = (v: number, of: number) => `${(v / of) * 100}%`;

  return (
    <div className={fx.trend} key={columns.join('|')} onMouseLeave={() => setHover(null)}>
      <div className={fx.plot}>
        {guides.map((g) => (
          <span key={g} className={fx.guide} style={{ top: pct(yOf(g), H) }}>
            <em>{g}%</em>
          </span>
        ))}
        <svg className={fx.svg} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden>
          <defs>
            <linearGradient id="flag-area" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="var(--primary)" stopOpacity="0.3" />
              <stop offset="1" stopColor="var(--primary)" stopOpacity="0" />
            </linearGradient>
          </defs>
          {area && <path className={fx.area} d={area} fill="url(#flag-area)" />}
          {line && <path className={fx.line} d={line} pathLength={1} />}
        </svg>
        {hover !== null && <span className={fx.cursor} style={{ left: pct(xOf(hover), W) }} />}
        {pts.map((p) => (
          <button
            key={p.i}
            type="button"
            className={`${fx.point} ${trouble(p.i) ? fx.bad : ''} ${hover === p.i ? fx.on : ''}`}
            style={{ left: pct(p.x, W), top: pct(p.y, H), '--i': p.i } as CSSProperties}
            onMouseEnter={() => setHover(p.i)}
            onFocus={() => setHover(p.i)}
            onBlur={() => setHover(null)}
            onClick={() => onSelect(p.i)}
            aria-label={`${columns[p.i]}: attendance ${p.r}%, ${totals[p.i]} days. Open breakdown`}
          >
            <span className={fx.value}>{p.r}%</span>
          </button>
        ))}
        {hover !== null && (
          <span
            className={`${fx.tip} ${hover > (n - 1) / 2 ? fx.tipLeft : ''}`}
            // Right-hand points open the card to their left, so it never covers the next point.
            style={hover > (n - 1) / 2 ? { right: pct(W - xOf(hover), W) } : { left: pct(xOf(hover), W) }}
            role="tooltip"
          >
            <b>{columns[hover]}</b>
            {series
              .filter((s) => s.values[hover])
              .map((s) => (
                <span key={s.name} className={fx.tipRow}>
                  <i style={{ backgroundColor: s.color ?? 'var(--text-muted)' }} />
                  {s.name}
                  <em>{s.values[hover]}</em>
                </span>
              ))}
            <span className={fx.tipTotal}>
              Total <em>{totals[hover]} days</em>
            </span>
          </span>
        )}
      </div>
      <div className={fx.axis}>
        {columns.map((label, i) => (
          <span key={label + i} style={{ left: pct(xOf(i), W) }} className={hover === i ? fx.axisOn : ''}>
            {label}
          </span>
        ))}
      </div>
    </div>
  );
}
