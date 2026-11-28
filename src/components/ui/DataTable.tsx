'use client';

import { Fragment, ReactNode, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import Icon, { type IconName } from '@/components/layout/NavIcons';
import { guessColumnIcon } from '@/lib/columnIcon';
import EmptyState from './EmptyState';
import Checkbox from './Checkbox';
import { isCompactColumn, personPlainCell, richCell, useRichTables } from './RichTables';
import { useReportColumnOrder } from './ReportColumnPicker';
import { useReportEmployeeLink } from './ReportEmployeeLinks';
import { useRouter } from 'next/navigation';
import { PAGE_SIZE_OPTIONS, usePageSize } from '@/hooks/usePageSize';

export interface Column<T> {
  key: string;
  label: ReactNode;
  render?: (row: T) => ReactNode;
  sortable?: boolean;
  className?: string;
  /** Right-align, tabular-nums, and mute the cell when its value is exactly 0. */
  numeric?: boolean;
  /**
   * Raw number backing a `render`-formatted numeric cell, used only to decide
   * whether to mute it as a zero — e.g. a column that renders "2.00h" still
   * needs the plain 2 to compare against 0.
   */
  numericValue?: (row: T) => number;
  /** Raw value to sort `sortable`/`rich` columns by, for a cell whose `render` reads a nested or computed field the column's flat `key` can't reach (e.g. `row.employee.oldEmployeeCode`). Takes priority over the plain `row[key]` lookup. */
  sortValue?: (row: T) => string | number | null;
  /** Pin this column while the rest of the table scrolls horizontally. Pass a pixel width so header and body cells line up; only leading columns (in array order) should be pinned. */
  stickyWidth?: number;
  /** Highlight this cell as a genuine exception (subtle warning background) when true. */
  warn?: (row: T) => boolean;
  /**
   * Header icon. Omit to let the table guess one from a plain-string `label`
   * (see lib/columnIcon.ts) — pass `false` to force no icon even when a guess
   * would otherwise match.
   */
  icon?: IconName | false;
}

export interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

interface DataTableProps<T> {
  columns: Column<T>[];
  data: T[];
  pagination?: Pagination;
  loading?: boolean;
  searchValue?: string;
  searchPlaceholder?: string;
  onSearchChange?: (value: string) => void;
  /** Extra filter controls rendered inline to the right of the search box. */
  filters?: ReactNode;
  /**
   * Put `filters` on the left and let the search box sit hard right, instead
   * of the default search-first order. Matches the masters layout where the
   * status pills are the primary control and search is secondary.
   */
  filtersLead?: boolean;
  onPageChange?: (page: number) => void;
  onView?: (row: T) => void;
  onEdit?: (row: T) => void;
  onDelete?: (row: T) => void;
  /** Extra per-row action(s) rendered before Edit/Delete in the Actions cell. */
  renderRowActions?: (row: T) => ReactNode;
  /**
   * Whole-row click — e.g. open a detail drawer or navigate to a record. The
   * selection and Actions cells stopPropagation; a custom `render` cell that
   * carries its own button/link should stopPropagation itself.
   */
  onRowClick?: (row: T) => void;
  /**
   * Optional expandable-row content: return non-null to render a full-width
   * row directly beneath that data row (accordion style). Callers that
   * don't pass it get exactly the old single-row rendering.
   */
  renderExpandedRow?: (row: T) => ReactNode;
  /**
   * React key per row. Defaults to row.id, which is unique within a single
   * table — but not across a merged dataset, where two modules can both
   * carry id 9. Was declared but never read until now, so any caller passing
   * it was silently ignored. REQUIRED for rows without an `id` field (falls
   * back to the row index, which breaks keys on reorder) and for row
   * selection on id-less data.
   */
  rowKey?: (row: T) => string | number;
  /**
   * Scroll to and briefly highlight the row whose `rowKey`/`id` matches this
   * value — e.g. the `?open=123` a notification's deep link lands on, so
   * clicking it drops the admin onto the exact pending request instead of
   * just the queue page it's in. Compared as a string so a numeric id and a
   * URL query string both match. No-op when unset or nothing matches.
   */
  highlightKey?: string | number;
  emptyMessage?: string;
  /**
   * `default` — the original look (plain search input, bordered table,
   * "N records · Prev / Next" footer), used everywhere.
   * `card` — the redesigned look (single card with a search+filters toolbar,
   * numbered centred pagination), opted into by redesigned pages only.
   */
  variant?: 'default' | 'card';
  /** Alternate row backgrounds for easier scanning on wide/dense tables. Opt-in so existing tables don't shift unannounced. */
  zebra?: boolean;
  /**
   * Badge plain-text cells by column type (codes, people, status, category)
   * and highlight the search match. Defaults to the surrounding <RichTables>
   * (on for every report); rich tables are also striped.
   */
  richCells?: boolean;
  /** `icon` (default) shows pencil/trash/eye icon buttons for Edit/Delete/View. `text` falls back to the original "Edit"/"Delete"/"View" links, for a page that needs it. */
  actionStyle?: 'text' | 'icon';
  /**
   * Leading checkbox column for multi-row selection (e.g. a bulk-action
   * toolbar). Fully opt-in — omit all three and the table renders exactly as
   * before. `selectedKeys` should use the same identity as `rowKey`/`row.id`.
   */
  selectedKeys?: Set<string | number>;
  onToggleRow?: (row: T) => void;
  onToggleAll?: (checked: boolean) => void;
  /**
   * When true, `data` is the FULL dataset (not a pre-paginated slice) —
   * DataTable searches, sorts (`Column.sortable`), status-filters, and
   * paginates it entirely client-side, with no network round-trip per
   * keystroke/click. Only correct when the caller actually fetched
   * everything; a page-only subset here would silently sort/filter less
   * than the real dataset. `pagination`/`onPageChange` are ignored in this
   * mode — DataTable owns paging itself. `searchValue`/`onSearchChange`
   * still work if passed (e.g. to sync the query into a URL param), but the
   * filtering itself happens internally either way.
   */
  clientPaging?: boolean;
  /** Page size for `clientPaging`. Defaults to 20, matching the server-paged default elsewhere. */
  clientPageSize?: number;
  /**
   * Rows-per-page picker (2026-11-20). Client-paged tables always show it and
   * remember the choice; a server-paged table shows it when it passes
   * `onPageSizeChange` (and its current `pageSize`, 0 = All) — see usePageSize.
   */
  pageSize?: number;
  onPageSizeChange?: (size: number) => void;
  /**
   * Field on T holding an `isActive`-style boolean — renders an "All /
   * Active / Inactive" select next to search. Only meaningful (and only
   * rendered) with `clientPaging`, for the same reason sort is: filtering
   * a boolean on only the current server page would under-count silently.
   */
  statusFilterKey?: string;
  /**
   * Server-side sort (opt-in, independent of `clientPaging`): the caller
   * owns the sort state (e.g. synced to the URL) and re-fetches on change.
   * When set (including `null`, meaning "no sort applied"), `Column.sortable`
   * headers become clickable and call `onSortChange` with the next state —
   * same asc → desc → none cycle as `clientPaging`'s own sort, just reported
   * outward instead of applied locally. Ignored when `clientPaging` is true.
   */
  sortState?: { key: string; dir: SortDir } | null;
  onSortChange?: (next: { key: string; dir: SortDir } | null) => void;
  /**
   * Reports only: an Employee / Name / Emp ID cell opens that employee's page
   * (see ReportEmployeeLinks). On by default; pass false where the row click
   * already opens something for that person.
   */
  employeeLinks?: boolean;
}

type SortDir = 'asc' | 'desc';

type SortKind = 'number' | 'date';

const MONTHS: Record<string, number> = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };

