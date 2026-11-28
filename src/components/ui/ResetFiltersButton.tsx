'use client';

/**
 * The one Reset button for every filter bar: the dashboard's look (primary-coloured
 * text, circular-arrow icon, and a round badge with how many filters are set).
 * Show it only while at least one filter differs from its default.
 */

import { RotateCcw } from 'lucide-react';

export default function ResetFiltersButton({
  onClick,
  count,
  label = 'Reset',
  title = 'Put every filter back to its default',
  className = '',
  global = false,
}: {
  onClick: () => void;
  /** How many filters are currently set; the badge is hidden when omitted or 0. */
  count?: number;
  label?: string;
  title?: string;
  className?: string;
  /** The app shell's fallback Reset: it hides itself when a page shows its own. */
  global?: boolean;
}) {
  return (
    <button
      type="button"
      data-tour-auto="reset-filters"
      {...(global ? { 'data-filter-reset-global': '' } : { 'data-filter-reset': '' })}
      onClick={onClick}
      title={title}
      className={`flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition hover:bg-[var(--bg-hover)] ${className}`.trim()}
      style={{ color: 'var(--primary)' }}
    >
      <RotateCcw size={13} aria-hidden="true" />
      {label}
      {count ? (
        <span className="grid h-4 min-w-4 place-items-center rounded-full px-1 text-[10px] font-bold text-white" style={{ backgroundColor: 'var(--primary)' }}>
          {count}
        </span>
      ) : null}
    </button>
  );
}
