'use client';

import { useCallback, useEffect, useState } from 'react';

/**
 * `useState` for how a page is laid out (pane width, stacked or side by side,
 * a folded section), remembered in this browser. Separate from
 * usePersistedState, which holds filters: a layout choice is not a filter, so
 * the page's Reset button neither appears for it nor clears it.
 */
export function useLayoutPref<T>(key: string, initial: T): [T, (next: T | ((prev: T) => T)) => void] {
  const storageKey = `layout:${key}`;
  const [value, setValue] = useState<T>(initial);

  // Applied after mount, so the server and the first client render agree.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw !== null) queueMicrotask(() => setValue(JSON.parse(raw) as T));
    } catch {
      /* storage blocked — keep the initial layout */
    }
  }, [storageKey]);

  const set = useCallback(
    (next: T | ((prev: T) => T)) => {
      setValue((prev) => {
        const v = typeof next === 'function' ? (next as (p: T) => T)(prev) : next;
        try {
          localStorage.setItem(storageKey, JSON.stringify(v));
        } catch {
          /* ignore */
        }
        return v;
      });
    },
    [storageKey]
  );
  return [value, set];
}
