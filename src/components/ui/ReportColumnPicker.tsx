'use client';

import { ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePathname } from 'next/navigation';
import Icon from '@/components/layout/NavIcons';
import Button from '@/components/ui/Button';
import Checkbox from '@/components/ui/Checkbox';

interface TableInfo {
  /** Stable key for saved selections — heading + column labels, not position. */
  key: string;
  /** Label for the group in the picker. */
  title: string;
  columns: string[];
}

/** Hidden column labels per table key. */
type HiddenMap = Record<string, string[]>;

const HIDE_ATTR = 'data-col-hidden';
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
function scan(root: HTMLElement, hidden: HiddenMap): TableInfo[] {
  const infos: TableInfo[] = [];
  const tables = Array.from(root.querySelectorAll('table'));
  const seenSigs = new Map<string, number>();
  let idx = 0;
  for (const table of tables) {
    // Tables inside another table's cells are expanded-detail content —
    // registering them would shift every later table's saved selection.
    if (table.parentElement?.closest('table')) continue;
    const cells = headerCells(table);
    if (!cells) continue;
    const labels = labelsFor(cells);
    if (labels.filter(Boolean).length < MIN_COLUMNS) continue;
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
    const cols = cells.length;
    for (const tr of Array.from(table.rows)) {
      const row = Array.from(tr.cells);
      // Detail / group rows (colSpan, different cell count) are left untouched.
      if (row.length !== cols || row.some((c) => c.colSpan > 1)) continue;
      row.forEach((cell, i) => {
        const want = Boolean(labels[i]) && hide.has(labels[i]);
        if (want) {
          if (!cell.hasAttribute(HIDE_ATTR)) cell.setAttribute(HIDE_ATTR, '');
        } else if (cell.hasAttribute(HIDE_ATTR)) cell.removeAttribute(HIDE_ATTR);
      });
    }
    infos.push({ key, title: tableTitle(table, idx), columns: labels.filter(Boolean) });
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

function loadHidden(path: string): HiddenMap {
  try {
    const raw = window.localStorage.getItem(storageKey(path));
    return raw ? (JSON.parse(raw) as HiddenMap) : {};
  } catch {
    return {};
  }
}

function saveHidden(path: string, map: HiddenMap) {
  try {
    const empty = Object.values(map).every((v) => v.length === 0);
    if (empty) window.localStorage.removeItem(storageKey(path));
    else window.localStorage.setItem(storageKey(path), JSON.stringify(map));
  } catch {
    /* storage unavailable — selection just won't persist */
  }
}

/**
 * Wraps a report page and adds a "Columns" filter. The user ticks the columns
 * they want; the rest are hidden from every data table on the page. This works
 * on the rendered tables, so no report's data, fetch or export logic is touched
 * (exports still contain every column).
 */
export default function ReportColumnPicker({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  // Keyed by route so each report starts from its own saved selection.
  return <Picker key={pathname} pathname={pathname}>{children}</Picker>;
}

function Picker({ pathname, children }: { pathname: string; children: ReactNode }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [hidden, setHidden] = useState<HiddenMap>(() => loadHidden(pathname));
  const hiddenRef = useRef<HiddenMap>(hidden);
  const [tables, setTables] = useState<TableInfo[]>([]);
  const [open, setOpen] = useState(false);
  const frame = useRef(0);
  // Slot appended to the filter row; the button is portalled into it.
  const [host] = useState<HTMLElement | null>(() => {
    if (typeof document === 'undefined') return null;
    const el = document.createElement('div');
    el.className = 'relative ml-auto flex items-center print:hidden';
    el.style.cssText = 'order:9999;justify-self:end;z-index:30';
    return el;
  });
  const [placed, setPlaced] = useState(false);

  const refresh = useCallback(() => {
    if (!rootRef.current || !host) return;
    const row = findFilterRow(rootRef.current, host);
    if (row && host.parentElement !== row) row.appendChild(host);
    setPlaced(Boolean(row));
    // Columns is offered only inside a page's own filter row. A report without
    // one (e.g. Employee Summary) gets no picker — and no hiding, since there
    // would be no way to bring a hidden column back.
    const infos = scan(rootRef.current, row ? hiddenRef.current : {});
    setTables((prev) => (JSON.stringify(prev) === JSON.stringify(infos) ? prev : infos));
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
    saveHidden(pathname, next);
    refresh();
  };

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

  // Only inside the page's filter row. The old fallback — a strip above the
  // page — made the screen shake: its own open panel (a flex box holding the
  // button and the checkboxes) looked like a filter row, so the button kept
  // jumping between the two.
  const slot = (inner: ReactNode) => (host ? createPortal(<div ref={panelRef} className="relative">{inner}</div>, host) : null);

  return (
    <div ref={rootRef}>
      <style>{`[${HIDE_ATTR}]{display:none !important}`}</style>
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
            Columns{hiddenCount > 0 ? ` · ${tables.reduce((n, t) => n + t.columns.length, 0) - hiddenCount} shown` : ''}
          </Button>
          {open && (
            <div
              role="dialog"
              aria-label="Choose columns"
              className="absolute right-0 top-full mt-2 w-72 rounded-xl border shadow-xl"
              style={{ background: 'var(--bg-card)', borderColor: 'var(--border)' }}
            >
              <div className="flex items-center justify-between border-b px-3 py-2" style={{ borderColor: 'var(--border)' }}>
                <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                  Choose columns
                </span>
                <button
                  type="button"
                  className="text-xs font-semibold"
                  style={{ color: 'var(--primary)' }}
                  onClick={() => commit({})}
                >
                  Show all
                </button>
              </div>
              <div className="max-h-80 overflow-y-auto p-2">
                {tables.map((t) => {
                  const hiddenHere = new Set(hidden[t.key] || []);
                  return (
                    <div key={t.key} className="mb-2 last:mb-0">
                      <div className="flex items-center justify-between px-1 py-1">
                        <span className="truncate text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                          {tables.length > 1 ? t.title : 'Columns'}
                        </span>
                        <span className="flex gap-2 text-[11px] font-semibold" style={{ color: 'var(--primary)' }}>
                          <button type="button" onClick={() => setAll(t.key, true)}>All</button>
                          <button type="button" onClick={() => setAll(t.key, false)}>None</button>
                        </span>
                      </div>
                      {t.columns.map((col) => (
                        <div key={col} className="rounded-md px-2 py-1 hover:bg-[var(--bg-hover)]">
                          <Checkbox
                            label={col}
                            className="w-full"
                            checked={!hiddenHere.has(col)}
                            onChange={(v) => toggle(t.key, col, v)}
                          />
                        </div>
                      ))}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </>
      )}
      {children}
    </div>
  );
}
