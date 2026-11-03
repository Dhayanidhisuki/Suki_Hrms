'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { ReportDonutChart } from './ReportCharts';
import { AutoHide } from './HiddenPanels';

/** Slice colours for donuts and chips, in order; matches the by-type look on the report summaries. */
export const BREAKDOWN_PALETTE = ['#7c8ae6', '#e8956a', '#8fd0f0', '#f2cf4f', '#b565d0', '#9aa5b1', '#34c38f', '#f46a6a'];
export const BREAKDOWN_GOOD = '#34c38f';
export const BREAKDOWN_WARN = '#f5b942';
export const BREAKDOWN_BAD = '#f46a6a';
export const BREAKDOWN_INFO = '#7c8ae6';
export const BREAKDOWN_MUTED = '#9aa5b1';

export interface BreakdownSegment {
  key: string;
  label: string;
  color: string;
}

export interface BreakdownRow {
  label: string;
  /** Total shown in the Total column (and used for sorting). */
  total: number;
  /** Per-segment values; the status-mix bar is drawn from these. */
  parts: Record<string, number>;
}

export interface BreakdownDimension {
  key: string;
  label: string;
  rows: BreakdownRow[];
}

/**
 * Counts `items` into rows per group (department, leave type, ...) with one
 * part per segment. `segmentOf` returns the segment key an item falls in
 * (or null to skip counting it in a segment but still in the total);
 * `valueOf` defaults to 1 per item. Largest groups first.
 */
export function groupBreakdown<T>(
  items: T[],
  groupOf: (item: T) => string | null | undefined,
  segmentOf: (item: T) => string | null,
  valueOf: (item: T) => number = () => 1,
): BreakdownRow[] {
  const map = new Map<string, BreakdownRow>();
  for (const it of items) {
    const label = (groupOf(it) ?? '').trim() || 'Unassigned';
    const row = map.get(label) ?? { label, total: 0, parts: {} };
    const v = valueOf(it);
    row.total += v;
    const seg = segmentOf(it);
    if (seg) row.parts[seg] = (row.parts[seg] ?? 0) + v;
    map.set(label, row);
  }
  return [...map.values()].sort((a, b) => b.total - a.total);
}

const fmtDefault = (v: number) => (Number.isInteger(v) ? v.toLocaleString('en-IN') : v.toLocaleString('en-IN', { maximumFractionDigits: 1 }));

const cardCls = 'mb-6 flex flex-col card p-5';