/**
 * Timestamp for a date-looking value, or null. Accepts Date, ISO
 * ("2026-11-16", "2026-11"), "16-11-2026"/"16/11/2026" (day first, Indian
 * style), "16 Nov 2026", "Nov 2026" and "November 2026".
 */
function dateValue(raw: unknown): number | null {
  if (raw instanceof Date) return Number.isNaN(raw.getTime()) ? null : raw.getTime();
  if (typeof raw !== 'string') return null;
  const s = raw.trim();
  let m = /^(\d{4})-(\d{2})(?:-(\d{2}))?(?:[T ].*)?$/.exec(s);
  if (m) {
    const full = s.length > 10 ? new Date(s).getTime() : NaN;
    return Number.isNaN(full) ? Date.UTC(+m[1], +m[2] - 1, m[3] ? +m[3] : 1) : full;
  }
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(s);
  if (m) return Date.UTC(+m[3], +m[2] - 1, +m[1]);
  m = /^(?:(\d{1,2})[ -])?([A-Za-z]{3})[a-z]*[ -,']*(\d{2}|\d{4})$/.exec(s);
  if (m && MONTHS[m[2].toLowerCase()] != null) {
    const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    return Date.UTC(y, MONTHS[m[2].toLowerCase()], m[1] ? +m[1] : 1);
  }
  return null;
}

/** Number from a raw cell (number, or a formatted string like "₹1,234.50" / "2.00h"), or null. */
function numberValue(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(/[₹,\s%]|Rs\.?|h$|hrs?$/gi, '');
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) return null;
  return Number(cleaned);
}

const DATE_LABEL = /date|month|period|\bdob\b|\bdoj\b|joined|joining|birth|from|to\b|\bon\b|created|updated|time|expiry|valid|year/i;

/**
 * Reports: which columns get ascending/descending arrows on their own —
 * numbers (declared `numeric`, or every sampled value is a number) and dates
 * (every sampled value parses as a date). Text columns stay unsortable unless
 * the page marks them `sortable`.
 */
function detectSortKind<T>(col: Column<T>, rows: T[]): SortKind | null {
  if (col.numeric || col.numericValue) return 'number';
  const sample: unknown[] = [];
  for (const row of rows) {
    const v = (row as Record<string, unknown>)[col.key];
    if (v != null && v !== '' && v !== '—') sample.push(v);
    if (sample.length >= 25) break;
  }
  if (sample.length === 0) return null;
  if (sample.every((v) => typeof v === 'number')) return 'number';
  const label = typeof col.label === 'string' ? col.label : '';
  if (sample.every((v) => dateValue(v) != null) && (DATE_LABEL.test(label) || DATE_LABEL.test(col.key) || sample.every((v) => v instanceof Date || /^\d{4}-\d{2}-\d{2}/.test(String(v))))) return 'date';
  return null;
}

/** Column value for sorting: sortValue()/numericValue() if the column has one, else the raw field (parsed when it's a number/date column). */
function sortValueOf<T>(row: T, col: Column<T>, kind?: SortKind | null): string | number | null {
  if (col.sortValue) return col.sortValue(row);
  if (col.numericValue) return col.numericValue(row);
  const raw = (row as Record<string, unknown>)[col.key];
  if (kind === 'date') return dateValue(raw);
  if (kind === 'number') return numberValue(raw);
  if (raw == null || raw === '') return null;
  return typeof raw === 'number' ? raw : String(raw);
}

