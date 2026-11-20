'use client';

/**
 * Rows-per-page choice for a table (2026-11-20): 10 / 25 / 50 / 100 / All,
 * remembered per page in this browser. `0` means All.
 *
 * Server-paged pages: `const pager = usePageSize(20);` → fetch with
 * `limit=${pager.limit}` and pass `pageSize={pager.pageSize}` +
 * `onPageSizeChange={(n) => { pager.setPageSize(n); setPage(1); }}` to DataTable.
 * DataTable's client paging uses the same hook by itself.
 */

import { useCallback, useState } from 'react';
import { usePathname } from 'next/navigation';

export const PAGE_SIZE_OPTIONS = [10, 25, 50, 100] as const;
/** The `limit` sent for "All" — the most any list endpoint is asked for at once. */
export const ALL_ROWS_LIMIT = 5000;

const storageKey = (path: string, scope?: string) => `table-page-size:${path}${scope ? `#${scope}` : ''}`;

function readStored(path: string, scope: string | undefined, fallback: number): number {
  try {
    const raw = window.localStorage.getItem(storageKey(path, scope));
    if (raw === null) return fallback;
    const n = Number(raw);
    return Number.isInteger(n) && n >= 0 ? n : fallback;
  } catch {
    return fallback;
  }
}

export function usePageSize(defaultSize = 20, scope?: string) {
  const path = usePathname() ?? '';
  const [pageSize, setSize] = useState<number>(() => (typeof window === 'undefined' ? defaultSize : readStored(path, scope, defaultSize)));
  const setPageSize = useCallback(
    (n: number) => {
      setSize(n);
      try {
        window.localStorage.setItem(storageKey(path, scope), String(n));
      } catch {
        /* private mode — the choice just isn't remembered */
      }
    },
    [path, scope],
  );
  return { pageSize, setPageSize, limit: pageSize === 0 ? ALL_ROWS_LIMIT : pageSize };
}
