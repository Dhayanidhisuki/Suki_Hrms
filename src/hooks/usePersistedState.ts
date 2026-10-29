'use client';

/**
 * `useState` for a list page's filter / search / sort / page-size state that
 * survives leaving the page and coming back (open a record, return by any
 * route). The value is remembered per browser tab (sessionStorage) under the
 * page path + `name`, and changes only when the user changes it or presses the
 * page's Reset button (which just sets the state back to its initial value).
 *
 *   const [status, setStatus] = usePersistedState('status', 'all');
 *
 * First render always uses `initial` (so server and client agree); the saved
 * value is applied right after mount.
 */

import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { usePathname } from 'next/navigation';

export function usePersistedState<T>(name: string, initial: T): [T, Dispatch<SetStateAction<T>>] {
  const pathname = usePathname();
  const key = `filterstate:${pathname}:${name}`;
  const [value, setValue] = useState<T>(initial);
  const loaded = useRef(false);

  // Restore after mount.
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(key);
      if (raw !== null) setValue(JSON.parse(raw) as T);
    } catch {
      /* storage blocked or unreadable — keep the initial value */
    }
    // The save effect below must not run with the initial value in this same pass.
    queueMicrotask(() => {
      loaded.current = true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once per page
  }, [key]);

  // Remember changes (not the initial render, which would overwrite the saved value).
  useEffect(() => {
    if (!loaded.current) return;
    try {
      sessionStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* ignore */
    }
  }, [key, value]);

  const set = useCallback<Dispatch<SetStateAction<T>>>((v) => setValue(v), []);
  return [value, set];
}