/** Cumulative left offsets for columns carrying `stickyWidth`, keyed by column key. Only leading columns should be pinned — a sticky column after a non-sticky one would overlap it while scrolling. */
function stickyOffsets<T>(columns: Column<T>[]): Map<string, { left: number; width: number; isLast: boolean }> {
  const map = new Map<string, { left: number; width: number; isLast: boolean }>();
  let left = 0;
  const stickyCols = columns.filter((c) => c.stickyWidth != null);
  stickyCols.forEach((c, i) => {
    map.set(c.key, { left, width: c.stickyWidth!, isLast: i === stickyCols.length - 1 });
    left += c.stickyWidth!;
  });
  return map;
}

/**
 * Apply a saved column order (column keys). Pinned columns stay first in their
 * own order; a column the saved order doesn't know (new since it was saved)
 * goes back to its default position; keys that no longer exist are ignored.
 */
function applyColumnOrder<T>(columns: Column<T>[], order: string[] | null): Column<T>[] {
  if (!order?.length) return columns;
  const pinned = columns.filter((c) => c.stickyWidth != null);
  const free = columns.filter((c) => c.stickyWidth == null);
  const byKey = new Map(free.map((c) => [c.key, c]));
  const out = order.map((k) => byKey.get(k)).filter((c): c is Column<T> => Boolean(c));
  const placed = new Set(out.map((c) => c.key));
  free.forEach((c, i) => {
    if (!placed.has(c.key)) out.splice(Math.min(i, out.length), 0, c);
  });
  return [...pinned, ...out];
}

/** Builds the page-number strip: 1 2 3 4 5 … (with ellipsis) around the current page. */
function pageItems(current: number, total: number): Array<number | '…'> {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const items: Array<number | '…'> = [];
  const start = Math.max(1, Math.min(current - 2, total - 4));
  const end = Math.min(total, start + 4);
  if (start > 1) {
    items.push(1);
    if (start > 2) items.push('…');
  }
  for (let p = start; p <= end; p++) items.push(p);
  if (end < total) {
    if (end < total - 1) items.push('…');
    items.push(total);
  }
  return items;
}

const SearchIcon = () => <Icon name="search" size={16} strokeWidth={2} />;

/** NavIcons only draws the right-pointing glyph; 'left' is the same path mirrored via CSS. */
const Chevron = ({ dir, double }: { dir: 'left' | 'right'; double?: boolean }) => (
  <Icon
    name={double ? 'chevron-double' : 'chevron'}
    size={16}
    strokeWidth={2}
    style={dir === 'left' ? { transform: 'rotate(180deg)' } : undefined}
  />
);


/**
 * One row action, as an icon.
 *
 * `title` plus `aria-label` on purpose: the glyph alone is the whole control,
 * so the hover tooltip is what a sighted user reads and the label is what a
 * screen reader announces. Delete stays neutral until hover — a row of red
 * buttons reads as a table full of errors.
 */
export function RowAction({
  label,
  onClick,
  tone = 'default',
  children,
}: {
  label: string;
  onClick: () => void;
  tone?: 'default' | 'danger';
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      className={`inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md border border-transparent text-[var(--text-muted)] transition-colors ${
        tone === 'danger'
          ? 'hover:border-[var(--color-danger)]/30 hover:bg-[var(--color-danger-bg)] hover:text-[var(--color-danger)]'
          : 'hover:border-[var(--primary)]/30 hover:bg-[var(--primary-light)] hover:text-[var(--primary)]'
      }`}
    >
      {children}
    </button>
  );
}

