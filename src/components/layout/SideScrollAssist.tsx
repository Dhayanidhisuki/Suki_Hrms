'use client';

/**
 * Side scroll for wide tables, app-wide. Whenever a table is wider than its
 * box (the box scrolls sideways), a small "‹ SCROLL ›" pill floats at the
 * bottom-right of that table's visible area; each arrow moves it most of a
 * screen sideways, and holding an arrow keeps it moving.
 *
 * Mounted once in AppShell and works off the rendered page, so no table or
 * page needs changing. Of several wide tables, the one most on screen wins.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { ChevronLeft, ChevronRight } from 'lucide-react';

type Target = { el: HTMLElement; left: number; bottom: number; atStart: boolean; atEnd: boolean };

const HOLD_STEP = 14; // px per frame while an arrow is held
const PILL_W = 128;
const PILL_H = 40;
/** Room left under a table so the pill sits below its last row, not on it. */
const CLEARANCE = `${PILL_H + 12}px`;

/**
 * Would the pill, drawn with its bottom-right corner at (left, bottom), sit on
 * a button, link or field of the page? (2026-11-29: it covered the ✓ of a
 * table's last row.) The pill itself is ignored.
 */
function coversControl(left: number, bottom: number, pill: HTMLElement | null): boolean {
  const xs = [left - 6, left - PILL_W / 2, left - PILL_W + 6];
  const ys = [bottom - 6, bottom - PILL_H / 2, bottom - PILL_H + 6];
  for (const x of xs) {
    for (const y of ys) {
      for (const el of document.elementsFromPoint(x, y)) {
        if (pill?.contains(el)) continue;
        if (el.closest('button, a[href], input, select, textarea, [role="button"]')) return true;
      }
    }
  }
  return false;
}

/** The nearest ancestor of `table` that scrolls sideways and is actually too narrow. */
function scrollBoxOf(table: HTMLElement): HTMLElement | null {
  let el = table.parentElement;
  while (el && el.tagName !== 'MAIN' && el !== document.body) {
    const ox = getComputedStyle(el).overflowX;
    if ((ox === 'auto' || ox === 'scroll') && el.scrollWidth > el.clientWidth + 4) return el;
    el = el.parentElement;
  }
  return null;
}

function findTarget(): Target | null {
  const vh = window.innerHeight;
  const vw = window.innerWidth;
  let best: { el: HTMLElement; area: number; rect: DOMRect } | null = null;
  const seen = new Set<HTMLElement>();
  // With a dialog open only its tables count — the page behind it is not what the reader is using.
  const dialogs = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"]'));
  const scope = dialogs.length ? dialogs[dialogs.length - 1] : document.querySelector('main');
  if (!scope) return null;
  for (const table of Array.from(scope.querySelectorAll<HTMLElement>('table'))) {
    const box = scrollBoxOf(table);
    if (!box || seen.has(box)) continue;
    seen.add(box);
    const r = box.getBoundingClientRect();
    const visH = Math.min(r.bottom, vh) - Math.max(r.top, 0);
    const visW = Math.min(r.right, vw) - Math.max(r.left, 0);
    // Too little of it on screen to be the one the reader is looking at.
    if (visH < 120 || visW < 200) continue;
    const area = visH * visW;
    if (!best || area > best.area) best = { el: box, area, rect: r };
  }
  if (!best) return null;
  const { el, rect } = best;
  let left = Math.min(rect.right, vw) - 16;
  const bottom = Math.min(rect.bottom, vh) - 12;
  // Keep clear of the assistant robot fixed in the bottom-right corner.
  if (bottom > vh - 110 && left > vw - 130) left = vw - 130;
  return {
    el,
    left,
    bottom,
    atStart: el.scrollLeft <= 1,
    atEnd: el.scrollLeft + el.clientWidth >= el.scrollWidth - 1,
  };
}

