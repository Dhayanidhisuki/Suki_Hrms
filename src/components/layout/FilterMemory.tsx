'use client';

/**
 * Remembers each list page's filters for the whole app.
 *
 * Any page whose filters live in the URL's query string (the dashboards,
 * Employee Master, approvals, ESS lists, …) gets this for free: open a record,
 * come back by any route — menu link, breadcrumb, "Back" button — and the page
 * returns with the same filters. They change only when the user changes them
 * or presses the page's Reset button.
 *
 * Saved per browser tab (sessionStorage), keyed by page path. A link that
 * arrives with its own query (e.g. a dashboard drill-down) wins over the saved
 * one. Pages that keep filters in component state use `usePersistedState`.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import ResetFiltersButton from '@/components/ui/ResetFiltersButton';
import { FILTER_MEMORY_EVENT } from '@/hooks/usePersistedState';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';

const PREFIX = 'filters:';

/** Params that carry one-time context (a record, a token, a tab) — never remembered or restored. */
const ONE_TIME_PARAMS = ['token', 'code', 'state', 'error', 'redirect', 'returnTo', 'next', 'callbackUrl', 'back', 'edit', 'id', 'tab'];

/** Pages whose query is not a list filter: auth, public portals, and record detail pages (…/123/…). */
function isRemembered(pathname: string): boolean {
  if (/^\/(login|reset-password|portal|candidate|logout|api)(\/|$)/.test(pathname)) return false;
  if (/\/\d+(\/|$)/.test(pathname)) return false;
  return true;
}

export default function FilterMemory() {
  const pathname = usePathname();
  const params = useSearchParams();
  const router = useRouter();
  const query = params.toString();
  /** The path we last handled, and whether a restore is still on its way to the URL. */
  const lastPath = useRef<string | null>(null);
  const restoring = useRef(false);

  useEffect(() => {
    if (!isRemembered(pathname)) {
      lastPath.current = pathname;
      return;
    }
    const key = PREFIX + pathname;
    const arriving = lastPath.current !== pathname;
    lastPath.current = pathname;

    try {
      // Arriving with an empty query: bring back what was saved for this page.
      if (arriving && query === '') {
        const saved = sessionStorage.getItem(key);
        if (saved) {
          restoring.current = true;
          router.replace(`${pathname}?${saved}`, { scroll: false });
          return;
        }
      }
      if (restoring.current) {
        if (query === '') return; // the restore has not reached the URL yet
        restoring.current = false;
      }
      // Remember every change, including "all filters cleared".
      const oneTime = ONE_TIME_PARAMS.some((p) => params.has(p));
      if (oneTime) return;
      if (query) sessionStorage.setItem(key, query);
      else sessionStorage.removeItem(key);
    } catch {
      /* storage blocked — filters simply are not remembered */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `params` is covered by `query`
  }, [pathname, query]);

  // Shared Reset: shown on any page that is currently remembering a filter that differs from its default.
  const [remembered, setRemembered] = useState(false);
  const check = useCallback(() => {
    try {
      const urlKey = PREFIX + pathname;
      const statePrefix = `filterstate:${pathname}:`;
      let any = sessionStorage.getItem(urlKey) !== null;
      for (let i = 0; !any && i < sessionStorage.length; i++) {
        if (sessionStorage.key(i)?.startsWith(statePrefix)) any = true;
      }
      setRemembered(any);
    } catch {
      setRemembered(false);
    }
  }, [pathname]);
  useEffect(() => {
    check();
    window.addEventListener(FILTER_MEMORY_EVENT, check);
    return () => window.removeEventListener(FILTER_MEMORY_EVENT, check);
  }, [check, query]);

  const reset = () => {
    try {
      const keys: string[] = [PREFIX + pathname];
      for (let i = 0; i < sessionStorage.length; i++) {
        const k = sessionStorage.key(i);
        if (k?.startsWith(`filterstate:${pathname}:`)) keys.push(k);
      }
      keys.forEach((k) => sessionStorage.removeItem(k));
    } catch {
      /* ignore */
    }
    // A full load puts every filter back to its default, the URL ones and the in-page ones alike.
    window.location.assign(pathname);
  };

  // Hide this one when the page already shows its own Reset, so there is never a pair.
  const [hasOwnReset, setHasOwnReset] = useState(false);
  useEffect(() => {
    const look = () => setHasOwnReset(!!document.querySelector('main [data-filter-reset]'));
    look();
    const observer = new MutationObserver(look);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [pathname, remembered]);

  if (!remembered || hasOwnReset) return null;
  return (
    <div className="mb-1 flex justify-end">
      <ResetFiltersButton
        onClick={reset}
        label="Reset"
        title="This page remembers the filters you set. Reset puts them back to the defaults."
        global
      />
    </div>
  );
}
