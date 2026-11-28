'use client';

/**
 * Pluto's tutorial for every page that has no hand-written one. It sits in
 * the top bar and, when played, scans the open page — title, tabs, KPI
 * cards, filters, search, table, pager, and every button on the page and in
 * a table row — and explains each, top to bottom. Button text comes from
 * autoTourText.ts. The shared UI components carry `data-tour-auto="…"` markers for it.
 *
 * Not shown on dashboards, or on a page that renders its own PageTour
 * (Salary Components, Courses, Recruitment Setup).
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { usePathname } from 'next/navigation';
import PageTour, { type TourStep } from './PageTour';
import { usePageHasOwnTour } from './PageTourContext';
import { allNavLeaves } from '@/components/layout/navigation';
import { explainButton } from './autoTourText';

const NO_STEPS: TourStep[] = [];

const NO_TOUR_PATHS = ['/login', '/forgot-password', '/reset-password', '/access-denied'];

/** Dashboards are left alone. */
const isDashboard = (path: string) => path.split('/').some((seg) => seg === 'dashboard' || seg.endsWith('-dashboard'));

/** `/employees/123` and `/employees/456` share one On/Off. */
const normalise = (path: string) =>
  path
    .split('/')
    .map((seg) => (/^\d+$/.test(seg) || /^[0-9a-f-]{20,}$/i.test(seg) || /^c[a-z0-9]{20,}$/.test(seg) ? '[id]' : seg))
    .join('/');

/** The menu name of the open page: the exact link, else the closest parent link. */
function pageName(path: string): string | null {
  let best: { label: string; len: number } | null = null;
  for (const leaf of allNavLeaves) {
    const href = leaf.href.split('?')[0];
    if (path === href || path.startsWith(href + '/')) {
      if (!best || href.length > best.len) best = { label: leaf.label, len: href.length };
    }
  }
  return best?.label ?? null;
}

const isVisible = (el: HTMLElement) => {
  if (el.closest('.page-tour, [aria-hidden="true"], [hidden]')) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
};

const main = () => document.querySelector('main');

/** First visible match inside the page content. */
const firstIn = (selector: string) =>
  Array.from(main()?.querySelectorAll<HTMLElement>(selector) ?? []).find(isVisible) ?? null;

/** A step that points at an element found when the tour started. */
const at = (el: HTMLElement, emoji: string, title: string, body: TourStep['body']): Part => ({
  el,
  step: { find: () => (el.isConnected ? el : null), emoji, title, body },
});

interface Part {
  el: HTMLElement;
  step: TourStep;
}

/** The words on a button: its screen-reader name, else its text, else its tooltip. */
const labelOf = (el: HTMLElement) =>
  (el.getAttribute('aria-label') || el.textContent || el.getAttribute('title') || '').replace(/\s+/g, ' ').trim();

/** A link drawn as a button (filled or outlined), not a plain text link. */
const looksLikeButton = (el: HTMLElement) => {
  const cs = getComputedStyle(el);
  const filled = cs.backgroundColor !== 'rgba(0, 0, 0, 0)' && cs.backgroundColor !== 'transparent';
  return filled || parseFloat(cs.borderTopWidth) > 0;
};

/** Areas already explained as a whole, so their own buttons are not listed one by one. */
const GROUPED =
  '[data-tour-auto="module-tabs"], [data-tour-auto="status-tabs"], [data-tour-auto="pager"], [data-tour-auto="filters"], [role="tablist"], [data-tour="tour-switch"], [role="dialog"]';

const MAX_BUTTONS = 24;

function buttonParts(used: Set<HTMLElement>): Part[] {
  const root = main();
  if (!root) return [];
  const seen = new Set<string>();
  const parts: Part[] = [];

  const add = (el: HTMLElement, inRow: boolean) => {
    if (used.has(el) || !isVisible(el)) return;
    const label = labelOf(el);
    if (!label || label.length > 48) return;
    const key = (inRow ? 'row:' : '') + label.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    used.add(el);
    const { emoji, text } = explainButton(label, el.getAttribute('title') ?? undefined);
    parts.push(
      at(el, emoji, inRow ? `In each row: ${label}` : label, inRow ? <>{text} It works on that row only.</> : <>{text}</>),
    );
  };

  // Page buttons (outside the table).
  for (const el of Array.from(root.querySelectorAll<HTMLElement>('button, a[href], [role="button"]'))) {
    if (parts.length >= MAX_BUTTONS) break;
    if (el.closest('table') || el.closest(GROUPED)) continue;
    if (el.tagName === 'A' && !looksLikeButton(el)) continue;
    add(el, false);
  }

  // Row buttons: the first row shows what every row can do.
  const row = Array.from(root.querySelectorAll<HTMLElement>('table tbody tr')).find(isVisible);
  if (row) {
    for (const el of Array.from(row.querySelectorAll<HTMLElement>('button, a[href], [role="button"]'))) {
      if (parts.length >= MAX_BUTTONS) break;
      if (el.tagName === 'A' && !looksLikeButton(el)) continue;
      add(el, true);
    }
  }
  return parts;
}

