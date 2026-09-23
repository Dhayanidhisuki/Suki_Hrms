'use client';

import { ReactNode, useMemo, type CSSProperties } from 'react';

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
  /** Pin this column while the rest of the table scrolls horizontally. Pass a pixel width so header and body cells line up; only leading columns (in array order) should be pinned. */
  stickyWidth?: number;
  /** Highlight this cell as a genuine exception (subtle warning background) when true. */
  warn?: (row: T) => boolean;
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
  onPageChange?: (page: number) => void;
  onEdit?: (row: T) => void;
  onDelete?: (row: T) => void;
  /** Extra per-row action(s) rendered before Edit/Delete in the Actions cell. */
  renderRowActions?: (row: T) => ReactNode;
  /**
   * React key per row. Defaults to row.id, which is unique within a single
   * table — but not across a merged dataset, where two modules can both
   * carry id 9. Was declared but never read until now, so any caller passing
   * it was silently ignored.
   */
  rowKey?: (row: T) => string | number;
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
  /** `text` (default) keeps the existing "Edit"/"Delete" links every consumer already expects. `icon` swaps them for pencil/trash icon buttons — opt in per page. */
  actionStyle?: 'text' | 'icon';
  /**
   * Leading checkbox column for multi-row selection (e.g. a bulk-action
   * toolbar). Fully opt-in — omit all three and the table renders exactly as
   * before. `selectedKeys` should use the same identity as `rowKey`/`row.id`.
   */
  selectedKeys?: Set<string | number>;
  onToggleRow?: (row: T) => void;
  onToggleAll?: (checked: boolean) => void;
}

/** Same pencil glyph as the section-header Edit button (src/components/employees/SectionCard.tsx), kept visually consistent app-wide. */
const PencilIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z" />
    <path d="m15 5 4 4" />
  </svg>
);

const TrashIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M3 6h18" /><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" /><path d="M10 11v6" /><path d="M14 11v6" />
  </svg>
);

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

const SearchIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="11" cy="11" r="8" />
    <path d="m21 21-4.3-4.3" />
  </svg>
);

const Chevron = ({ dir, double }: { dir: 'left' | 'right'; double?: boolean }) => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    {double ? (
      <>
        <path d={dir === 'left' ? 'm11 17-5-5 5-5' : 'm13 17 5-5-5-5'} />
        <path d={dir === 'left' ? 'm18 17-5-5 5-5' : 'm6 17 5-5-5-5'} />
      </>
    ) : (
      <path d={dir === 'left' ? 'm15 18-6-6 6-6' : 'm9 18 6-6-6-6'} />
    )}
  </svg>
);

