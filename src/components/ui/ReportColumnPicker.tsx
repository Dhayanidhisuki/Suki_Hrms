'use client';

import { ReactNode, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePathname } from 'next/navigation';
import Icon from '@/components/layout/NavIcons';
import Button from '@/components/ui/Button';
import Checkbox from '@/components/ui/Checkbox';
import { arrangeCsv, arrangeObjects, arrangeSheet, arrangeTable, encodeScreenTables, SCREEN_COLS_PARAM, type ArrangeOptions, type ScreenTable, type SheetLike } from '@/lib/reportExportOrder';

interface TableInfo {
  /** Stable key for saved selections — heading + column labels, not position. */
  key: string;
  /** Label for the group in the picker. */
  title: string;
  /**
   * Labels in the table's DEFAULT order. Part of the saved key, so hide and
   * order choices survive the user rearranging the columns.
   */
  columns: string[];
  /** Labels in the order the table shows them now (after any saved order). */
  current: string[];
  /** Pinned columns (Emp ID / Name): they stay first and can't be moved. */
  pinned: string[];
  /** label → DataTable column key. Only DataTable tables have these, so only they can be reordered. */
  ids: Record<string, string>;
}

interface Registered extends TableInfo {
  el: HTMLTableElement;
}

/** Hidden column labels per table key. */
type HiddenMap = Record<string, string[]>;
/** Movable column labels per table key, in the user's order. */
type OrderMap = Record<string, string[]>;

/**
 * DataTable reads the user's column order through this. Null outside the
 * Reports layout, so every other table in the app is unchanged.
 */
interface ColumnOrderApi {
  /** Saved order as DataTable column keys, or null for the default order. */
  orderFor(table: HTMLTableElement | null): string[] | null;
  /** Whether this table's headers can be dragged (registered, picker shown, 2+ movable columns). */
  canReorder(table: HTMLTableElement | null): boolean;
  /** Save a new order, given as DataTable column keys (movable columns only). */
  setOrder(table: HTMLTableElement | null, keys: string[]): void;
  /** Every table on the page as the user sees it now — for exports. */
  screenTables(): ScreenTable[];
}

const ColumnOrderContext = createContext<ColumnOrderApi | null>(null);

export function useReportColumnOrder() {
  return useContext(ColumnOrderContext);
}

/**
 * For a report's browser-built export: arrange the file's columns like the
 * table on screen (order + hidden). Outside Reports, or when nothing matches,
 * the data comes back unchanged.
 */
export function useReportExportOrder() {
  const api = useContext(ColumnOrderContext);
  return useMemo(() => {
    const tables = () => api?.screenTables() ?? [];
    return {
      table: <C,>(headers: string[], rows: C[][], opts?: ArrangeOptions) => arrangeTable(headers, rows, tables(), opts),
      objects: <R extends Record<string, unknown>>(rows: R[], opts?: ArrangeOptions) => arrangeObjects(rows, tables(), opts),
      sheet: <C, S extends SheetLike<C>>(spec: S, opts?: ArrangeOptions) => arrangeSheet<C, S>(spec, tables(), opts),
      /**
       * For an Excel file built in the browser from a server CSV whose route
       * doesn't read `?cols=`: pass as ExportExcelButton / xlsxPreviewSource
       * `arrange`. Finds the header even under title lines.
       */
      csv: (opts?: ArrangeOptions) => (headers: string[], rows: string[][]) => arrangeCsv(headers, rows, tables(), opts),
      /**
       * Server-built export: add the screen layout to the download URL as
       * `?cols=` (read by the route with screenTablesFrom). `table` limits it
       * to one table by title. Unchanged URL when nothing is customised.
       */
      url: (href: string, opts?: { table?: string }) => {
        const all = tables();
        const pick = opts?.table ? all.filter((t) => t.title.toLowerCase().includes(opts.table!.toLowerCase())) : all;
        const packed = encodeScreenTables(pick);
        if (!packed) return href;
        return `${href}${href.includes('?') ? '&' : '?'}${SCREEN_COLS_PARAM}=${encodeURIComponent(packed)}`;
      },
    };
  }, [api]);
}

