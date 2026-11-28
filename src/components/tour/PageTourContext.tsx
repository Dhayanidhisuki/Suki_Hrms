'use client';

/**
 * Lets the top bar's automatic tour (AutoPageTour) know when the open page
 * renders its own hand-written PageTour, so only one Tutorial switch shows.
 */

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

interface Registry {
  /** How many hand-written tours are on the page right now. */
  count: number;
  add: () => void;
  remove: () => void;
}

const PageTourRegistry = createContext<Registry | null>(null);

export function PageTourProvider({ children }: { children: ReactNode }) {
  const [count, setCount] = useState(0);
  const add = useCallback(() => setCount((c) => c + 1), []);
  const remove = useCallback(() => setCount((c) => Math.max(0, c - 1)), []);
  const value = useMemo(() => ({ count, add, remove }), [count, add, remove]);
  return <PageTourRegistry.Provider value={value}>{children}</PageTourRegistry.Provider>;
}

/** Called by a hand-written PageTour while it is mounted. */
export function useRegisterPageTour(on: boolean) {
  const reg = useContext(PageTourRegistry);
  const add = reg?.add;
  const remove = reg?.remove;
  useEffect(() => {
    if (!on || !add || !remove) return;
    add();
    return remove;
  }, [on, add, remove]);
}

/** True while the open page has its own tour. */
export function usePageHasOwnTour() {
  return (useContext(PageTourRegistry)?.count ?? 0) > 0;
}