export default function DataTable<T extends { id: number }>({
  columns,
  data,
  pagination,
  loading,
  searchValue,
  searchPlaceholder = 'Search...',
  onSearchChange,
  filters,
  onPageChange,
  onEdit,
  onDelete,
  rowKey,
  renderRowActions,
  emptyMessage = 'No records found.',
  variant = 'default',
  zebra = false,
  actionStyle = 'text',
  selectedKeys,
  onToggleRow,
  onToggleAll,
}: DataTableProps<T>) {
  const card = variant === 'card';
  const hasActions = Boolean(onEdit || onDelete || renderRowActions);
  const selectable = Boolean(selectedKeys && onToggleRow);
  const colSpan = columns.length + (hasActions ? 1 : 0) + (selectable ? 1 : 0);
  const sticky = useMemo(() => stickyOffsets(columns), [columns]);
  const allSelected = selectable && data.length > 0 && data.every((row) => selectedKeys!.has(rowKey ? rowKey(row) : row.id));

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
    <table className="min-w-full text-sm">
      <thead>
        <tr style={{ backgroundColor: 'var(--bg-subtle)' }}>
          {selectable && (
            <th className="w-10 px-4 py-3">
              <input
                type="checkbox"
                checked={allSelected}
                onChange={(e) => onToggleAll?.(e.target.checked)}
                aria-label={allSelected ? 'Deselect all rows' : 'Select all rows'}
                className="h-4 w-4 cursor-pointer rounded"
              />
            </th>
          )}
          {columns.map((col) => (
            <th
              key={col.key}
              className={`px-4 py-3 text-xs font-semibold ${col.numeric || sticky.has(col.key) ? 'whitespace-nowrap' : ''} ${col.numeric ? 'text-right' : 'text-left'} ${col.className ?? ''}`}
              style={{ color: 'var(--text-secondary)', zIndex: sticky.has(col.key) ? 2 : undefined, ...stickyCellStyle(col, 'var(--bg-subtle)') }}
            >
              {col.label}
            </th>
          ))}
          {hasActions && (
            <th className="px-4 py-3 text-right text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
              Actions
            </th>
          )}
        </tr>
      </thead>
      <tbody>
        {loading ? (
          <tr>
            <td colSpan={colSpan} className="px-4 py-8 text-center" style={{ color: 'var(--foreground-muted)' }}>
              Loading...
            </td>
          </tr>
        ) : data.length === 0 ? (
          <tr>
            <td colSpan={colSpan} className="px-4 py-8 text-center" style={{ color: 'var(--foreground-muted)' }}>
              {emptyMessage}
            </td>
          </tr>
        ) : (
          data.map((row, idx) => {
            const zebraBg = zebra && idx % 2 === 1 ? 'var(--surface-muted)' : 'transparent';
            return (
            <tr
              key={rowKey ? rowKey(row) : row.id}
              className="transition-colors hover:bg-[var(--bg-hover)]"
              style={{ borderTop: '1px solid var(--border-main)', backgroundColor: zebraBg }}
              onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--surface-hover)')}
              onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = zebraBg)}
            >
              {selectable && (
                <td className="px-4 py-3">
                  <input
                    type="checkbox"
                    checked={selectedKeys!.has(rowKey ? rowKey(row) : row.id)}
                    onChange={() => onToggleRow?.(row)}
                    aria-label="Select row"
                    className="h-4 w-4 cursor-pointer rounded"
                  />
                </td>
              )}
              {columns.map((col) => {
                const raw = (row as Record<string, unknown>)[col.key];
                const numericVal = col.numericValue ? col.numericValue(row) : typeof raw === 'number' ? raw : undefined;
                const isZero = col.numeric && numericVal === 0;
                const isWarn = col.warn?.(row) ?? false;
                const cellBg = isWarn ? 'var(--warning-soft)' : sticky.has(col.key) ? (zebra && idx % 2 === 1 ? 'var(--surface-muted)' : 'var(--bg-card)') : undefined;
                return (
                  <td
                    key={col.key}
                    className={`px-4 py-3 text-[13px] ${col.numeric || sticky.has(col.key) ? 'whitespace-nowrap' : ''} ${col.numeric ? 'text-right tabular-nums' : ''} ${col.className ?? ''}`}
                    style={{
                      color: isZero ? 'var(--foreground-muted)' : 'var(--text-primary)',
                      opacity: isZero ? 0.55 : 1,
                      ...stickyCellStyle(col, cellBg ?? 'transparent'),
                      ...(isWarn && !sticky.has(col.key) ? { backgroundColor: 'var(--warning-soft)' } : undefined),
                    }}
                  >
                    {col.render ? col.render(row) : String(raw ?? '—')}
                  </td>
                );
              })}
              {hasActions && (
                <td className="px-4 py-3 text-right whitespace-nowrap">
                  {renderRowActions && (
                    <span className={`inline-flex items-center ${onEdit || onDelete ? 'mr-3' : ''}`}>
                      {renderRowActions(row)}
                    </span>
                  )}
                  {onEdit && (
                    actionStyle === 'icon' ? (
                      <button
                        onClick={() => onEdit(row)}
                        title="Edit"
                        aria-label="Edit"
                        className="mr-2 inline-flex h-7 w-7 items-center justify-center rounded-lg transition-colors hover:bg-[var(--surface-hover)]"
                        style={{ color: 'var(--accent)' }}
                      >
                        <PencilIcon />
                      </button>
                    ) : (
                      <button
                        onClick={() => onEdit(row)}
                        className="text-xs font-medium mr-3 hover:underline"
                        style={{ color: 'var(--accent)' }}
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
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-red-500 transition-colors hover:bg-[var(--surface-hover)]"
                      >
                        <TrashIcon />
                      </button>
                    ) : (
                      <button
                        onClick={() => onDelete(row)}
                        className="text-xs font-medium hover:underline text-red-500"
                      >
                        Delete
                      </button>
                    )
                  )}
                </td>
              )}
            </tr>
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
        {(onSearchChange || filters) && (
          <div className="flex flex-wrap items-center gap-2">
            {onSearchChange && (
              <input
                type="text"
                value={searchValue ?? ''}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder={searchPlaceholder}
                className="min-w-[200px] flex-1 rounded-xl border px-3 py-2 text-sm focus:outline-none focus:ring-1"
                style={{
                  backgroundColor: 'var(--surface)',
                  color: 'var(--foreground)',
                  borderColor: 'var(--border)',
                }}
              />
            )}
            {filters}
          </div>
        )}

        <div className="overflow-x-auto rounded-2xl border" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
          {table}
        </div>

        {pagination && pagination.totalPages > 1 && (
          <div className="flex items-center justify-between">
            <span className="text-xs" style={{ color: 'var(--foreground-muted)' }}>
              {pagination.total} record{pagination.total !== 1 ? 's' : ''}
            </span>
            <div className="flex items-center gap-2">
              <button
                onClick={() => onPageChange?.(pagination.page - 1)}
                disabled={pagination.page <= 1}
                className="rounded border px-2 py-1 text-xs disabled:opacity-40"
                style={{ borderColor: 'var(--border)', color: 'var(--foreground)' }}
              >
                Prev
              </button>
              <span className="text-xs" style={{ color: 'var(--foreground-muted)' }}>
                Page {pagination.page} of {pagination.totalPages}
              </span>
              <button
                onClick={() => onPageChange?.(pagination.page + 1)}
                disabled={pagination.page >= pagination.totalPages}
                className="rounded border px-2 py-1 text-xs disabled:opacity-40"
                style={{ borderColor: 'var(--border)', color: 'var(--foreground)' }}
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  /* ── Card (redesigned) layout ──────────────────────────────────────── */
  return (
    <div className="overflow-hidden rounded-2xl border" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
      {(onSearchChange || filters) && (
        <div className="flex flex-wrap items-center gap-3 border-b px-4 py-3" style={{ borderColor: 'var(--border)' }}>
          {onSearchChange && (
            <label
              className="flex min-w-[240px] flex-1 items-center gap-2 rounded-xl border px-3 py-2 text-sm focus-within:ring-1"
              style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-main)', color: 'var(--text-muted)' }}
            >
              <SearchIcon />
              <input
                type="text"
                value={searchValue ?? ''}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder={searchPlaceholder}
                className="w-full bg-transparent focus:outline-none"
                style={{ color: 'var(--foreground)' }}
              />
            </label>
          )}
          {filters}
        </div>
      )}

      <div className="overflow-x-auto">{table}</div>

      {pagination && pagination.total > 0 && (
        <div className="flex items-center justify-center gap-1 border-t px-4 py-3" style={{ borderColor: 'var(--border)' }}>
          <PageButton disabled={pagination.page <= 1} onClick={() => onPageChange?.(1)} label="First page">
            <Chevron dir="left" double />
          </PageButton>
          <PageButton disabled={pagination.page <= 1} onClick={() => onPageChange?.(pagination.page - 1)} label="Previous page">
            <Chevron dir="left" />
          </PageButton>
          {pageItems(pagination.page, Math.max(1, pagination.totalPages)).map((item, i) =>
            item === '…' ? (
              <span key={`e${i}`} className="px-2 text-xs" style={{ color: 'var(--foreground-muted)' }}>
                …
              </span>
            ) : (
              <PageButton key={item} active={item === pagination.page} onClick={() => onPageChange?.(item)} label={`Page ${item}`}>
                {item}
              </PageButton>
            ),
          )}
          <PageButton disabled={pagination.page >= pagination.totalPages} onClick={() => onPageChange?.(pagination.page + 1)} label="Next page">
            <Chevron dir="right" />
          </PageButton>
          <PageButton disabled={pagination.page >= pagination.totalPages} onClick={() => onPageChange?.(pagination.totalPages)} label="Last page">
            <Chevron dir="right" double />
          </PageButton>
        </div>
      )}
    </div>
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
        backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
        color: active ? 'var(--accent)' : 'var(--foreground)',
      }}
      onMouseEnter={(e) => {
        if (!active && !disabled) e.currentTarget.style.backgroundColor = 'var(--surface-hover)';
      }}
      onMouseLeave={(e) => {
        if (!active) e.currentTarget.style.backgroundColor = 'transparent';
      }}
    >
      {children}
    </button>
  );
}