const HIDE_ATTR = 'data-col-hidden';
/** On a table's wrapper: "2 columns hidden" note drawn above the table by CSS. */
const NOTE_ATTR = 'data-cols-hidden-note';
const MIN_COLUMNS = 3;

/** Header cells a user can meaningfully toggle (skips blank expand/checkbox columns). */
function headerCells(table: HTMLTableElement): HTMLTableCellElement[] | null {
  const rows = table.tHead ? Array.from(table.tHead.rows) : [];
  const row = rows.length ? rows[rows.length - 1] : table.rows[0];
  if (!row) return null;
  const cells = Array.from(row.cells);
  // Grouped (colSpan) headers can't be mapped to body cells by index — leave those tables alone.
  if (cells.some((c) => c.colSpan > 1)) return null;
  return cells;
}

/**
 * Header cells in the table's default order. DataTable tags each data header
 * with its index in the page's `columns` (`data-col-index`), so a reordered
 * table still produces the same labels — and the same saved key — as before.
 * Cells without the tag (checkbox, Actions, plain <table>s) keep their slot.
 */
function defaultOrder(cells: HTMLTableCellElement[]): HTMLTableCellElement[] {
  const indexed = cells.filter((c) => c.dataset.colIndex != null);
  if (indexed.length === 0) return cells;
  const sorted = [...indexed].sort((a, b) => Number(a.dataset.colIndex) - Number(b.dataset.colIndex));
  let k = 0;
  return cells.map((c) => (c.dataset.colIndex != null ? sorted[k++] : c));
}

function movable(t: TableInfo, label: string) {
  return Boolean(t.ids[label]) && !t.pinned.includes(label);
}

function labelsFor(cells: HTMLTableCellElement[]): string[] {
  const seen = new Map<string, number>();
  return cells.map((c) => {
    const base = (c.textContent || '').replace(/\s+/g, ' ').trim();
    if (!base) return '';
    const n = (seen.get(base) || 0) + 1;
    seen.set(base, n);
    return n > 1 ? `${base} (${n})` : base;
  });
}

function tableTitle(table: HTMLTableElement, index: number): string {
  const scope = table.closest('section, [class*="card"], [class*="Card"]') || table.parentElement;
  const heading = scope?.querySelector('h2, h3, h4');
  const text = heading?.textContent?.trim();
  return text ? text.slice(0, 48) : `Table ${index + 1}`;
}

