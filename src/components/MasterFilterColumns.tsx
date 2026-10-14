/**
 * Shared by SimpleMasterPage and SlabPage: compact "All <label>" selects, one
 * per `filterColumns` entry, built from the distinct values the loaded rows
 * actually show in that column. Filters client-side, so callers only enable it
 * when the full list is loaded (not in their server-paged fallback).
 */

'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { SearchableSelect, type Column } from '@/components/ui';

export interface FilterColumn {
  /** Key of the table column whose displayed value is filtered on (e.g. 'department'). */
  key: string;
  /** Used for the select's "All <label>" entry. */
  label: string;
}

/** Shown in empty cells — not a value worth filtering on. */
const BLANK = '—';

/**
 * The text a row shows in column `key`: the column's `render` output when that
 * is a plain string/number (so the select matches what the table displays,
 * not an id), else the raw field (a relation object falls back to its name).
 */
function cellText<T>(row: T, key: string, columns: Column<T>[]): string {
  const col = columns.find((c) => c.key === key);
  const rendered = col?.render?.(row);
  if (typeof rendered === 'string' || typeof rendered === 'number') return String(rendered).trim();
  const raw = (row as Record<string, unknown>)[key];
  if (typeof raw === 'string' || typeof raw === 'number') return String(raw).trim();
  if (raw && typeof raw === 'object' && typeof (raw as { name?: unknown }).name === 'string') return (raw as { name: string }).name.trim();
  return '';
}

export function useColumnFilters<T>(rows: T[], filterColumns: FilterColumn[] | undefined, columns: Column<T>[], enabled: boolean) {
  const [selected, setSelected] = useState<Record<string, string>>({});
  const active = enabled && !!filterColumns && filterColumns.length > 0;

  const optionsByKey = useMemo(() => {
    const out: Record<string, string[]> = {};
    if (!active || !filterColumns) return out;
    for (const fc of filterColumns) {
      const values = new Set<string>();
      for (const r of rows) {
        const v = cellText(r, fc.key, columns);
        if (v && v !== BLANK) values.add(v);
      }
      out[fc.key] = [...values].sort((a, b) => a.localeCompare(b));
    }
    return out;
  }, [active, filterColumns, rows, columns]);

  // A pick whose value has since left the loaded rows (after an edit/refetch) is ignored rather than hiding everything.
  const effective = (key: string) => (optionsByKey[key]?.includes(selected[key]) ? selected[key] : '');

  const filtered = useMemo(() => {
    if (!active || !filterColumns) return rows;
    const picks = filterColumns.map((fc) => [fc.key, optionsByKey[fc.key]?.includes(selected[fc.key]) ? selected[fc.key] : ''] as const).filter(([, v]) => v);
    if (picks.length === 0) return rows;
    return rows.filter((r) => picks.every(([k, v]) => cellText(r, k, columns) === v));
  }, [active, filterColumns, rows, optionsByKey, selected, columns]);

  const control: ReactNode =
    active && filterColumns
      ? filterColumns.map((fc) => (
          <div key={fc.key} className="w-44">
            <SearchableSelect
              value={effective(fc.key)}
              options={[{ value: '', label: `All ${fc.label}` }, ...(optionsByKey[fc.key] ?? []).map((v) => ({ value: v, label: v }))]}
              onChange={(v) => setSelected((s) => ({ ...s, [fc.key]: String(v) }))}
              placeholder={`All ${fc.label}`}
            />
          </div>
        ))
      : null;

  return { filtered, control };
}
