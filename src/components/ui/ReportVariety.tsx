"use client";

/**
 * More ways to draw a count/amount per category than a plain bar, so dashboards
 * don't repeat one design. Same data conventions as ReportBarChart (rows plus
 * xKey / yKey, accent from the live theme, same tooltip chrome):
 *
 * - ReportLollipopChart — a thin stem ending in a dot; a lighter alternative to
 *   bars for many similar-sized values or a short time axis.
 * - ReportPieChart — solid pie with % labels; part-of-whole for ≤ 6 categories.
 * - ReportRadialChart — concentric arcs, longest = biggest; for 3–6 categories
 *   (statuses, types) where each reads as "how far round the dial".
 *
 * Pair with ReportRankedList / ReportShareBar / ReportTreemap (ReportRanked.tsx)
 * and the line/area/donut/bullet charts in ReportCharts.tsx.
 */

import { useState } from "react";
import {
  Bar,
  BarChart,
  Cell,
  Pie,
  PieChart,
  PolarAngleAxis,
  RadialBar,
  RadialBarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { CategoryTick, accentRamp, categoryAxisHeight, tooltipStyle, useAccent } from "./ReportCharts";

type Row = Record<string, unknown>;
const num = (v: unknown) => Number(v) || 0;
const tick = { fill: "var(--text-muted)", fontSize: 11 };

/** Fallback series colours after the accent — same hues the rest of the charts use. */
const SERIES = ["#38bdf8", "#f59e0b", "#a78bfa", "#10b981", "#f43f5e", "#64748b"];

function NoData() {
  return (
    <div className="flex h-full items-center justify-center text-sm text-[var(--text-muted)]">
      No chart data available
    </div>
  );
}

/* ───────────────────────── Lollipop ───────────────────────── */

interface LollipopShapeProps {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  fill?: string;
  opacity?: number;
}

/** Vertical stem from the baseline up to a dot at the value. */
function Lollipop({ x = 0, y = 0, width = 0, height = 0, fill = "#000", opacity = 1 }: LollipopShapeProps) {
  if (height <= 0) return null;
  const cx = x + width / 2;
  return (
    <g opacity={opacity}>
      <line x1={cx} x2={cx} y1={y + height} y2={y + 5} stroke={fill} strokeWidth={2.5} strokeLinecap="round" opacity={0.45} />
      <circle cx={cx} cy={y + 5} r={6} fill={fill} />
      <circle cx={cx} cy={y + 5} r={2.5} fill="var(--bg-card)" />
    </g>
  );
}

export function ReportLollipopChart({
  data,
  xKey = "name",
  yKey = "count",
  color,
  colorKey,
  seriesName,
  valueFormatter,
  axisFormatter,
  xTickAngle,
  xTickHeight,
  xTickFontSize,
  onBarClick,
}: {
  data: Row[];
  xKey?: string;
  yKey?: string;
  color?: string;
  /** Field holding each point's own colour. */
  colorKey?: string;
  seriesName?: string;
  valueFormatter?: (value: number, row?: Row) => string;
  axisFormatter?: (value: number) => string;
  xTickAngle?: number;
  xTickHeight?: number;
  xTickFontSize?: number;
  onBarClick?: (row: Row, index: number) => void;
}) {
  const accent = useAccent();
  const fill = color ?? accent;
  if (!data.length) return <NoData />;

  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart
        data={data}
        margin={{ top: 14, right: 16, left: -8, bottom: 4 }}
        barCategoryGap="30%"
        onClick={(state) => {
          const i = Number((state as { activeTooltipIndex?: unknown })?.activeTooltipIndex);
          if (onBarClick && Number.isInteger(i) && data[i] != null) onBarClick(data[i], i);
        }}
      >
        <XAxis
          dataKey={xKey}
          axisLine={false}
          tickLine={false}
          tick={<CategoryTick fontSize={xTickFontSize} rotateAngle={xTickAngle ?? -35} allLabels={data.map((r) => String(r[xKey] ?? ""))} />}
          height={categoryAxisHeight(data.map((r) => String(r[xKey] ?? "")), xTickHeight)}
          interval={0}
        />
        <YAxis axisLine={false} tickLine={false} tick={tick} allowDecimals={false} tickFormatter={axisFormatter} width={40} />
        <Tooltip
          cursor={{ fill: "var(--bg-hover)", opacity: 0.5 }}
          contentStyle={tooltipStyle}
          formatter={(value, _name, item) => {
            const n = typeof value === "number" ? value : Number(value) || 0;
            return [valueFormatter ? valueFormatter(n, (item as { payload?: Row })?.payload) : n.toLocaleString(), seriesName ?? "Value"];
          }}
        />
        <Bar dataKey={yKey} shape={<Lollipop />} isAnimationActive={false} cursor={onBarClick ? "pointer" : undefined}>
          {data.map((r, i) => (
            <Cell key={`lolli-${i}`} fill={(colorKey && (r[colorKey] as string)) || fill} />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

/* ───────────────────────── Pie ───────────────────────── */

export function ReportPieChart({
  data,
  nameKey = "name",
  valueKey = "value",
  colorKey,
  colors,
  shades = false,
  centerText,
  onSliceClick,
}: {
  data: Row[];
  nameKey?: string;
  valueKey?: string;
  /** Field holding each slice's own colour. */
  colorKey?: string;
  colors?: string[];
  /** Colour every slice as a shade of the active theme colour instead of fixed hues. */
  shades?: boolean;
  /** Optional caption under the chart, e.g. "47 employees". */
  centerText?: string;
  /** Receives the original data row (not the derived {name,value,color} shape). */
  onSliceClick?: (row: Row, index: number) => void;
}) {
  const accent = useAccent();
  const rows = data
    .map((r, i) => ({ name: String(r[nameKey] ?? "—"), value: num(r[valueKey]), color: colorKey ? (r[colorKey] as string | undefined) : undefined, sourceIndex: i }))
    .filter((r) => r.value > 0)
    .sort((a, b) => (shades ? b.value - a.value : 0));
  const palette = colors ?? (shades ? accentRamp(accent, rows.length) : [accent, ...SERIES]);
  const total = rows.reduce((s, r) => s + r.value, 0);
  if (rows.length === 0 || total <= 0) return <NoData />;

  return (
    <div className="flex h-full min-h-0 w-full flex-col">
      <div className="min-h-0 flex-1">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart margin={{ top: 8, right: 8, bottom: 8, left: 8 }}>
            <Pie
              data={rows}
              dataKey="value"
              nameKey="name"
              cx="50%"
              cy="50%"
              outerRadius="86%"
              startAngle={90}
              endAngle={-270}
              stroke="var(--bg-card)"
              strokeWidth={2}
              isAnimationActive={false}
              cursor={onSliceClick ? "pointer" : undefined}
              onClick={onSliceClick ? (_entry: unknown, index: number) => {
                const i = rows[index]?.sourceIndex;
                if (Number.isInteger(i) && data[i as number] != null) onSliceClick(data[i as number], i as number);
              } : undefined}
              label={({ percent, x, y }) =>
                (percent ?? 0) >= 0.06 ? (
                  <text x={x} y={y} fill="#fff" textAnchor="middle" dominantBaseline="central" style={{ fontSize: 11, fontWeight: 700 }}>
                    {Math.round((percent ?? 0) * 100)}%
                  </text>
                ) : null
              }
              labelLine={false}
            >
              {rows.map((r, i) => (
                <Cell key={`pie-${i}-${r.name}`} fill={r.color || palette[i % palette.length]} />
              ))}
            </Pie>
            <Tooltip
              contentStyle={tooltipStyle}
              formatter={(value, name) => {
                const n = typeof value === "number" ? value : Number(value) || 0;
                return [`${n.toLocaleString()} (${Math.round((n / total) * 100)}%)`, String(name)];
              }}
            />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <div className="flex shrink-0 flex-wrap items-center justify-center gap-x-4 gap-y-1 pt-1">
        {rows.map((r, i) => (
          <span key={`pie-legend-${i}-${r.name}`} className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
            <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: r.color || palette[i % palette.length] }} />
            {r.name} <span className="font-semibold tabular-nums text-[var(--text-secondary)]">{r.value.toLocaleString()}</span>
          </span>
        ))}
        {centerText && <span className="w-full text-center text-[10px] uppercase tracking-wider text-[var(--text-muted)]">{centerText}</span>}
      </div>
    </div>
  );
}

/* ───────────────────────── Radial bars ───────────────────────── */

export function ReportRadialChart({
  data,
  nameKey = "name",
  valueKey = "value",
  colorKey,
  colors,
}: {
  data: Row[];
  nameKey?: string;
  valueKey?: string;
  colorKey?: string;
  colors?: string[];
}) {
  const accent = useAccent();
  const palette = colors ?? [accent, ...SERIES];
  const [active, setActive] = useState<number | null>(null);
  const rows = data
    .map((r, i) => ({
      name: String(r[nameKey] ?? "—"),
      value: num(r[valueKey]),
      fill: (colorKey && (r[colorKey] as string)) || palette[i % palette.length],
    }))
    .filter((r) => r.value > 0)
    .sort((a, b) => b.value - a.value)
    .slice(0, 6);
  const max = rows[0]?.value ?? 0;
  const total = rows.reduce((s, r) => s + r.value, 0);
  if (rows.length === 0 || max <= 0) return <NoData />;

  return (
    <div className="flex h-full min-h-0 w-full flex-col">
      <div className="min-h-0 flex-1">
        <ResponsiveContainer width="100%" height="100%">
          <RadialBarChart data={rows} innerRadius="20%" outerRadius="100%" startAngle={90} endAngle={-270} barSize={11}>
            <PolarAngleAxis type="number" domain={[0, max]} tick={false} />
            <RadialBar
              dataKey="value"
              background={{ fill: "var(--bg-subtle)" }}
              cornerRadius={8}
              isAnimationActive={false}
              onMouseEnter={(_, i) => setActive(i)}
              onMouseLeave={() => setActive(null)}
            />
            <Tooltip
              contentStyle={tooltipStyle}
              formatter={(value, name) => {
                const n = typeof value === "number" ? value : Number(value) || 0;
                return [`${n.toLocaleString()} (${Math.round((n / total) * 100)}%)`, String(name)];
              }}
            />
          </RadialBarChart>
        </ResponsiveContainer>
      </div>
      <ul className="flex shrink-0 flex-wrap items-center justify-center gap-x-4 gap-y-1 pt-1">
        {rows.map((r, i) => (
          <li key={`radial-${i}-${r.name}`} className="inline-flex items-center gap-1.5 text-[11px]" style={{ opacity: active === null || active === i ? 1 : 0.45 }}>
            <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: r.fill }} />
            <span className="text-[var(--text-muted)]">{r.name}</span>
            <span className="font-semibold tabular-nums text-[var(--text-secondary)]">{r.value.toLocaleString()}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