/** Pure-DOM pass: scan tables, collect their columns, apply the hidden set. */
function scan(root: HTMLElement, hidden: HiddenMap): Registered[] {
  const infos: Registered[] = [];
  const tables = Array.from(root.querySelectorAll('table'));
  const seenSigs = new Map<string, number>();
  let idx = 0;
  for (const table of tables) {
    // Tables inside another table's cells are expanded-detail content —
    // registering them would shift every later table's saved selection.
    if (table.parentElement?.closest('table')) continue;
    const cells = headerCells(table);
    if (!cells) continue;
    const ordered = defaultOrder(cells);
    const labels = labelsFor(ordered);
    if (labels.filter(Boolean).length < MIN_COLUMNS) continue;
    const labelOf = new Map(ordered.map((c, i) => [c, labels[i]]));
    const domLabels = cells.map((c) => labelOf.get(c) || '');
    // Signature = real heading (when found) + column labels — stable across
    // expand/collapse and refetches, unlike the table's position in the page.
    // Digits are stripped from the heading because card titles embed a live
    // row count ("Per-Employee Payroll 33") that changes under filtering.
    const heading = tableTitle(table, idx).replace(/^Table \d+$/, '').replace(/\d+/g, ' ');
    const sigBase = `${heading}0000${labels.join(' ')}`;
    const dup = (seenSigs.get(sigBase) || 0) + 1;
    seenSigs.set(sigBase, dup);
    const key = dup > 1 ? `${sigBase}#${dup}` : sigBase;
    const hide = new Set(hidden[key] || []);
    // Note above the table while any of its columns are hidden, so a hidden
    // column isn't mistaken for missing data.
    const hiddenHere = labels.filter((l) => l && hide.has(l)).length;
    const wrap = table.parentElement;
    if (wrap) {
      const note = hiddenHere > 0 ? `${hiddenHere} column${hiddenHere === 1 ? '' : 's'} hidden — use Columns to show ${hiddenHere === 1 ? 'it' : 'them'}` : '';
      if (note && wrap.getAttribute(NOTE_ATTR) !== note) wrap.setAttribute(NOTE_ATTR, note);
      else if (!note && wrap.hasAttribute(NOTE_ATTR)) wrap.removeAttribute(NOTE_ATTR);
    }
    const cols = cells.length;
    for (const tr of Array.from(table.rows)) {
      const row = Array.from(tr.cells);
      // Detail / group rows (colSpan, different cell count) are left untouched.
      if (row.length !== cols || row.some((c) => c.colSpan > 1)) continue;
      row.forEach((cell, i) => {
        const want = Boolean(domLabels[i]) && hide.has(domLabels[i]);
        if (want) {
          if (!cell.hasAttribute(HIDE_ATTR)) cell.setAttribute(HIDE_ATTR, '');
        } else if (cell.hasAttribute(HIDE_ATTR)) cell.removeAttribute(HIDE_ATTR);
      });
    }
    const ids: Record<string, string> = {};
    const pinned: string[] = [];
    ordered.forEach((c, i) => {
      if (!labels[i]) return;
      if (c.dataset.colId) ids[labels[i]] = c.dataset.colId;
      if (c.hasAttribute('data-col-pinned')) pinned.push(labels[i]);
    });
    infos.push({
      key,
      title: tableTitle(table, idx),
      columns: labels.filter(Boolean),
      current: domLabels.filter(Boolean),
      pinned,
      ids,
      el: table,
    });
    idx++;
  }
  return infos;
}

const CONTROL = 'select, input, textarea, [role="combobox"], [aria-haspopup]';

/**
 * The page's filter row: the closest container before a table whose children
 * include two or more form controls (e.g. the dropdowns above a table). Every
 * table is tried in page order, not just the first — on Employee Summary the
 * first table is a breakdown card with no filter row, and the register below
 * it (which has one) was being missed until that card was hidden.
 */
/** A top-level table the picker can manage (same test as scan). */
function eligibleTable(table: HTMLTableElement): boolean {
  if (table.parentElement?.closest('table')) return false;
  const cells = headerCells(table);
  return Boolean(cells && labelsFor(defaultOrder(cells)).filter(Boolean).length >= MIN_COLUMNS);
}

function findFilterRow(root: HTMLElement, host: HTMLElement): HTMLElement | null {
  for (const table of Array.from(root.querySelectorAll('table'))) {
    if (table.parentElement?.closest('table') || !headerCells(table)) continue;
    const row = filterRowBefore(root, host, table);
    if (row) return row;
  }
  return null;
}

function filterRowBefore(root: HTMLElement, host: HTMLElement, table: HTMLTableElement): HTMLElement | null {
  let best: HTMLElement | null = null;
  for (const el of Array.from(root.querySelectorAll<HTMLElement>('div'))) {
    if (el === host || host.contains(el) || el.contains(table)) continue;
    if (!(el.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING)) continue;
    if (el.closest('table, [role="dialog"]')) continue;
    const kids = Array.from(el.children).filter((c) => c !== host);
    const withControl = kids.filter((c) => c.matches(CONTROL) || c.querySelector(CONTROL));
    if (withControl.length < 2) continue;
    const display = getComputedStyle(el).display;
    if (display !== 'flex' && display !== 'grid') continue;
    best = el; // later in document order = closer to the table
  }
  return best;
}

const storageKey = (path: string) => `report-columns:${path}`;
const orderKey = (path: string) => `report-column-order:${path}`;

function load<M extends Record<string, string[]>>(key: string): M {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as M) : ({} as M);
  } catch {
    return {} as M;
  }
}

function save(key: string, map: Record<string, string[]>) {
  try {
    const empty = Object.values(map).every((v) => v.length === 0);
    if (empty) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify(map));
  } catch {
    /* storage unavailable — selection just won't persist */
  }
}