export default function DataTable<T extends object>({
  columns,
  data,
  pagination,
  loading,
  searchValue,
  searchPlaceholder = 'Search...',
  onSearchChange,
  filters,
  filtersLead = false,
  onPageChange,
  onView,
  onEdit,
  onDelete,
  onRowClick,
  rowKey,
  highlightKey,
  renderRowActions,
  renderExpandedRow,
  emptyMessage = 'No records found.',
  variant = 'default',
  zebra: zebraProp = false,
  richCells,
  actionStyle = 'icon',
  selectedKeys,
  onToggleRow,
  onToggleAll,
  clientPaging = false,
  clientPageSize = 20,
  pageSize: serverPageSize,
  onPageSizeChange,
  statusFilterKey,
  sortState,
  onSortChange,
  employeeLinks = true,
}: DataTableProps<T>) {
  const richCtx = useRichTables();
  const rich = richCells ?? richCtx;
  const zebra = zebraProp || rich;
  // Report tables get a stronger, larger header band so the columns read at a glance.
  const headBg = rich ? 'color-mix(in srgb, var(--primary) 9%, var(--bg-card))' : 'var(--bg-subtle)';
  const card = variant === 'card';
  const hasActions = Boolean(onView || onEdit || onDelete || renderRowActions);
  const selectable = Boolean(selectedKeys && onToggleRow);
  const sticky = useMemo(() => stickyOffsets(columns), [columns]);

  // ── Column order (Reports only) ─────────────────────────────────────────
  // Inside the Reports layout the user can rearrange columns (Columns menu or
  // header drag); everywhere else `orderApi` is null and nothing changes.
  const orderApi = useReportColumnOrder();
  const linkApi = useReportEmployeeLink();
  const linkFor = employeeLinks ? linkApi : null;
  const router = useRouter();
  const [tableEl, setTableEl] = useState<HTMLTableElement | null>(null);
  const viewColumns = applyColumnOrder(columns, orderApi?.orderFor(tableEl) ?? null);
  const draggable = Boolean(orderApi?.canReorder(tableEl));
  const defaultIndex = useMemo(() => new Map(columns.map((c, i) => [c.key, i])), [columns]);
  const [drag, setDrag] = useState<{ from: string; over?: string; after?: boolean } | null>(null);
  const dropColumn = () => {
    if (!drag?.over || drag.over === drag.from) return setDrag(null);
    const keys = viewColumns.filter((c) => c.stickyWidth == null).map((c) => c.key).filter((k) => k !== drag.from);
    const at = keys.indexOf(drag.over);
    keys.splice(at + (drag.after ? 1 : 0), 0, drag.from);
    orderApi?.setOrder(tableEl, keys);
    setDrag(null);
  };

  // ── Client-side search/sort/status-filter/pagination (opt-in) ──────────
  const [clientSearch, setClientSearch] = useState('');
  const [clientPage, setClientPage] = useState(1);
  const clientPager = usePageSize(clientPageSize, 'client');
  const [internalSort, setInternalSort] = useState<{ key: string; dir: SortDir } | null>(null);
  // Server sort is controlled by the caller (`sortState`/`onSortChange`);
  // client sort stays internal state, same as before this prop existed.
  // Report tables (rich) that hold every row locally — not server-sorted and
  // not split across server pages — sort in the browser too, so their number
  // and date columns get ascending/descending arrows without page changes.
  const localSort = clientPaging || (rich && !onSortChange && !(pagination && pagination.totalPages > 1));
  const sortKinds = useMemo(() => {
    const map = new Map<string, SortKind | null>();
    for (const col of columns) map.set(col.key, rich ? detectSortKind(col, data) : (col.numeric || col.numericValue ? 'number' : null));
    return map;
  }, [columns, data, rich]);
  const sort = localSort ? internalSort : (onSortChange ? (sortState ?? null) : null);
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');

  const byStatus = useMemo(() => {
    if (!clientPaging || !statusFilterKey || statusFilter === 'all') return data;
    return data.filter((row) => Boolean((row as Record<string, unknown>)[statusFilterKey]) === (statusFilter === 'active'));
  }, [clientPaging, statusFilterKey, statusFilter, data]);

  const bySearch = useMemo(() => {
    if (!clientPaging) return byStatus;
    const q = clientSearch.trim().toLowerCase();
    if (!q) return byStatus;
    return byStatus.filter((row) =>
      columns.some((col) => {
        // A rendered column is searched through its sortValue when it has one (the
        // rendered cell is JSX, not text); a plain column through its field.
        const raw = col.render ? col.sortValue?.(row) : (row as Record<string, unknown>)[col.key];
        return raw != null && String(raw).toLowerCase().includes(q);
      }),
    );
  }, [clientPaging, byStatus, clientSearch, columns]);

  const sorted = useMemo(() => {
    if (!localSort || !sort) return bySearch;
    const col = columns.find((c) => c.key === sort.key);
    if (!col) return bySearch;
    const kind = sortKinds.get(col.key);
    const dir = sort.dir === 'asc' ? 1 : -1;
    return [...bySearch].sort((a, b) => {
      const va = sortValueOf(a, col, kind);
      const vb = sortValueOf(b, col, kind);
      // Blanks always sink to the bottom, whichever way the column is sorted.
      if (va == null || vb == null) return va == null ? (vb == null ? 0 : 1) : -1;
      if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * dir;
      return String(va).localeCompare(String(vb), undefined, { numeric: true }) * dir;
    });
  }, [localSort, sort, bySearch, columns, sortKinds]);

  // 0 = All rows on one page.
  const clientSize = clientPager.pageSize === 0 ? Math.max(1, sorted.length) : clientPager.pageSize;
  const clientTotalPages = Math.max(1, Math.ceil(sorted.length / clientSize));
  const effectiveClientPage = Math.min(clientPage, clientTotalPages);

  const displayedData = clientPaging ? sorted.slice((effectiveClientPage - 1) * clientSize, effectiveClientPage * clientSize) : localSort ? sorted : data;
  const effectivePagination: Pagination | undefined = clientPaging
    ? { page: effectiveClientPage, limit: clientSize, total: sorted.length, totalPages: clientTotalPages }
    : pagination;
  const sizePicker = clientPaging
    ? { value: clientPager.pageSize, set: (n: number) => { clientPager.setPageSize(n); setClientPage(1); } }
    : onPageSizeChange
      ? { value: serverPageSize ?? pagination?.limit ?? 20, set: onPageSizeChange }
      : null;
  const effectiveSearchValue = clientPaging ? clientSearch : searchValue;
  const handleSearchChange = (v: string) => {
    if (clientPaging) {
      setClientSearch(v);
      setClientPage(1);
    }
    onSearchChange?.(v);
  };
  const handlePageChange = (p: number) => {
    if (clientPaging) setClientPage(p);
    else onPageChange?.(p);
  };
  const toggleSort = (key: string) => {
    const next: { key: string; dir: SortDir } | null =
      sort?.key === key ? (sort.dir === 'asc' ? { key, dir: 'desc' } : null) : { key, dir: 'asc' };
    if (localSort) {
      setInternalSort(next);
      setClientPage(1);
    } else {
      onSortChange?.(next);
    }
  };
  // Distinguishes "this table has no rows at all" from "a search/filter is
  // hiding every row" — the former needs the plain empty state (e.g. an Add
  // prompt), the latter needs a way back out. In clientPaging mode `data` is
  // the whole fetched dataset, so a non-empty data with an empty displayed
  // slice means a filter did it; without clientPaging, `data` is already the
  // filtered server page, so a non-empty search string is the signal instead.
  const isFilteredEmpty = clientPaging
    ? displayedData.length === 0 && data.length > 0
    : displayedData.length === 0 && Boolean(searchValue?.trim());
  const clearFilters = () => {
    if (clientPaging) {
      setClientSearch('');
      setStatusFilter('all');
      setClientPage(1);
    }
    onSearchChange?.('');
  };

  const colSpan = columns.length + (hasActions ? 1 : 0) + (selectable ? 1 : 0);
  // Row identity: rowKey wins, then row.id, then the row index (last resort —
  // fine for React keys on a static slice, wrong for selection membership,
  // which is why the rowKey doc makes it required for id-less selected rows).
  const keyOf = (row: T, index?: number): string | number => rowKey?.(row) ?? (row as { id?: number | string }).id ?? index ?? 0;
  const allSelected = selectable && displayedData.length > 0 && displayedData.every((row) => selectedKeys!.has(keyOf(row)));

  // Scroll the highlighted row into view once per highlightKey — re-running
  // on `displayedData` too since the match may not exist yet on first paint
  // (e.g. the page's own fetch hasn't resolved when this mounts).
  const scrolledToKey = useRef<string | number | undefined>(undefined);
  useEffect(() => {
    if (highlightKey === undefined || scrolledToKey.current === highlightKey) return;
    const match = displayedData.some((row, idx) => String(keyOf(row, idx)) === String(highlightKey));
    if (!match) return;
    scrolledToKey.current = highlightKey;
    document.getElementById(`datatable-row-${String(highlightKey)}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [highlightKey, displayedData]);

  const statusFilterControl = clientPaging && statusFilterKey && (
    <select
      value={statusFilter}
      onChange={(e) => {
        setStatusFilter(e.target.value as 'all' | 'active' | 'inactive');
        setClientPage(1);
      }}
      className="rounded-xl border px-3 py-2 text-sm focus:outline-none focus:ring-1"
      style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', borderColor: 'var(--border-main)' }}
      aria-label="Filter by status"
    >
      <option value="all">All statuses</option>
      <option value="active">Active</option>
      <option value="inactive">Inactive</option>
    </select>
  );

  /** Shared by header and body so a pinned column's edge lines up exactly. */
  function stickyCellStyle(col: Column<T>, rowBg: string): CSSProperties {
    const s = sticky.get(col.key);
    if (!s) return {};
    return {
      position: 'sticky',
      left: s.left,
      minWidth: s.width,
      maxWidth: s.width,
      backgroundColor: rowBg,
      boxShadow: s.isLast ? '1px 0 0 var(--border-main)' : undefined,
    };
  }

  const table = (
    <table data-tour-auto="table" ref={setTableEl} className="min-w-full text-sm">
      <thead>
        <tr style={{ backgroundColor: headBg, ...(rich ? { boxShadow: 'inset 0 -2px 0 color-mix(in srgb, var(--primary) 35%, transparent)' } : undefined) }}>
          {selectable && (
            <th className="w-10 px-3 py-2">
              <Checkbox
                checked={allSelected}
                indeterminate={!allSelected && displayedData.some((row) => selectedKeys!.has(keyOf(row)))}
                onChange={(checked) => onToggleAll?.(checked)}
                aria-label={allSelected ? 'Deselect all rows' : 'Select all rows'}
              />
            </th>
          )}
          {viewColumns.map((col, i) => {
            // Reports: number/date columns sort on their own; elsewhere only `sortable` ones.
            const canSort = localSort
              ? Boolean(col.sortable || (rich && sortKinds.get(col.key)))
              : Boolean(col.sortable && onSortChange);
            const active = sort?.key === col.key;
            const canDrag = draggable && col.stickyWidth == null;
            const dropMark = drag?.over === col.key && drag.from !== col.key
              ? (drag.after ? 'inset -3px 0 0 var(--primary)' : 'inset 3px 0 0 var(--primary)')
              : undefined;
            const headerIcon = col.icon === false ? undefined : col.icon ?? (typeof col.label === 'string' ? guessColumnIcon(col.label) : undefined);
            return (
              <th
                key={col.key}
                data-col-id={col.key}
                data-col-index={defaultIndex.get(col.key)}
                data-col-pinned={col.stickyWidth != null ? '' : undefined}
                draggable={canDrag || undefined}
                onDragStart={canDrag ? (e) => {
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', col.key);
                  setDrag({ from: col.key });
                } : undefined}
                onDragOver={canDrag ? (e) => {
                  if (!drag) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  const r = e.currentTarget.getBoundingClientRect();
                  const after = e.clientX > r.left + r.width / 2;
                  if (drag.over !== col.key || drag.after !== after) setDrag({ ...drag, over: col.key, after });
                } : undefined}
                onDrop={canDrag ? (e) => {
                  e.preventDefault();
                  dropColumn();
                } : undefined}
                onDragEnd={canDrag ? () => setDrag(null) : undefined}
                onClick={canSort ? () => toggleSort(col.key) : undefined}
                className={`px-3 ${rich ? 'py-2.5 text-[13.5px] font-semibold tracking-[0.01em]' : 'py-2 text-xs font-semibold'} ${col.numeric || sticky.has(col.key) || (rich && isCompactColumn(col.key, col.label)) ? 'whitespace-nowrap' : ''} ${rich && isCompactColumn(col.key, col.label) && !col.stickyWidth ? 'w-px' : ''} ${col.numeric ? 'text-right' : 'text-left'} ${canSort ? 'cursor-pointer select-none' : canDrag ? 'cursor-grab select-none' : ''} ${i > 0 ? 'border-l' : ''} ${col.className ?? ''}`}
                style={{
                  color: rich ? 'var(--text-primary)' : 'var(--text-secondary)',
                  zIndex: sticky.has(col.key) ? 2 : undefined,
                  borderColor: 'var(--border-main)',
                  ...stickyCellStyle(col, headBg),
                  ...(drag?.from === col.key ? { opacity: 0.45 } : undefined),
                  ...(dropMark ? { boxShadow: dropMark } : undefined),
                }}
              >
                <span className={`inline-flex items-center gap-1.5 ${col.numeric ? 'justify-end' : ''}`}>
                  {headerIcon && <Icon name={headerIcon} size={rich ? 15 : 13} strokeWidth={2} style={rich ? { color: 'var(--primary)' } : { opacity: 0.6 }} />}
                  {col.label}
                  {canSort && (
                    <span
                      className="inline-flex items-center -space-x-1"
                      title={active ? (sort!.dir === 'asc' ? 'Ascending — click for descending' : 'Descending — click to clear') : 'Click to sort ascending'}
                      aria-label={active ? (sort!.dir === 'asc' ? 'Sorted ascending' : 'Sorted descending') : 'Not sorted'}
                    >
                      <Icon name="arrow-up" size={12} strokeWidth={2.25} style={{ opacity: active && sort!.dir === 'asc' ? 1 : 0.3, color: active && sort!.dir === 'asc' ? 'var(--primary)' : undefined }} />
                      <Icon name="arrow-down" size={12} strokeWidth={2.25} style={{ opacity: active && sort!.dir === 'desc' ? 1 : 0.3, color: active && sort!.dir === 'desc' ? 'var(--primary)' : undefined }} />
                    </span>
                  )}
                </span>
              </th>
            );
          })}
          {hasActions && (
            <th
              className={`px-3 text-right font-semibold whitespace-nowrap ${rich ? 'py-2.5 text-[13.5px]' : 'py-2 text-xs'}`}
              style={{ color: rich ? 'var(--text-primary)' : 'var(--text-secondary)', position: 'sticky', right: 0, zIndex: 2, backgroundColor: headBg, boxShadow: '-1px 0 0 var(--border-main)' }}
            >
              Actions
            </th>
          )}
        </tr>
      </thead>
      <tbody>
        {loading ? (
          <tr>
            <td colSpan={colSpan} className="px-4 py-8 text-center" style={{ color: 'var(--text-muted)' }}>
              Loading...
            </td>
          </tr>
        ) : displayedData.length === 0 ? (
          <tr>
            <td colSpan={colSpan}>
              {isFilteredEmpty ? (
                <EmptyState
                  title="No matching records"
                  description="Try a different search term or status."
                  compact
                  action={
                    <button
                      type="button"
                      onClick={clearFilters}
                      className="rounded-lg border px-3 py-1.5 text-xs font-medium"
                      style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}
                    >
                      Clear filters
                    </button>
                  }
                />
              ) : (
                <EmptyState title={emptyMessage} compact />
              )}
            </td>
          </tr>
        ) : (
          displayedData.map((row, idx) => {
            const rowId = keyOf(row, idx);
            const isHighlighted = highlightKey !== undefined && String(rowId) === String(highlightKey);
            const zebraBg = isHighlighted ? 'var(--primary-light)' : zebra && idx % 2 === 1 ? 'var(--bg-subtle)' : 'transparent';
            const expanded = renderExpandedRow?.(row);
            return (
            <Fragment key={rowId}>
            <tr
              id={`datatable-row-${String(rowId)}`}
              className={`group transition-colors hover:bg-[var(--bg-hover)] ${onRowClick ? 'cursor-pointer' : ''}`}
              style={{
                borderTop: '1px solid var(--border-main)',
                backgroundColor: zebraBg,
                ...(isHighlighted ? { boxShadow: 'inset 0 0 0 1px var(--primary)' } : {}),
              }}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--bg-hover)')}
              onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = zebraBg)}
            >
              {selectable && (
                <td className="px-3 py-2 align-middle" onClick={onRowClick ? (e) => e.stopPropagation() : undefined}>
                  <Checkbox
                    checked={selectedKeys!.has(keyOf(row))}
                    onChange={() => onToggleRow?.(row)}
                    aria-label="Select row"
                  />
                </td>
              )}
              {viewColumns.map((col) => {
                const raw = (row as Record<string, unknown>)[col.key];
                const numericVal = col.numericValue ? col.numericValue(row) : typeof raw === 'number' ? raw : undefined;
                const isZero = col.numeric && numericVal === 0;
                const isWarn = col.warn?.(row) ?? false;
                const cellBg = isWarn ? 'var(--color-warning-bg)' : sticky.has(col.key) ? (zebra && idx % 2 === 1 ? 'var(--bg-subtle)' : 'var(--bg-card)') : undefined;
                const href = linkFor?.(row as Record<string, unknown>, col.key, col.label) ?? null;
                const open = (e: React.SyntheticEvent) => {
                  e.stopPropagation();
                  router.push(href!);
                };
                return (
                  <td
                    key={col.key}
                    {...(href
                      ? {
                          role: 'link',
                          tabIndex: 0,
                          title: 'Open this employee',
                          onClick: open,
                          onKeyDown: (e: React.KeyboardEvent) => {
                            if (e.key === 'Enter') open(e);
                          },
                        }
                      : {})}
                    className={`px-3 py-2 align-middle text-[13px] ${col.numeric || sticky.has(col.key) || (rich && isCompactColumn(col.key, col.label)) ? 'whitespace-nowrap' : ''} ${col.numeric ? 'text-right tabular-nums' : ''} ${href ? 'cursor-pointer hover:underline hover:decoration-[var(--primary)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--primary)]' : ''} ${col.className ?? ''}`}
                    style={{
                      color: isZero ? 'var(--text-muted)' : 'var(--text-primary)',
                      opacity: isZero ? 0.55 : 1,
                      ...stickyCellStyle(col, cellBg ?? 'transparent'),
                      ...(isWarn && !sticky.has(col.key) ? { backgroundColor: 'var(--color-warning-bg)' } : undefined),
                    }}
                  >
                    {rich
                      ? richCell(col.key, col.label, col.numeric, col.render ? col.render(row) : (raw == null ? '—' : typeof raw === 'number' ? raw : String(raw)), effectiveSearchValue, row as Record<string, unknown>)
                      : personPlainCell(col.key, col.label, col.render ? col.render(row) : String(raw ?? '—'), effectiveSearchValue, row as Record<string, unknown>)}
                  </td>
                );
              })}
              {hasActions && (
                <td
                  // Opaque so scrolled content doesn't show through, but it follows the row's hover
                  // colour (an inline background here stayed unhighlighted while the rest of the row lit up).
                  className={`px-3 py-2 align-middle text-right whitespace-nowrap group-hover:bg-[var(--bg-hover)] ${isHighlighted ? 'bg-[var(--primary-light)]' : zebraBg === 'transparent' ? 'bg-[var(--bg-card)]' : 'bg-[var(--bg-subtle)]'}`}
                  onClick={onRowClick ? (e) => e.stopPropagation() : undefined}
                  style={{ position: 'sticky', right: 0, boxShadow: '-1px 0 0 var(--border-main)' }}
                >
                  {renderRowActions && (
                    <span className={`inline-flex items-center ${onView || onEdit || onDelete ? 'mr-3' : ''}`}>
                      {renderRowActions(row)}
                    </span>
                  )}
                  {onView && (
                    actionStyle === 'icon' ? (
                      <button
                        onClick={() => onView(row)}
                        title="View"
                        aria-label="View"
                        className="mr-1 inline-flex h-6 w-6 items-center justify-center rounded-lg transition-colors hover:bg-[var(--bg-hover)]"
                        style={{ color: 'var(--primary)' }}
                      >
                        <Icon name="view" size={15} strokeWidth={2} />
                      </button>
                    ) : (
                      <button
                        onClick={() => onView(row)}
                        className="text-xs font-medium mr-3 hover:underline"
                        style={{ color: 'var(--primary)' }}
                      >
                        View
                      </button>
                    )
                  )}
                  {onEdit && (
                    actionStyle === 'icon' ? (
                      <button
                        onClick={() => onEdit(row)}
                        title="Edit"
                        aria-label="Edit"
                        className="mr-1 inline-flex h-6 w-6 items-center justify-center rounded-lg transition-colors hover:bg-[var(--bg-hover)]"
                        style={{ color: 'var(--primary)' }}
                      >
                        <Icon name="edit" size={15} strokeWidth={2} />
                      </button>
                    ) : (
                      <button
                        onClick={() => onEdit(row)}
                        className="text-xs font-medium mr-3 hover:underline"
                        style={{ color: 'var(--primary)' }}
                      >
                        Edit
                      </button>
                    )
                  )}
                  {onDelete && (
                    actionStyle === 'icon' ? (
                      <button
                        onClick={() => onDelete(row)}
                        title="Delete"
                        aria-label="Delete"
                        className="inline-flex h-6 w-6 items-center justify-center rounded-lg transition-colors hover:bg-[var(--bg-hover)]"
                        style={{ color: 'var(--color-danger)' }}
                      >
                        <Icon name="delete" size={15} strokeWidth={2} />
                      </button>
                    ) : (
                      <button
                        onClick={() => onDelete(row)}
                        className="text-xs font-medium hover:underline"
                        style={{ color: 'var(--color-danger)' }}
                      >
                        Delete
                      </button>
                    )
                  )}
                </td>
              )}
            </tr>
            {expanded != null && (
              <tr style={{ borderTop: '1px solid var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
                <td colSpan={colSpan} className="px-4 py-4">
                  {expanded}
                </td>
              </tr>
            )}
            </Fragment>
            );
          })
        )}
      </tbody>
    </table>
  );

  /* ── Default (original) layout ─────────────────────────────────────── */
  if (!card) {
    return (
      <div className="space-y-3">
        {(onSearchChange || filters || clientPaging) && (
          <div className="flex flex-wrap items-center gap-2">
            {filtersLead && filters}
            {(onSearchChange || clientPaging) && (
              <input
                type="text"
                data-tour-auto="search"
                value={effectiveSearchValue ?? ''}
                onChange={(e) => handleSearchChange(e.target.value)}
                placeholder={searchPlaceholder}
                className={`rounded-xl border px-3 py-2 text-sm focus:outline-none focus:ring-1 ${filtersLead ? 'ml-auto w-full max-w-[320px]' : 'min-w-[200px] flex-1'}`}
                style={{
                  backgroundColor: 'var(--bg-card)',
                  color: 'var(--text-primary)',
                  borderColor: 'var(--border-main)',
                }}
              />
            )}
            {statusFilterControl}
            {!filtersLead && filters}
          </div>
        )}

        <div className="overflow-x-auto rounded-2xl border" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
          {table}
        </div>

        {effectivePagination && (effectivePagination.totalPages > 1 || (sizePicker && effectivePagination.total > 0)) && (
          <div data-tour-auto="pager" className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
            <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
              {showingText(effectivePagination)}
            </span>
            {effectivePagination.totalPages > 1 && (
            <div className="flex items-center gap-2">
              <button
                onClick={() => handlePageChange(effectivePagination.page - 1)}
                disabled={effectivePagination.page <= 1}
                className="rounded border px-2 py-1 text-xs disabled:opacity-40"
                style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}
              >
                Prev
              </button>
              <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Page {effectivePagination.page} of {effectivePagination.totalPages}
              </span>
              <button
                onClick={() => handlePageChange(effectivePagination.page + 1)}
                disabled={effectivePagination.page >= effectivePagination.totalPages}
                className="rounded border px-2 py-1 text-xs disabled:opacity-40"
                style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}
              >
                Next
              </button>
            </div>
            )}
            {sizePicker && <PageSizeSelect value={sizePicker.value} onChange={sizePicker.set} total={effectivePagination.total} />}
          </div>
        )}
      </div>
    );
  }

  /* ── Card (redesigned) layout ──────────────────────────────────────── */
  return (
    <div className="overflow-hidden rounded-2xl border" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
      {(onSearchChange || filters || clientPaging) && (
        <div className="flex flex-wrap items-center gap-3 border-b px-4 py-3" style={{ borderColor: 'var(--border-main)' }}>
          {filtersLead && filters}
          {(onSearchChange || clientPaging) && (
            <label
              className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-sm focus-within:ring-1 ${filtersLead ? 'ml-auto w-full max-w-[340px]' : 'min-w-[240px] flex-1'}`}
              style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-main)', color: 'var(--text-muted)' }}
            >
              <SearchIcon />
              <input
                type="text"
                data-tour-auto="search"
                value={effectiveSearchValue ?? ''}
                onChange={(e) => handleSearchChange(e.target.value)}
                placeholder={searchPlaceholder}
                className="w-full bg-transparent focus:outline-none"
                style={{ color: 'var(--text-primary)' }}
              />
            </label>
          )}
          {statusFilterControl}
          {!filtersLead && filters}
        </div>
      )}

      <div className="overflow-x-auto">{table}</div>

      {effectivePagination && effectivePagination.total > 0 && (
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 border-t px-4 py-3" style={{ borderColor: 'var(--border-main)' }}>
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
            {showingText(effectivePagination)}
          </span>
          <div className="flex items-center gap-1">
          <PageButton disabled={effectivePagination.page <= 1} onClick={() => handlePageChange(1)} label="First page">
            <Chevron dir="left" double />
          </PageButton>
          <PageButton disabled={effectivePagination.page <= 1} onClick={() => handlePageChange(effectivePagination.page - 1)} label="Previous page">
            <Chevron dir="left" />
          </PageButton>
          {pageItems(effectivePagination.page, Math.max(1, effectivePagination.totalPages)).map((item, i) =>
            item === '…' ? (
              <span key={`e${i}`} className="px-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                …
              </span>
            ) : (
              <PageButton key={item} active={item === effectivePagination.page} onClick={() => handlePageChange(item)} label={`Page ${item}`}>
                {item}
              </PageButton>
            ),
          )}
          <PageButton disabled={effectivePagination.page >= effectivePagination.totalPages} onClick={() => handlePageChange(effectivePagination.page + 1)} label="Next page">
            <Chevron dir="right" />
          </PageButton>
          <PageButton disabled={effectivePagination.page >= effectivePagination.totalPages} onClick={() => handlePageChange(effectivePagination.totalPages)} label="Last page">
            <Chevron dir="right" double />
          </PageButton>
          </div>
          {sizePicker && <PageSizeSelect value={sizePicker.value} onChange={sizePicker.set} total={effectivePagination.total} />}
        </div>
      )}
    </div>
  );
}

