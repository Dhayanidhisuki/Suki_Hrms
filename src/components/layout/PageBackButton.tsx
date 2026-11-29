'use client';

/**
 * A "Back" button for every page that opens from somewhere else.
 *
 * Shown above the page content on every page except the landing dashboards,
 * and only when the page doesn't already have its own back control (a
 * "← …" link, a "Back to …" button, or the dashboard drill-down's back bar),
 * so there is never a pair. It returns to the previous page — the list you
 * came from, which the filter memory brings back with its filters — and, if
 * the page was opened directly (no history), goes to the dashboard.
 */

import { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { isSingleLinkModule, leafHrefs, navigation } from './navigation';

/**
 * Pages reached from a single-link module's overview (Services → its tiles):
 * Back always returns to that overview, whatever the browser history holds.
 */
function overviewFor(pathname: string): { href: string; label: string } | null {
  for (const mod of navigation) {
    if (!isSingleLinkModule(mod) || pathname === mod.href) continue;
    const holds = mod.groups.some((g) => g.items.some((leaf) => leafHrefs(leaf).some((h) => pathname === h || pathname.startsWith(`${h}/`))));
    if (holds) return { href: mod.href, label: mod.label };
  }
  return null;
}

/** Landing pages: nothing to go back to. */
function isLanding(pathname: string): boolean {
  return pathname === '/' || /^\/dashboard(\/|$)/.test(pathname) || pathname === '/ess/dashboard' || pathname === '/manager/dashboard';
}

const OWN_BACK = /^\s*(←|‹|<|«)?\s*back\b/i;

function pageHasOwnBack(): boolean {
  const main = document.querySelector('main');
  if (!main) return false;
  for (const el of main.querySelectorAll<HTMLElement>('a, button')) {
    if (el.hasAttribute('data-global-back')) continue;
    const text = (el.textContent ?? '').trim();
    const label = el.getAttribute('aria-label') ?? '';
    if (OWN_BACK.test(text) || /^←/.test(text) || OWN_BACK.test(label)) return true;
  }
  return false;
}

export default function PageBackButton() {
  const pathname = usePathname();
  const router = useRouter();
  const [hasOwn, setHasOwn] = useState(true); // hidden until we've looked, so it never flashes beside a page's own

  useEffect(() => {
    const look = () => setHasOwn(pageHasOwnBack());
    look();
    const main = document.querySelector('main');
    if (!main) return;
    const observer = new MutationObserver(look);
    observer.observe(main, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [pathname]);

  if (isLanding(pathname) || hasOwn) return null;

  const overview = overviewFor(pathname);
  const goBack = () => {
    if (overview) router.push(overview.href);
    else if (window.history.length > 1) router.back();
    else router.push('/');
  };

  return (
    <div className="mb-2">
      <button
        type="button"
        data-global-back
        onClick={goBack}
        title={overview ? `Back to ${overview.label}` : 'Back to the previous page'}
        className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition hover:bg-[var(--bg-hover)]"
        style={{ borderColor: 'var(--border-main)', color: 'var(--text-secondary)', backgroundColor: 'var(--bg-card)' }}
      >
        <ArrowLeft size={13} aria-hidden="true" />
        {overview ? overview.label : 'Back'}
      </button>
    </div>
  );
}