function CardHeader({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) {
  return (
    <div className="mb-3 flex shrink-0 items-start justify-between gap-3">
      <div>
        <h2 className="text-sm font-semibold text-[var(--text-primary)]">{title}</h2>
        {subtitle && <p className="mt-0.5 text-xs text-[var(--text-muted)]">{subtitle}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

/**
 * "<Thing> by Type" table: one row per group with Total, one column per
 * segment, a stacked status-mix bar and a closing percentage column. Pass
 * several `dimensions` to get a switcher (Department / Designation / Unit ...).
 */
export function ReportBreakdownCard({
  title,
  subtitle,
  typeLabel = 'Type',
  totalLabel = 'Total',
  segments,
  dimensions,
  footLabel,
  foot,
  format = fmtDefault,
}: {
  title: string;
  subtitle?: string;
  /** Header of the first column when there is a single dimension. */
  typeLabel?: string;
  totalLabel?: string;
  segments: BreakdownSegment[];
  dimensions: BreakdownDimension[];
  /** Header of the closing column, e.g. "Approved %". Defaults to the first segment's share. */
  footLabel?: string;
  foot?: (row: BreakdownRow) => string;
  format?: (v: number) => string;
}) {
  const [dimKey, setDimKey] = useState(dimensions[0]?.key ?? '');
  const dim = dimensions.find((d) => d.key === dimKey) ?? dimensions[0];
  const rows = dim?.rows ?? [];
  const lead = segments[0];
  const footFn = foot ?? ((r: BreakdownRow) => (r.total > 0 && lead ? `${Math.round(((r.parts[lead.key] ?? 0) / r.total) * 100)}%` : '—'));
  const footHead = footLabel ?? (lead ? `${lead.label} %` : '');

  const switcher = useMemo(
    () =>
      dimensions.length > 1 ? (
        <div className="flex flex-wrap justify-end gap-1">
          {dimensions.map((d) => {
            const on = d.key === dim?.key;
            return (
              <button
                key={d.key}
                type="button"
                onClick={() => setDimKey(d.key)}
                className="rounded-full border px-2.5 py-1 text-xs font-medium"
                style={{
                  borderColor: on ? 'var(--primary)' : 'var(--border-main)',
                  color: on ? 'var(--primary)' : 'var(--text-secondary)',
                  backgroundColor: on ? 'var(--bg-subtle)' : 'transparent',
                }}
              >
                {d.label}
              </button>
            );
          })}
        </div>
      ) : undefined,
    [dimensions, dim?.key],
  );

  const th = 'px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide';
  const thStyle = { color: 'var(--text-secondary)' } as const;

  return (
    <AutoHide title={title}>
      <div className={cardCls}>
        <CardHeader title={title} subtitle={subtitle} action={switcher} />
        <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1">
          {segments.map((s) => (
            <span key={s.key} className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: s.color }} />
              {s.label}
            </span>
          ))}
        </div>
        {rows.length === 0 ? (
          <p className="py-6 text-center text-sm text-[var(--text-muted)]">No data for this period.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border-main)' }}>
                  <th className={`${th} text-left`} style={thStyle}>{dimensions.length > 1 ? dim?.label : typeLabel}</th>
                  <th className={`${th} text-right`} style={thStyle}>{totalLabel}</th>
                  {segments.map((s) => (
                    <th key={s.key} className={`${th} text-right`} style={thStyle}>{s.label}</th>
                  ))}
                  <th className={`${th} min-w-[160px] text-left`} style={thStyle}>Status Mix</th>
                  <th className={`${th} text-right`} style={thStyle}>{footHead}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const sum = segments.reduce((a, s) => a + (r.parts[s.key] ?? 0), 0);
                  return (
                    <tr key={r.label} style={{ borderTop: '1px solid var(--border-main)' }}>
                      <td className="px-3 py-2.5 font-medium" style={{ color: 'var(--text-primary)' }}>{r.label}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{format(r.total)}</td>
                      {segments.map((s) => {
                        const v = r.parts[s.key] ?? 0;
                        return (
                          <td key={s.key} className="px-3 py-2.5 text-right tabular-nums" style={{ color: v ? 'var(--text-primary)' : 'var(--text-muted)' }}>
                            {format(v)}
                          </td>
                        );
                      })}
                      <td className="px-3 py-2.5">
                        <div className="flex h-2 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                          {sum > 0 &&
                            segments.map((s) => {
                              const v = r.parts[s.key] ?? 0;
                              return v > 0 ? (
                                <div key={s.key} title={`${s.label}: ${format(v)}`} style={{ width: `${(v / sum) * 100}%`, backgroundColor: s.color }} />
                              ) : null;
                            })}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums" style={{ color: 'var(--text-secondary)' }}>{footFn(r)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </AutoHide>
  );
}

export interface DonutCardDatum {
  name: string;
  value: number;
  color?: string;
}

/**
 * Donut with the total in the centre and a chip per slice underneath
 * (dot, name, count). Long lists keep the largest `maxSlices - 1` and fold
 * the rest into "Other".
 */
export function ReportDonutCard({
  title,
  subtitle,
  data,
  centerSubtext = 'total',
  maxSlices = 7,
  height = 240,
  className = '',
}: {
  title: string;
  subtitle?: string;
  data: DonutCardDatum[];
  centerSubtext?: string;
  maxSlices?: number;
  height?: number;
  className?: string;
}) {
  const slices = useMemo(() => {
    const sorted = data.filter((d) => d.value > 0).sort((a, b) => b.value - a.value);
    const kept = sorted.length > maxSlices ? sorted.slice(0, maxSlices - 1) : sorted;
    const rest = sorted.slice(kept.length);
    const out = kept.map((d, i) => ({ ...d, color: d.color ?? BREAKDOWN_PALETTE[i % BREAKDOWN_PALETTE.length] }));
    if (rest.length) out.push({ name: 'Other', value: rest.reduce((a, d) => a + d.value, 0), color: BREAKDOWN_MUTED });
    return out;
  }, [data, maxSlices]);

  return (
    <AutoHide title={title}>
      <div className={`${cardCls} ${className}`}>
        <CardHeader title={title} subtitle={subtitle} />
        <div className="w-full shrink-0" style={{ height }}>
          <ReportDonutChart data={slices} centerSubtext={centerSubtext} showLegend={false} />
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {slices.map((s) => (
            <span
              key={s.name}
              className="inline-flex items-center gap-2 rounded-lg border px-2.5 py-1 text-xs"
              style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
            >
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: s.color }} />
              {s.name}
              <span className="font-semibold tabular-nums" style={{ color: 'var(--text-primary)' }}>{s.value.toLocaleString('en-IN')}</span>
            </span>
          ))}
        </div>
      </div>
    </AutoHide>
  );
}