export default function SideScrollAssist() {
  const pathname = usePathname();
  const [target, setTarget] = useState<Target | null>(null);
  const frame = useRef(0);
  const hold = useRef(0);
  const pill = useRef<HTMLDivElement | null>(null);
  // The scroll box given room under its last row, and its own padding to put back.
  const padded = useRef<{ el: HTMLElement; before: string } | null>(null);

  const release = useCallback(() => {
    if (padded.current) {
      padded.current.el.style.paddingBottom = padded.current.before;
      padded.current = null;
    }
  }, []);

  const update = useCallback(() => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      let next = findTarget();
      if (padded.current && padded.current.el !== next?.el) release();
      // The end of the table is on screen and the pill would sit on its last
      // row's buttons: leave a strip under the rows for the pill, then measure
      // again. Kept while this box is the target, so it doesn't flicker.
      if (next && !padded.current && next.el.getBoundingClientRect().bottom <= window.innerHeight && coversControl(next.left, next.bottom, pill.current)) {
        padded.current = { el: next.el, before: next.el.style.paddingBottom };
        next.el.style.paddingBottom = CLEARANCE;
        next = findTarget();
      }
      setTarget((prev) =>
        prev && next && prev.el === next.el && prev.left === next.left && prev.bottom === next.bottom && prev.atStart === next.atStart && prev.atEnd === next.atEnd
          ? prev
          : next,
      );
    });
  }, [release]);

  useEffect(() => {
    update();
    const observer = new MutationObserver(update);
    observer.observe(document.body, { childList: true, subtree: true });
    // Capture: scrolls of inner boxes (the table itself, the page) don't bubble.
    window.addEventListener('scroll', update, true);
    window.addEventListener('resize', update);
    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', update, true);
      window.removeEventListener('resize', update);
      cancelAnimationFrame(frame.current);
      release();
    };
  }, [update, release, pathname]);

  const stopHold = useCallback(() => cancelAnimationFrame(hold.current), []);
  useEffect(() => stopHold, [stopHold]);

  if (!target) return null;

  /** A click moves most of a screen; holding the button keeps scrolling. */
  const start = (dir: -1 | 1) => {
    const el = target.el;
    el.scrollBy({ left: dir * Math.round(el.clientWidth * 0.6), behavior: 'smooth' });
    let begin = -1;
    const tick = (now: number) => {
      if (begin < 0) begin = now;
      if (now - begin > 350) el.scrollLeft += dir * HOLD_STEP;
      hold.current = requestAnimationFrame(tick);
    };
    cancelAnimationFrame(hold.current);
    hold.current = requestAnimationFrame(tick);
  };

  const arrow = (dir: -1 | 1, disabled: boolean) => (
    <button
      type="button"
      aria-label={dir < 0 ? 'Scroll table left' : 'Scroll table right'}
      title={dir < 0 ? 'Scroll left' : 'Scroll right'}
      disabled={disabled}
      onPointerDown={(e) => {
        e.preventDefault();
        start(dir);
      }}
      onPointerUp={stopHold}
      onPointerLeave={stopHold}
      onPointerCancel={stopHold}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          target.el.scrollBy({ left: dir * Math.round(target.el.clientWidth * 0.6), behavior: 'smooth' });
        }
      }}
      className="grid h-8 w-8 cursor-pointer place-items-center rounded-full transition hover:bg-[color:var(--primary-light)] disabled:cursor-default disabled:opacity-30 disabled:hover:bg-transparent"
      style={{ color: 'var(--primary)' }}
    >
      {dir < 0 ? <ChevronLeft size={18} strokeWidth={2.5} /> : <ChevronRight size={18} strokeWidth={2.5} />}
    </button>
  );

  return (
    <div
      ref={pill}
      className="fixed z-[75] flex -translate-x-full -translate-y-full items-center gap-0.5 rounded-full border px-1 py-1 shadow-lg backdrop-blur print:hidden"
      style={{
        left: target.left,
        top: target.bottom,
        borderColor: 'var(--border-main)',
        backgroundColor: 'color-mix(in srgb, var(--bg-card) 92%, transparent)',
      }}
      role="group"
      aria-label="Scroll the table sideways"
    >
      {arrow(-1, target.atStart)}
      <span className="select-none px-1 text-[10px] font-bold uppercase tracking-widest" style={{ color: 'var(--text-muted)' }}>
        Scroll
      </span>
      {arrow(1, target.atEnd)}
    </div>
  );
}
