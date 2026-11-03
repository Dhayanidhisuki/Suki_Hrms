'use client';

/**
 * The per-user show / hide store behind the "−" on dashboard cards, plus the
 * same control for the Reports module.
 *
 * Hiding a card moves it into a "Hidden" tray at the top of its page, where
 * "+" brings it back. The choice is the viewer's own, kept in browser storage
 * (a convenience, not a setting — clearing site data simply shows everything
 * again), and shared live by every tab.
 *
 * Dashboard pages opt in card by card (dashboard/hide/Hideable). Reports pages
 * opt in as a whole: <ReportHideScope> (in the Reports layout) makes every
 * KPICard, chart card and donut card beneath it hideable through <AutoHide>,
 * with no per-page change. Outside a scope <AutoHide> renders its children
 * untouched, so KPICard and the chart cards behave exactly as before elsewhere.
 *
 * This file imports nothing from the UI barrel on purpose: KPICard and the
 * chart cards import it, so reaching back into the barrel would be circular.
 */

import { createContext, useCallback, useContext, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import { EyeOff, Minus, Plus } from 'lucide-react';

export interface HiddenEntry {
  id: string;
  title: string;
}

const STORAGE_KEY = 'hrms.dashboard.hidden.v1';
const EVENT = 'hrms-dashboard-hidden';
const EMPTY: HiddenEntry[] = [];

let cacheRaw: string | null | undefined;
let cacheVal: HiddenEntry[] = EMPTY;

function read(): HiddenEntry[] {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return EMPTY;
  }
  if (raw === cacheRaw) return cacheVal;
  cacheRaw = raw;
  try {
    const parsed = raw ? JSON.parse(raw) : [];
    cacheVal = Array.isArray(parsed) ? parsed.filter((e) => e && typeof e.id === 'string') : EMPTY;
  } catch {
    cacheVal = EMPTY;
  }
  return cacheVal;
}

function write(next: HiddenEntry[]) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    /* storage blocked — the change just won't persist */
  }
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(cb: () => void) {
  window.addEventListener('storage', cb);
  window.addEventListener(EVENT, cb);
  return () => {
    window.removeEventListener('storage', cb);
    window.removeEventListener(EVENT, cb);
  };
}

export function useHiddenPanels() {
  const hidden = useSyncExternalStore(subscribe, read, () => EMPTY);
  const ids = useMemo(() => new Set(hidden.map((e) => e.id)), [hidden]);
  const hide = useCallback((id: string, title: string) => {
    const cur = read();
    if (!cur.some((e) => e.id === id)) write([...cur, { id, title }]);
  }, []);
  const show = useCallback((id: string) => write(read().filter((e) => e.id !== id)), []);
  const showAll = useCallback((prefix: string) => write(read().filter((e) => !e.id.startsWith(prefix))), []);
  return { hidden, isHidden: (id: string) => ids.has(id), hide, show, showAll };
}

/** "Hidden: [Card +] [Chart +] · Show all" — renders nothing when nothing is hidden. */
export function HiddenTray({ scope }: { scope: string }) {
  const { hidden, show, showAll } = useHiddenPanels();
  const mine = hidden.filter((e) => e.id.startsWith(`${scope}:`));
  if (!mine.length) return null;
  return (
    <div
      data-export-skip
      className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-dashed px-3 py-2 text-xs"
      style={{ borderColor: 'var(--border-main)', color: 'var(--text-muted)' }}
    >
      <EyeOff size={13} aria-hidden="true" />
      <span className="font-semibold">Hidden</span>
      {mine.map((e) => (
        <button
          key={e.id}
          type="button"
          onClick={() => show(e.id)}
          className="flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 font-medium transition hover:bg-[var(--bg-hover)]"
          style={{ borderColor: 'var(--border-main)', color: 'var(--text-secondary)' }}
          title={`Show ${e.title}`}
        >
          {e.title}
          <Plus size={12} aria-hidden="true" />
        </button>
      ))}
      {mine.length > 1 && (
        <button type="button" onClick={() => showAll(`${scope}:`)} className="ml-1 cursor-pointer font-semibold hover:underline" style={{ color: 'var(--primary)' }}>
          Show all
        </button>
      )}
    </div>
  );
}

export function MinusButton({ title, onClick, className = '' }: { title: string; onClick: () => void; className?: string }) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      data-export-skip
      aria-label={`Hide ${title}`}
      title={`Hide ${title}`}
      className={`grid h-6 w-6 shrink-0 cursor-pointer place-items-center rounded-full border transition hover:bg-[var(--bg-hover)] ${className}`}
      style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)', color: 'var(--text-muted)' }}
    >
      <Minus size={13} aria-hidden="true" />
    </button>
  );
}

/** Set by <ReportHideScope>; null everywhere else, which turns <AutoHide> off. */
const AutoHideScope = createContext<string | null>(null);

/** Makes every KPI / chart / donut card beneath it hideable, with its tray on top. */
export function ReportHideScope({ scope, children }: { scope: string; children: ReactNode }) {
  return (
    <AutoHideScope.Provider value={scope}>
      <HiddenTray scope={scope} />
      {children}
    </AutoHideScope.Provider>
  );
}

/**
 * Wraps one card with the corner "−". A no-op outside a <ReportHideScope>.
 * The wrapper is a flex column whose first child grows, so a card keeps
 * stretching to its grid cell (and keeps its own margin) exactly as when it
 * was the grid item itself.
 */
export function AutoHide({ title, children }: { title: string; children: ReactNode }) {
  const scope = useContext(AutoHideScope);
  const { isHidden, hide } = useHiddenPanels();
  if (scope === null) return <>{children}</>;
  const id = `${scope}:${title}`;
  if (isHidden(id)) return null;
  return (
    <div className="group relative flex min-w-0 flex-col [&>*:first-child]:flex-1">
      {children}
      <MinusButton
        title={title}
        onClick={() => hide(id, title)}
        className="absolute -right-2 -top-2 z-10 opacity-0 shadow-sm transition-opacity group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-60"
      />
    </div>
  );
}