/** Everything on the open page Pluto can point at, top to bottom. */
function scanPage(name: string): TourStep[] {
  const parts: Part[] = [];
  const used = new Set<HTMLElement>();
  const part = (selector: string, emoji: string, title: string, body: TourStep['body']) => {
    const el = firstIn(selector);
    if (el && !used.has(el)) {
      used.add(el);
      parts.push(at(el, emoji, title, body));
    }
  };

  part('h1', '📍', 'You are here', <>This is the page name. The line under it says what the page is for.</>);
  part('[data-tour-auto="module-tabs"]', '🗂️', 'Related pages', <>These tabs open the other pages in this group.</>);
  part('[data-tour-auto="kpis"]', '📊', 'At a glance', <>These cards show the key numbers for this page.</>);
  part('[data-tour-auto="status-tabs"]', '🏷️', 'Filter by status', <>Click a status to list only those records.</>);
  part('[role="tablist"]:not([data-tour-auto])', '📑', 'Sections', <>This page has sections. Click a tab to switch.</>);
  part('[data-tour-auto="filters"]', '🎛️', 'Filters', <>Pick a period or a value to narrow down what you see.</>);
  part('[data-tour-auto="search"], input[type="search"]', '🔍', 'Search', <>Type a name or code to find a record quickly.</>);
  part('[data-tour-auto="table"], table', '📋', 'Your list', <>All records are listed here. Click a column heading to sort by it.</>);
  part('[data-tour-auto="pager"]', '📄', 'More pages', <>Move between pages of the list, or choose how many rows to show.</>);
  parts.push(...buttonParts(used));

  // Top to bottom, the way the page reads.
  parts.sort((a, b) => (a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));

  return [
    {
      emoji: '👋',
      title: 'Hi, I’m Pluto!',
      body: (
        <>
          Let me show you around <b>{name}</b> — every part and button. Use → and ← to move, Esc to stop.
        </>
      ),
    },
    ...parts.map((p) => p.step),
    {
      emoji: '🎉',
      title: 'That’s it!',
      body: (
        <>
          You’re ready. Click <b>Replay</b> at the top any time to see this again, or turn the <b>Tutorial</b> switch off.
        </>
      ),
    },
  ];
}

/** True once the page has loaded: no loader showing and no changes for a short while. */
function usePageSettled(path: string) {
  const [settledPath, setSettledPath] = useState<string | null>(null);
  useEffect(() => {
    const main = document.querySelector('main');
    if (!main) return;
    let quiet: ReturnType<typeof setTimeout> | undefined;
    const settle = () => setSettledPath(path);
    const check = () => {
      clearTimeout(quiet);
      quiet = setTimeout(() => {
        if (main.querySelector('.animate-pulse, .animate-spin')) check();
        else settle();
      }, 800);
    };
    const mo = new MutationObserver(check);
    mo.observe(main, { childList: true, subtree: true });
    check();
    const cap = setTimeout(settle, 10000); // a page that never stops moving still gets its tour
    return () => {
      mo.disconnect();
      clearTimeout(quiet);
      clearTimeout(cap);
    };
  }, [path]);
  return settledPath === path;
}

export default function AutoPageTour() {
  const pathname = usePathname() ?? '/';
  const hasOwnTour = usePageHasOwnTour();
  const ready = usePageSettled(pathname);
  const [heading, setHeading] = useState<string | null>(null);

  // Page name for the greeting: the menu label, else the page's own heading.
  const menuName = useMemo(() => pageName(pathname), [pathname]);
  useEffect(() => {
    if (!ready || menuName) return;
    const t = setTimeout(() => setHeading(document.querySelector('main h1')?.textContent?.trim() || null), 0);
    return () => clearTimeout(t);
  }, [ready, menuName, pathname]);
  const name = menuName ?? heading ?? 'this page';
  const getSteps = useCallback(() => scanPage(name), [name]);

  const skip =
    hasOwnTour || NO_TOUR_PATHS.includes(pathname) || pathname.startsWith('/portal') || isDashboard(pathname);
  if (skip) return null;

  const tourId = `auto.${normalise(pathname)}`;
  // Keyed by page so each page gets its own first-visit start.
  return <PageTour key={tourId} tourId={tourId} steps={NO_STEPS} getSteps={getSteps} ready={ready} variant="compact" register={false} />;
}
