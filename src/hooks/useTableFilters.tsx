'use client';

import { useMemo, type ReactNode } from 'react';
import { usePersistedState } from '@/hooks/usePersistedState';
import SearchableSelect from '@/components/ui/SearchableSelect';
import ResetFiltersButton from '@/components/ui/ResetFiltersButton';

/**
 * A dropdown filter over a table's rows. Two flavours:
 *
 * - value: `get(row)` returns the row's value for this dimension (department,
 *   designation, shift, 'YYYY-MM', ...). Options are the distinct values
 *   present in the rows, sorted, with "All <label>" first.
 * - predicate: `options` are named conditions with a `test(row)` — for flags
 *   that overlap (Late, Early Out, LOM, OT, Missing Punch), where a row can
 *   satisfy several.
 */
export type FilterDef<T> =
  | {
      key: string;
      label: string;
      get: (row: T) => string | number | null | undefined;
      /** Turns a stored value into display text (e.g. '2026-10' -> 'Oct 2026'). */
      format?: (value: string) => string;
      /** Order of the derived options. 'desc' suits months/years (newest first). Default 'asc' (alphabetical). */
      sort?: 'asc' | 'desc';
      /** Fixed option list instead of deriving from the rows (still hides nothing, even at 0 rows). */
      options?: string[];
      /** Tailwind width class for the select (default w-44). */
      width?: string;
    }
  | {
      key: string;
      label: string;
      options: { value: string; label: string; test: (row: T) => boolean }[];
      width?: string;
    };

const BLANK_VALUES = new Set(['', '—', '-']);

/** 'YYYY-MM-DD' / ISO / Date -> 'YYYY-MM' (UTC-safe: dates here are calendar dates, not instants). */
export function monthKey(d: string | Date | null | undefined): string {
  if (!d) return '';
  const s = typeof d === 'string' ? d : d.toISOString();
  return /^\d{4}-\d{2}/.test(s) ? s.slice(0, 7) : '';
}

/** 'YYYY-MM' -> 'Oct 2026'. */
export function formatMonthKey(key: string): string {
  const [y, m] = key.split('-').map(Number);
  if (!y || !m) return key;
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/** 'YYYY-MM-DD' -> 'YYYY'. */
export const yearKey = (d: string | Date | null | undefined) => monthKey(d).slice(0, 4);

const isPredicate = <T,>(def: FilterDef<T>): def is Extract<FilterDef<T>, { options: { test: (row: T) => boolean }[] }> =>
  Array.isArray(def.options) && def.options.length > 0 && typeof def.options[0] === 'object';

/**
 * Dropdown filters for a table. Client-side: pass the rows you loaded, render
 * `controls` in the toolbar (next to <StatusFilterTabs>), feed `filtered` to the
 * table. Composes with useStatusTabs — chain them:
 *
 *   const tabs = useStatusTabs(rows, …);
 *   const f = useTableFilters(tabs.filtered, DEFS);
 *   <DataTable data={f.filtered} … />
 *
 * A pick whose value has since left the rows (after a refetch) is ignored
 * instead of hiding everything.
 */
export function useTableFilters<T>(rows: T[], defs: FilterDef<T>[], opts: { enabled?: boolean; /** false when the page shows one combined Reset (it calls the returned reset). */ showReset?: boolean } = {}) {
  const { enabled = true, showReset = true } = opts;
  // Remembered across navigation (open a record, come back); cleared by 'Clear filters'.
  const [selected, setSelected] = usePersistedState<Record<string, string>>('filters:' + defs.map((d) => d.key).join(','), {});

  const optionValues = useMemo(() => {
    const out: Record<string, string[]> = {};
    for (const def of defs) {
      if (isPredicate(def)) {
        out[def.key] = def.options.map((o) => o.value);
        continue;
      }
      if (def.options) {
        out[def.key] = def.options;
        continue;
      }
      const values = new Set<string>();
      for (const r of rows) {
        const v = def.get(r);
        const s = v === null || v === undefined ? '' : String(v).trim();
        if (!BLANK_VALUES.has(s)) values.add(s);
      }
      const sorted = [...values].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
      out[def.key] = def.sort === 'desc' ? sorted.reverse() : sorted;
    }
    return out;
  }, [defs, rows]);

  const effective = (key: string) => (optionValues[key]?.includes(selected[key]) ? selected[key] : '');

  const filtered = useMemo(() => {
    if (!enabled) return rows;
    const picks = defs.map((d) => [d, optionValues[d.key]?.includes(selected[d.key]) ? selected[d.key] : ''] as const).filter(([, v]) => v);
    if (picks.length === 0) return rows;
    return rows.filter((r) =>
      picks.every(([def, v]) => {
        if (isPredicate(def)) return def.options.find((o) => o.value === v)?.test(r) ?? true;
        const got = def.get(r);
        return (got === null || got === undefined ? '' : String(got).trim()) === v;
      }),
    );
  }, [enabled, defs, rows, optionValues, selected]);

  const activeCount = defs.filter((d) => effective(d.key)).length;
  const labelOf = (def: FilterDef<T>, v: string) =>
    isPredicate(def) ? def.options.find((o) => o.value === v)?.label ?? v : def.format ? def.format(v) : v;
  /** The picks in force, as shown in the dropdowns — for export file names. */
  const active = enabled ? defs.filter((d) => effective(d.key)).map((d) => ({ label: d.label, value: labelOf(d, effective(d.key)) })) : [];
  const reset = () => setSelected({});

  const controls: ReactNode = enabled
    ? (
        <>
          {defs.map((def) => {
            const labelFor = (v: string) => labelOf(def, v);
            return (
              <div key={def.key} className={def.width ?? 'w-44'}>
                <SearchableSelect
                  value={effective(def.key)}
                  options={[{ value: '', label: `All ${def.label}` }, ...(optionValues[def.key] ?? []).map((v) => ({ value: v, label: labelFor(v) }))]}
                  onChange={(v) => setSelected((s) => ({ ...s, [def.key]: String(v) }))}
                  placeholder={`All ${def.label}`}
                />
              </div>
            );
          })}
          {showReset && activeCount > 0 && <ResetFiltersButton onClick={reset} count={activeCount} />}
        </>
      )
    : null;

  return { filtered, controls, activeCount, active, reset };
}