/** Same tables, same columns, same elements — so a rescan that found nothing new doesn't re-render. */
function sameTables(a: Registered[], b: Registered[]) {
  if (a.length !== b.length) return false;
  return a.every((t, i) => {
    const u = b[i];
    return (
      t.el === u.el &&
      t.key === u.key &&
      t.title === u.title &&
      t.current.join('\u0001') === u.current.join('\u0001') &&
      t.columns.join('\u0001') === u.columns.join('\u0001') &&
      t.pinned.join('\u0001') === u.pinned.join('\u0001') &&
      JSON.stringify(t.ids) === JSON.stringify(u.ids)
    );
  });
}

/**
 * Wraps a report page and adds a "Columns" filter. The user ticks the columns
 * they want; the rest are hidden from every data table on the page. Hiding
 * works on the rendered tables, so it covers plain <table>s too.
 *
 * DataTable tables can also be rearranged: ↑ / ↓ in this menu, or by dragging
 * a header (DataTable reads the order through `useReportColumnOrder`). Order
 * and hidden columns are saved per report in this browser.
 */
export default function ReportColumnPicker({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  // Keyed by route so each report starts from its own saved selection.
  return <Picker key={pathname} pathname={pathname}>{children}</Picker>;
}

function Picker({ pathname, children }: { pathname: string; children: ReactNode }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [hidden, setHidden] = useState<HiddenMap>(() => load<HiddenMap>(storageKey(pathname)));
  const hiddenRef = useRef<HiddenMap>(hidden);
  const [order, setOrderMap] = useState<OrderMap>(() => load<OrderMap>(orderKey(pathname)));
  const [tables, setTables] = useState<Registered[]>([]);
  const [open, setOpen] = useState(false);
  const frame = useRef(0);
  // Slot appended to the filter row; the button is portalled into it.
  const [host] = useState<HTMLElement | null>(() => {
    if (typeof document === 'undefined') return null;
    const el = document.createElement('div');
    el.style.cssText = 'order:9999;justify-self:end;z-index:30';
    return el;
  });
  const [placed, setPlaced] = useState(false);

  const refresh = useCallback(() => {
    if (!rootRef.current || !host) return;
    const row = findFilterRow(rootRef.current, host);
    let ok = false;
    if (row) {
      // Preferred: inside the page's own filter row, next to the dropdowns.
      if (host.parentElement !== row) row.appendChild(host);
      host.setAttribute('class', 'relative ml-auto flex items-center print:hidden');
      ok = true;
    } else {
      // No filter row: a slim bar right above the first report table, so every
      // report table can still be shown / hidden / rearranged. The bar (and
      // the menu inside it) is excluded from the filter-row search, so the
      // button can't bounce between two spots.
      const first = Array.from(rootRef.current.querySelectorAll('table')).find(eligibleTable);
      const wrap = first?.parentElement;
      const parent = wrap?.parentElement;
      if (wrap && parent && wrap !== rootRef.current) {
        if (host.parentElement !== parent || host.nextElementSibling !== wrap) parent.insertBefore(host, wrap);
        host.setAttribute('class', 'relative flex items-center justify-end px-3 py-2 print:hidden');
        ok = true;
      }
    }
    setPlaced(ok);
    const infos = scan(rootRef.current, ok ? hiddenRef.current : {});
    setTables((prev) => (sameTables(prev, infos) ? prev : infos));
  }, [host]);

  // Re-apply whenever the page re-renders its tables (new data, expand/collapse, filters).
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const observer = new MutationObserver(() => {
      cancelAnimationFrame(frame.current);
      frame.current = requestAnimationFrame(refresh);
    });
    observer.observe(root, { childList: true, subtree: true, characterData: true });
    refresh();
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame.current);
    };
  }, [refresh]);

  // Close on outside click / Escape.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const commit = (next: HiddenMap) => {
    hiddenRef.current = next;
    setHidden(next);
    save(storageKey(pathname), next);
    refresh();
  };

  const commitOrder = useCallback(
    (next: OrderMap) => {
      setOrderMap(next);
      save(orderKey(pathname), next);
    },
    [pathname],
  );

  const reset = () => {
    commit({});
    commitOrder({});
  };

  /** ↑ / ↓ in the menu: swap a column with its movable neighbour. */
  const shift = (t: TableInfo, label: string, dir: -1 | 1) => {
    const list = t.current.filter((l) => movable(t, l));
    const i = list.indexOf(label);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    commitOrder({ ...order, [t.key]: list });
  };

  const api = useMemo<ColumnOrderApi>(() => {
    const find = (el: HTMLTableElement | null) => (el && placed ? tables.find((t) => t.el === el) : undefined);
    return {
      orderFor(el) {
        const t = find(el);
        const saved = t && order[t.key];
        if (!t || !saved?.length) return null;
        return saved.map((l) => t.ids[l]).filter(Boolean);
      },
      canReorder(el) {
        const t = find(el);
        return Boolean(t && t.columns.filter((l) => movable(t, l)).length > 1);
      },
      setOrder(el, keys) {
        const t = find(el);
        if (!t) return;
        const labelById = Object.fromEntries(Object.entries(t.ids).map(([l, id]) => [id, l]));
        const labels = keys.map((k) => labelById[k]).filter((l): l is string => Boolean(l) && movable(t, l));
        commitOrder({ ...order, [t.key]: labels });
      },
      screenTables() {
        if (!placed) return [];
        return tables.map((t) => {
          const hide = new Set(hidden[t.key] || []);
          return {
            title: t.title,
            visible: t.current.filter((l) => !hide.has(l)),
            hidden: t.columns.filter((l) => hide.has(l)),
            moved: t.current.join('\u0001') !== t.columns.join('\u0001'),
          };
        });
      },
    };
  }, [tables, order, placed, commitOrder, hidden]);

  const toggle = (key: string, col: string, show: boolean) => {
    const table = tables.find((t) => t.key === key);
    if (!table) return;
    const cur = new Set(hidden[key] || []);
    if (show) cur.delete(col);
    else {
      // Always keep at least one column visible.
      if (table.columns.length - cur.size <= 1) return;
      cur.add(col);
    }
    commit({ ...hidden, [key]: Array.from(cur) });
  };

  const setAll = (key: string, show: boolean) => {
    const cols = tables.find((t) => t.key === key)?.columns ?? [];
    commit({ ...hidden, [key]: show ? [] : cols.slice(1) });
  };

  const hiddenCount = tables.reduce((n, t) => n + (hidden[t.key]?.filter((c) => t.columns.includes(c)).length || 0), 0);
  const moved = tables.some((t) => (order[t.key]?.length ?? 0) > 0 && t.current.join('\u0001') !== t.columns.join('\u0001'));

  // In the page's filter row, or (no filter row) a bar above the first table.
  // The older fallback — a strip above the whole page — made the screen
  // shake because its open panel looked like a filter row; the search now
  // skips anything inside `host`, and the bar sits next to the table itself.
  const slot = (inner: ReactNode) => (host ? createPortal(<div ref={panelRef} className="relative">{inner}</div>, host) : null);

  return (
    <div ref={rootRef}>
      <style>{`[${HIDE_ATTR}]{display:none !important}
[${NOTE_ATTR}]::before{content:attr(${NOTE_ATTR});display:block;position:sticky;left:0;padding:6px 12px;font-size:12px;font-weight:500;color:var(--primary);background:var(--primary-light);border-bottom:1px solid var(--border-main)}
@media print{[${NOTE_ATTR}]::before{display:none}}`}</style>
      {placed && tables.length > 0 && slot(
        <>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setOpen((o) => !o)}
            leftIcon={<Icon name="view" size={14} />}
            aria-expanded={open}
            aria-haspopup="dialog"
          >
            Columns
            {hiddenCount > 0 && (
              <span
                className="ml-1.5 rounded-full px-1.5 py-px text-[11px] font-semibold"
                style={{ background: 'var(--primary-light)', color: 'var(--primary)' }}
                title={`${hiddenCount} column${hiddenCount === 1 ? '' : 's'} hidden`}
              >
                {hiddenCount} hidden
              </span>
            )}
          </Button>
          {open && (
            <div
              role="dialog"
              aria-label="Choose columns"
              className="absolute right-0 top-full mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-xl border shadow-xl"
              style={{ background: 'var(--bg-card)', borderColor: 'var(--border)' }}
            >
              <div className="flex items-center justify-between border-b px-3 py-2" style={{ borderColor: 'var(--border)' }}>
                <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                  Columns
                </span>
                <button
                  type="button"
                  className="inline-flex items-center gap-1 text-xs font-semibold disabled:opacity-40"
                  style={{ color: 'var(--primary)' }}
                  onClick={reset}
                  disabled={hiddenCount === 0 && !moved}
                  title="Show every column in the original order"
                >
                  <Icon name="refresh" size={12} strokeWidth={2} />
                  Reset
                </button>
              </div>
              <div className="max-h-80 overflow-y-auto p-2">
                {tables.map((t) => {
                  const hiddenHere = new Set(hidden[t.key] || []);
                  const canMove = t.columns.filter((l) => movable(t, l)).length > 1;
                  const list = canMove ? t.current : t.columns;
                  const movers = list.filter((l) => movable(t, l));
                  return (
                    <div key={t.key} className="mb-2 last:mb-0">
                      <div className="flex items-center justify-between px-1 py-1">
                        <span className="flex min-w-0 items-center gap-1.5">
                          <span className="truncate text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                            {tables.length > 1 ? t.title : 'Columns'}
                          </span>
                          <span
                            className="shrink-0 rounded-full px-1.5 text-[10px] font-semibold"
                            style={hiddenHere.size > 0 ? { background: 'var(--primary-light)', color: 'var(--primary)' } : { background: 'var(--bg-subtle)', color: 'var(--text-muted)' }}
                          >
                            {t.columns.length - t.columns.filter((c) => hiddenHere.has(c)).length}/{t.columns.length}
                            {hiddenHere.size > 0 ? ` · ${t.columns.filter((c) => hiddenHere.has(c)).length} hidden` : ''}
                          </span>
                        </span>
                        <span className="flex gap-2 text-[11px] font-semibold" style={{ color: 'var(--primary)' }}>
                          <button type="button" onClick={() => setAll(t.key, true)}>All</button>
                          <button type="button" onClick={() => setAll(t.key, false)}>None</button>
                        </span>
                      </div>
                      {list.map((col) => {
                        const at = movers.indexOf(col);
                        return (
                          <div key={col} className="flex items-center gap-1 rounded-md px-2 py-1 hover:bg-[var(--bg-hover)]">
                            <Checkbox
                              label={col}
                              className="min-w-0 flex-1"
                              checked={!hiddenHere.has(col)}
                              onChange={(v) => toggle(t.key, col, v)}
                            />
                            {canMove && (at < 0 ? (
                              <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }} title="Pinned columns stay first">
                                Pinned
                              </span>
                            ) : (
                              <span className="flex shrink-0 items-center">
                                <MoveButton label={`Move ${col} up`} disabled={at === 0} onClick={() => shift(t, col, -1)} icon="arrow-up" />
                                <MoveButton label={`Move ${col} down`} disabled={at === movers.length - 1} onClick={() => shift(t, col, 1)} icon="arrow-down" />
                              </span>
                            ))}
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
              {tables.some((t) => t.columns.filter((l) => movable(t, l)).length > 1) && (
                <p className="border-t px-3 py-2 text-[11px]" style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}>
                  Tip: you can also drag a column header left or right.
                </p>
              )}
            </div>
          )}
        </>
      )}
      <ColumnOrderContext.Provider value={api}>{children}</ColumnOrderContext.Provider>
    </div>
  );
}

function MoveButton({ label, disabled, onClick, icon }: { label: string; disabled: boolean; onClick: () => void; icon: 'arrow-up' | 'arrow-down' }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="inline-flex h-6 w-6 items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-subtle)] disabled:cursor-not-allowed disabled:opacity-30"
      style={{ color: 'var(--text-secondary)' }}
    >
      <Icon name={icon} size={13} strokeWidth={2} />
    </button>
  );
}