/** "Showing 26–50 of 312" */
function showingText(p: Pagination): string {
  if (!p.total) return 'No records';
  const from = (p.page - 1) * p.limit + 1;
  const to = Math.min(p.total, p.page * p.limit);
  return from > p.total ? `${p.total} record${p.total === 1 ? '' : 's'}` : `Showing ${from}–${to} of ${p.total}`;
}

/** 10 / 25 / 50 / 100 / All per page (0 = All). */
function PageSizeSelect({ value, onChange, total }: { value: number; onChange: (n: number) => void; total: number }) {
  const options: number[] = [...PAGE_SIZE_OPTIONS];
  if (value > 0 && !options.includes(value)) options.push(value);
  options.sort((a, b) => a - b);
  return (
    <label className="flex items-center gap-1.5 text-xs" style={{ color: 'var(--text-muted)' }}>
      <span className="sr-only">Rows per page</span>
      <select
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-8 cursor-pointer rounded-lg border px-2 text-xs font-medium focus:outline-none focus:ring-1"
        style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}
        title="Rows per page"
      >
        {options.map((n) => (
          <option key={n} value={n}>
            {n} / page
          </option>
        ))}
        <option value={0}>All ({total})</option>
      </select>
    </label>
  );
}

function PageButton({
  children,
  onClick,
  disabled,
  active,
  label,
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  active?: boolean;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      aria-current={active ? 'page' : undefined}
      className="inline-flex h-8 min-w-8 cursor-pointer items-center justify-center rounded-lg px-2 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-40"
      style={{
        backgroundColor: active ? 'var(--primary-light)' : 'transparent',
        color: active ? 'var(--primary)' : 'var(--text-primary)',
      }}
      onMouseEnter={(e) => {
        if (!active && !disabled) e.currentTarget.style.backgroundColor = 'var(--bg-hover)';
      }}
      onMouseLeave={(e) => {
        if (!active) e.currentTarget.style.backgroundColor = 'transparent';
      }}
    >
      {children}
    </button>
  );
}
