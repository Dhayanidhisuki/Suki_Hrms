"use client";

/**
 * Two non-axis alternatives to a bar chart, for categorical counts:
 *
 * - ReportRankedList — every category on its own row, largest first: name,
 *   a capsule meter scaled to the biggest row, the count and its share. No
 *   axis, and no tick label ever gets dropped the way a cramped bar chart's do.
 * - ReportShareBar — one segmented 100% bar with a legend carrying count and
 *   share, for a handful of categories where the point is the split.
 *
 * - ReportTreemap — tile area is the count, so a long tail of categories reads
 *   at a glance in a compact box (Recharts; names truncate inside small tiles
 *   and are always in the tooltip).
 *
 * Plain markup + theme CSS variables, so they follow light/dark and the
 * accent like the rest of the dashboard. Use inside <ReportChartCard>, which
 * gives them a definite height (the list scrolls inside it if it overflows).
 */

import { ResponsiveContainer, Tooltip, Treemap } from "recharts";
import { accentRamp, tooltipStyle, useAccent } from "./ReportCharts";

type Row = Record<string, unknown>;

const num = (v: unknown) => Number(v) || 0;

function NoData() {
  return (
    <div className="flex h-full items-center justify-center text-sm text-[var(--text-muted)]">
      No chart data available
    </div>
  );
}

