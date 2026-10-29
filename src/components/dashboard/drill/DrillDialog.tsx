'use client';

/**
 * Drill-down dialog for a dashboard KPI or chart: the records behind the
 * number, already narrowed by the global filters, plus an "Open full page"
 * link that carries the same filters to the module page that owns the data.
 */

import { Fragment, useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { OverlayModal } from '@/components/ui/OverlayModal';
import { Spinner } from '@/components/ui';
import { withBack } from '@/components/layout/BackToDashboardBar';

export interface DrillColumn<T> {
  label: string;
  value: (row: T) => ReactNode;
  /** Plain text for the search box; defaults to `value` when it is a string/number. */
  text?: (row: T) => string;
  align?: 'left' | 'right';
}

export interface DrillState<T> {
  title: string;
  subtitle?: string;
  columns: DrillColumn<T>[];
  rows: T[] | null;
  loading?: boolean;
  error?: string | null;
  /** Module page with the same filters applied. */
  fullPageHref?: string;
  fullPageLabel?: string;
  emptyMessage?: string;
  /** Group rows under a heading (rows must already be sorted by it). */
  groupBy?: (row: T) => string;
  /** Heading text for a group; defaults to the key. `count` is the rows shown in it. */
  groupLabel?: (key: string, count: number) => string;
}

export function DrillDialog<T>({ state, onClose }: { state: DrillState<T> | null; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const rows = state?.rows ?? null;

  const shown = useMemo(() => {
    if (!rows || !state || !query.trim()) return rows;
    const q = query.trim().toLowerCase();
    return rows.filter((r) =>
      state.columns.some((c) => {
        const t = c.text ? c.text(r) : c.value(r);
        return (typeof t === 'string' || typeof t === 'number') && String(t).toLowerCase().includes(q);
      }),
    );
  }, [rows, state, query]);

  const groupCounts = useMemo(() => {
    const m = new Map<string, number>();
    if (state?.groupBy) for (const r of shown ?? []) m.set(state.groupBy(r), (m.get(state.groupBy(r)) ?? 0) + 1);
    return m;
  }, [shown, state]);

  return (
    <OverlayModal
      open={state != null}
      onClose={() => {
        setQuery('');
        onClose();
      }}
      title={state?.title ?? ''}
      subtitle={state?.subtitle}
      size="xl"
      footer={
        state?.fullPageHref ? (
          <div className="flex w-full items-center justify-between gap-3">
            <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
              {rows ? `${shown?.length ?? 0} of ${rows.length} record${rows.length === 1 ? '' : 's'}` : ''}
            </span>
            <Link href={state.fullPageHref.startsWith('/dashboard') ? state.fullPageHref : withBack(state.fullPageHref)} className="text-sm font-semibold hover:underline" style={{ color: 'var(--primary)' }}>
              {state.fullPageLabel ?? 'Open full page'} →
            </Link>
          </div>
        ) : undefined
      }
    >
      {!state ? null : state.loading || rows === null ? (
        <div className="flex justify-center py-12"><Spinner /></div>
      ) : state.error ? (
        <p className="py-8 text-center text-sm" style={{ color: 'var(--color-danger)' }}>{state.error}</p>
      ) : rows.length === 0 ? (
        <p className="py-10 text-center text-sm" style={{ color: 'var(--text-muted)' }}>{state.emptyMessage ?? 'No records for the current filters.'}</p>
      ) : (
        <div className="space-y-3">
          {rows.length > 8 && (
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search these records"
              className="form-control w-full sm:w-72"
              aria-label="Search records"
            />
          )}
          <div className="max-h-[60vh] overflow-auto rounded-xl border" style={{ borderColor: 'var(--border-main)' }}>
            <table className="w-full text-sm">
              <thead className="sticky top-0" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                <tr>
                  {state.columns.map((c) => (
                    <th
                      key={c.label}
                      className={`px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wider ${c.align === 'right' ? 'text-right' : 'text-left'}`}
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-main)]">
                {(shown ?? []).map((r, i, all) => {
                  const key = state.groupBy ? state.groupBy(r) : null;
                  const startsGroup = key !== null && (i === 0 || state.groupBy!(all[i - 1]) !== key);
                  return (
                    <Fragment key={i}>
                      {startsGroup && key !== null && (
                        <tr style={{ backgroundColor: 'var(--bg-subtle)' }}>
                          <td
                            colSpan={state.columns.length}
                            className="px-3 py-2 text-xs font-semibold"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            {state.groupLabel ? state.groupLabel(key, groupCounts.get(key) ?? 0) : key}
                          </td>
                        </tr>
                      )}
                      <tr className="transition-colors hover:bg-[var(--bg-hover)]">
                        {state.columns.map((c) => (
                          <td
                            key={c.label}
                            className={`px-3 py-2 text-xs ${c.align === 'right' ? 'text-right tabular-nums' : ''}`}
                            style={{ color: 'var(--text-primary)' }}
                          >
                            {c.value(r)}
                          </td>
                        ))}
                      </tr>
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </OverlayModal>
  );
}

/** A chart's own data as a table — the generic "click a chart" drill-down. */
export function chartDrill<T extends object>(
  title: string,
  rows: T[],
  columns: Array<{ key: keyof T & string; label: string; format?: (v: never) => string; align?: 'left' | 'right' }>,
  extra?: Partial<DrillState<T>>,
): DrillState<T> {
  const get = (r: T, k: string) => (r as Record<string, unknown>)[k];
  return {
    title,
    rows,
    columns: columns.map((c) => ({
      label: c.label,
      align: c.align,
      value: (r) => (c.format ? c.format(get(r, c.key) as never) : String(get(r, c.key) ?? '')),
      text: (r) => String(get(r, c.key) ?? ''),
    })),
    ...extra,
  };
}

/** Indian-rupee formatter for drill columns. */
export const inrCol = (v: number) => `₹${Math.round(Number(v) || 0).toLocaleString('en-IN')}`;
