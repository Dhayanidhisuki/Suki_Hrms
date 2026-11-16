/**
 * Make a report export follow the table on screen: the user's column order,
 * minus the columns they hid (Reports → Columns menu / header drag).
 *
 * Matching is by column name, ignoring case, spaces and punctuation, so an
 * export header "Emp. Code" matches a screen column "Emp Code". A page can
 * pass `aliases` (export header → screen label) where the names differ.
 *
 * Export columns with no screen match (e.g. "Sl No", or detail columns the
 * screen doesn't show) stay with the column to their left; leading ones stay
 * first. Hiding a screen column drops only that column from the file.
 *
 * Pure functions — used in the browser now, and by the export API routes in
 * Phase 3 (docs/REPORTS_COLUMN_ORDER_PLAN_2026-11-14.md).
 */

export interface ScreenTable {
  /** Card heading of the table (for picking one by name). */
  title: string;
  /** Labels shown now, in screen order. */
  visible: string[];
  /** Labels the user hid. */
  hidden: string[];
  /**
   * True once the user has moved a column. Until then the file keeps its own
   * column order (some files are laid out differently from the screen on
   * purpose) and only hidden columns are dropped.
   */
  moved: boolean;
}

export interface ArrangeOptions {
  /** Export header → screen label, where the two names differ. */
  aliases?: Record<string, string>;
  /** Pick the screen table whose title contains this text (otherwise: the best match). */
  table?: string;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');

/**
 * A repeated name gets " (2)", " (3)"… — the same rule the Columns picker
 * uses for screen labels, so "BASIC" (fixed) and "BASIC (2)" (earned) on
 * screen line up with the first and second "BASIC" in the file.
 */
function numbered(headers: string[], aliases?: Record<string, string>): string[] {
  const seen = new Map<string, number>();
  return headers.map((h) => {
    // An alias names the screen column outright, so several file columns
    // can share one screen column (e.g. "From" and "To" → "Arrear Period").
    if (aliases?.[h]) return aliases[h];
    const k = norm(h);
    const c = (seen.get(k) || 0) + 1;
    seen.set(k, c);
    return c > 1 ? `${h} (${c})` : h;
  });
}

/** Fewer than this many matching columns = the export isn't this table; leave it alone. */
const MIN_MATCHES = 2;

function pickTable(tables: ScreenTable[], headers: string[], opts?: ArrangeOptions): ScreenTable | null {
  // `headers` arrive with aliases applied and repeats numbered.
  const pool = opts?.table ? tables.filter((t) => t.title.toLowerCase().includes(opts.table!.toLowerCase())) : tables;
  let best: ScreenTable | null = null;
  let bestHits = 0;
  for (const t of pool) {
    const names = new Set([...t.visible, ...t.hidden].map(norm));
    const hits = headers.filter((h) => names.has(norm(h))).length;
    if (hits > bestHits) {
      best = t;
      bestHits = hits;
    }
  }
  return bestHits >= MIN_MATCHES ? best : null;
}

/**
 * New column order for an export, as indexes into `headers`. Returns null
 * when nothing needs to change (no matching table, or the screen is in its
 * default order with nothing hidden that the export carries).
 */
export function arrangeIndexes(headers: string[], tables: ScreenTable[], opts?: ArrangeOptions): number[] | null {
  const names = numbered(headers, opts?.aliases);
  const table = pickTable(tables, names, opts);
  if (!table) return null;
  const pos = new Map(table.visible.map((l, i) => [norm(l), i]));
  const hidden = new Set(table.hidden.map(norm));
  const keyAt = (i: number) => norm(names[i]);

  if (!table.moved) {
    // Order untouched: keep the file's own order, just drop hidden columns.
    const kept = headers.map((_, i) => i).filter((i) => !hidden.has(keyAt(i)));
    return kept.length === headers.length ? null : kept;
  }

  // Group each export column with the matched column to its left.
  const lead: number[] = [];
  const groups: { at: number; cols: number[] }[] = [];
  headers.forEach((_, i) => {
    const k = keyAt(i);
    if (pos.has(k)) groups.push({ at: pos.get(k)!, cols: [i] });
    else if (hidden.has(k)) return; // the user hid it
    else if (groups.length) groups[groups.length - 1].cols.push(i);
    else lead.push(i);
  });
  // Stable sort keeps duplicate names in their original order.
  groups.sort((a, b) => a.at - b.at);
  const order = [...lead, ...groups.flatMap((g) => g.cols)];
  return order.length === headers.length && order.every((v, i) => v === i) ? null : order;
}

/** Header list + row arrays (CSV). */
export function arrangeTable<C>(headers: string[], rows: C[][], tables: ScreenTable[], opts?: ArrangeOptions): { headers: string[]; rows: C[][] } {
  const order = arrangeIndexes(headers, tables, opts);
  if (!order) return { headers, rows };
  return { headers: order.map((i) => headers[i]), rows: rows.map((r) => order.map((i) => r[i])) };
}

/**
 * A whole CSV as parsed rows, where the column header may sit under one or
 * more title lines (KUN-style sheets: "Increment Report for the period…").
 * The first of the top few rows that matches a screen table is taken as the
 * header; title rows above it stay as they are, and every row below it
 * (TOTAL rows included) is arranged the same way. No match → unchanged.
 */
export function arrangeCsv(headers: string[], rows: string[][], tables: ScreenTable[], opts?: ArrangeOptions): { headers: string[]; rows: string[][] } {
  const all = [headers, ...rows];
  for (let at = 0; at < Math.min(all.length, 4); at++) {
    if (!pickTable(tables, numbered(all[at], opts?.aliases), opts)) continue;
    const order = arrangeIndexes(all[at], tables, opts);
    if (!order) break;
    const out = all.map((r, i) => (i < at ? r : order.map((j) => r[j] ?? '')));
    return { headers: out[0], rows: out.slice(1) };
  }
  return { headers, rows };
}

/** Row objects (Excel via json_to_sheet, or exportCsv(rows)) — key order is the column order. */
export function arrangeObjects<R extends Record<string, unknown>>(rows: R[], tables: ScreenTable[], opts?: ArrangeOptions): Record<string, unknown>[] {
  if (rows.length === 0) return rows;
  const headers = Array.from(new Set(rows.flatMap((r) => Object.keys(r))));
  const order = arrangeIndexes(headers, tables, opts);
  if (!order) return rows;
  const keys = order.map((i) => headers[i]);
  return rows.map((r) => Object.fromEntries(keys.filter((k) => k in r).map((k) => [k, r[k]])));
}

/** Register-style sheet (title rows, header, rows, total row, widths…) — see lib/payroll/incentiveExport. */
export interface SheetLike<C> {
  header: string[];
  rows: C[][];
  totalRow?: C[];
  widths?: number[];
  numericColumns?: number[];
  dateColumns?: number[];
  freezeColumns?: number;
}

/** Keep the "TOTAL" label in the first cell when the first column moves away. */
function totalWithLabel<C>(total: C[], order: number[]): C[] {
  const out = order.map((i) => total[i]);
  const label = total[0];
  const from = order.indexOf(0);
  const blank = (v: unknown) => v === '' || v == null;
  if (typeof label === 'string' && from > 0 && blank(out[0])) {
    out[0] = label;
    out[from] = '' as C;
  }
  return out;
}

export function arrangeSheet<C, S extends SheetLike<C>>(spec: S, tables: ScreenTable[], opts?: ArrangeOptions): S {
  const order = arrangeIndexes(spec.header, tables, opts);
  if (!order) return spec;
  const pick = <V,>(arr: V[]) => order.map((i) => arr[i]);
  const remap = (idx?: number[]) => (idx ? order.map((i, at) => (idx.includes(i) ? at : -1)).filter((at) => at >= 0) : idx);
  // Frozen identity columns stay frozen only while they're still the leading columns.
  const frozen = spec.freezeColumns ?? 0;
  let keepFrozen = 0;
  while (keepFrozen < frozen && order[keepFrozen] === keepFrozen) keepFrozen++;
  return {
    ...spec,
    header: pick(spec.header),
    rows: spec.rows.map(pick),
    totalRow: spec.totalRow && totalWithLabel(spec.totalRow, order),
    widths: spec.widths && pick(spec.widths),
    numericColumns: remap(spec.numericColumns),
    dateColumns: remap(spec.dateColumns),
    freezeColumns: spec.freezeColumns === undefined ? undefined : keepFrozen,
  };
}

/** Any list of labelled things — e.g. the `columns` of generateReportTablePdf (lib/reportTablePdf). */
export function arrangeList<T>(items: T[], labelOf: (item: T) => string, tables: ScreenTable[], opts?: ArrangeOptions): T[] {
  const order = arrangeIndexes(items.map(labelOf), tables, opts);
  return order ? order.map((i) => items[i]) : items;
}

// ── Passing the screen layout to a server export ───────────────────────────
//
// A report page adds `?cols=<json>` to its download URL (see
// useReportExportOrder().url in components/ui/ReportColumnPicker). The export
// route reads it with screenTablesFrom() and arranges its CSV / Excel / PDF
// columns with the functions above. No `cols` → [] → the file is unchanged.
// The value only reorders or drops columns the route already outputs, so a
// tampered value can't add data; it is size-capped and type-checked anyway.

export const SCREEN_COLS_PARAM = 'cols';
const MAX_PARAM = 8000;
const MAX_TABLES = 10;
const MAX_LABELS = 200;
const MAX_LABEL = 120;

interface WireTable {
  t: string;
  v: string[];
  h: string[];
  m: 0 | 1;
}

/** Screen tables the user has customised, packed for a URL. '' when nothing is customised. */
export function encodeScreenTables(tables: ScreenTable[]): string {
  const custom = tables.filter((t) => t.moved || t.hidden.length > 0);
  if (custom.length === 0) return '';
  const wire: WireTable[] = custom.map((t) => ({ t: t.title, v: t.visible, h: t.hidden, m: t.moved ? 1 : 0 }));
  return JSON.stringify(wire);
}

const strList = (v: unknown): string[] | null =>
  Array.isArray(v) && v.length <= MAX_LABELS && v.every((s) => typeof s === 'string' && s.length <= MAX_LABEL) ? (v as string[]) : null;

/** Read `?cols=` from an export request. Anything malformed → [] (export unchanged). */
export function screenTablesFrom(params: URLSearchParams): ScreenTable[] {
  const raw = params.get(SCREEN_COLS_PARAM);
  if (!raw || raw.length > MAX_PARAM) return [];
  try {
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data) || data.length > MAX_TABLES) return [];
    const out: ScreenTable[] = [];
    for (const item of data) {
      if (!item || typeof item !== 'object') return [];
      const { t, v, h, m } = item as Record<string, unknown>;
      const visible = strList(v);
      const hidden = strList(h);
      if (typeof t !== 'string' || t.length > MAX_LABEL || !visible || !hidden) return [];
      out.push({ title: t, visible, hidden, moved: m === 1 });
    }
    return out;
  } catch {
    return [];
  }
}