export function ReportRankedList({
  data,
  labelKey,
  valueKey = "count",
  color,
  unit,
}: {
  data: Row[];
  labelKey: string;
  valueKey?: string;
  color?: string;
  /** Singular word shown after the count in the tooltip, e.g. "employee". */
  unit?: string;
}) {
  const accent = useAccent();
  const fill = color ?? accent;
  const rows = [...data]
    .map((r) => ({ label: String(r[labelKey] ?? "—"), value: num(r[valueKey]) }))
    .sort((a, b) => b.value - a.value);
  const total = rows.reduce((s, r) => s + r.value, 0);
  const max = rows[0]?.value ?? 0;

  if (rows.length === 0 || total <= 0) return <NoData />;

  return (
    <ul className="flex h-full flex-col gap-2 overflow-y-auto pr-1">
      {rows.map((r) => {
        const share = Math.round((r.value / total) * 100);
        return (
          <li
            key={r.label}
            className="grid grid-cols-[minmax(0,9.5rem)_1fr_auto] items-center gap-3"
            title={`${r.label}: ${r.value.toLocaleString()}${unit ? ` ${unit}${r.value === 1 ? "" : "s"}` : ""} (${share}%)`}
          >
            <span className="truncate text-xs text-[var(--text-secondary)]">{r.label}</span>
            <span className="h-2.5 overflow-hidden rounded-full bg-[var(--bg-subtle)]">
              <span
                className="block h-full rounded-full transition-[width] duration-500 ease-out"
                style={{ width: `${max ? Math.max((r.value / max) * 100, 3) : 0}%`, backgroundColor: fill }}
              />
            </span>
            <span className="flex items-baseline gap-1.5 tabular-nums">
              <span className="text-xs font-semibold text-[var(--text-primary)]">{r.value.toLocaleString()}</span>
              <span className="w-9 text-right text-[10px] text-[var(--text-muted)]">{share}%</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export function ReportShareBar({
  data,
  labelKey,
  valueKey = "count",
  colors,
  shades = false,
}: {
  data: Row[];
  labelKey: string;
  valueKey?: string;
  /** Segment colours in order; defaults to the accent then a fixed set. */
  colors?: string[];
  /** Colour every segment as a shade of the active theme colour instead of fixed hues. */
  shades?: boolean;
}) {
  const accent = useAccent();
  const rows = [...data]
    .map((r) => ({ label: String(r[labelKey] ?? "—"), value: num(r[valueKey]) }))
    .filter((r) => r.value > 0)
    .sort((a, b) => b.value - a.value);
  const palette = colors ?? (shades ? accentRamp(accent, rows.length) : [accent, "#38bdf8", "#f59e0b", "#a78bfa", "#f43f5e", "#10b981"]);
  const total = rows.reduce((s, r) => s + r.value, 0);

  if (rows.length === 0 || total <= 0) return <NoData />;

  return (
    <div className="flex h-full flex-col justify-center gap-6">
      <div className="flex items-end gap-2">
        <span className="text-4xl font-bold leading-none tracking-tight tabular-nums text-[var(--text-primary)]">
          {total.toLocaleString()}
        </span>
        <span className="pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">total</span>
      </div>

      <div className="flex h-5 w-full gap-1 overflow-hidden rounded-full" role="img" aria-label="Share by category">
        {rows.map((r, i) => (
          <span
            key={r.label}
            className="h-full rounded-full transition-[flex-grow] duration-500 ease-out"
            style={{ flexGrow: r.value, flexBasis: 0, minWidth: 6, backgroundColor: palette[i % palette.length] }}
            title={`${r.label}: ${r.value.toLocaleString()} (${Math.round((r.value / total) * 100)}%)`}
          />
        ))}
      </div>

      <ul className="grid gap-2.5 sm:grid-cols-2">
        {rows.map((r, i) => (
          <li key={r.label} className="flex items-center gap-2.5">
            <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: palette[i % palette.length] }} />
            <span className="min-w-0 flex-1 truncate text-xs text-[var(--text-secondary)]">{r.label}</span>
            <span className="text-xs font-semibold tabular-nums text-[var(--text-primary)]">{r.value.toLocaleString()}</span>
            <span className="w-9 text-right text-[10px] tabular-nums text-[var(--text-muted)]">
              {Math.round((r.value / total) * 100)}%
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

interface TileProps {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  name?: string;
  value?: number;
  index?: number;
  total?: number;
  fill?: string;
  count?: number;
  depth?: number;
}

/** One treemap tile: rounded, accent-filled (fading with rank), name + count when it fits. */
function Tile({ x = 0, y = 0, width = 0, height = 0, name = "", value = 0, index = 0, fill = "#000", count = 1, depth = 1 }: TileProps) {
  if (depth === 0 || width <= 0 || height <= 0) return null; // the root node wraps the leaves
  const opacity = Math.max(0.55, 1 - (index / Math.max(count, 1)) * 0.5);
  const roomForName = width > 64 && height > 38;
  const roomForCount = width > 26 && height > 22;
  const chars = Math.max(Math.floor((width - 16) / 6.2), 3);
  const label = name.length > chars ? `${name.slice(0, Math.max(chars - 1, 1))}…` : name;
  return (
    <g>
      <rect x={x + 1.5} y={y + 1.5} width={Math.max(width - 3, 0)} height={Math.max(height - 3, 0)} rx={10} ry={10} fill={fill} fillOpacity={opacity} />
      {roomForCount && (
        <text x={x + 10} y={y + 20} fill="#fff" style={{ fontSize: 15, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>
          {value.toLocaleString()}
        </text>
      )}
      {roomForName && (
        <text x={x + 10} y={y + 36} fill="#fff" fillOpacity={0.9} style={{ fontSize: 10.5, fontWeight: 500 }}>
          {label}
        </text>
      )}
      {/* Narrow, tall tile: the name runs bottom-to-top so it is still readable. */}
      {!roomForName && width > 20 && height > 56 && (
        <text
          x={x + width / 2 + 4}
          y={y + height - 8}
          transform={`rotate(-90 ${x + width / 2 + 4} ${y + height - 8})`}
          fill="#fff"
          fillOpacity={0.9}
          style={{ fontSize: 10, fontWeight: 500 }}
        >
          {name.length > Math.floor((height - 40) / 5.6) ? `${name.slice(0, Math.max(Math.floor((height - 40) / 5.6) - 1, 1))}…` : name}
        </text>
      )}
    </g>
  );
}

export function ReportTreemap({
  data,
  labelKey,
  valueKey = "count",
  color,
}: {
  data: Row[];
  labelKey: string;
  valueKey?: string;
  color?: string;
}) {
  const accent = useAccent();
  const fill = color ?? accent;
  const rows = [...data]
    .map((r) => ({ name: String(r[labelKey] ?? "—"), size: num(r[valueKey]) }))
    .filter((r) => r.size > 0)
    .sort((a, b) => b.size - a.size);
  const total = rows.reduce((s, r) => s + r.size, 0);

  if (rows.length === 0 || total <= 0) return <NoData />;

  return (
    <ResponsiveContainer width="100%" height="100%">
      <Treemap
        data={rows}
        dataKey="size"
        nameKey="name"
        stroke="none"
        isAnimationActive={false}
        content={<Tile fill={fill} count={rows.length} />}
      >
        <Tooltip
          contentStyle={tooltipStyle}
          formatter={(value) => {
            const n = typeof value === "number" ? value : Number(value) || 0;
            return [`${n.toLocaleString()} (${Math.round((n / total) * 100)}%)`, "Employees"];
          }}
        />
      </Treemap>
    </ResponsiveContainer>
  );
}
