'use client';

/**
 * Pluto's hello after login (2026-12-04): the launcher drops in from the top
 * of the screen and bounces twice, all in about a second.
 *
 * The login page calls `cuePlutoEntrance()` just before it moves on; the
 * widget's `usePlutoEntrance` plays the drop once and clears the cue, so
 * reloads and page changes don't replay it. Skipped under reduced motion.
 */

import { useEffect, useState, type RefObject } from 'react';
import { bounceParts, playParts, plutoBody } from './plutoMotion';

const CUE_KEY = 'pluto-entrance';
/** The whole drop and both bounces. */
const ENTRANCE_MS = 1_000;
/** Frames to wait for the robot drawing to be on the page. */
const MAX_TRIES = 90;

function setShown(el: HTMLElement | null, shown: boolean) {
  if (el) el.style.visibility = shown ? '' : 'hidden';
}

/** Login page: ask for the drop-in on the first page after signing in. */
export function cuePlutoEntrance() {
  try {
    sessionStorage.setItem(CUE_KEY, '1');
  } catch {
    /* storage blocked: no hello, nothing else changes */
  }
}

/** Plays the drop-in when cued. True while Pluto is in the air. */
export function usePlutoEntrance(launcher: RefObject<HTMLElement | null>): boolean {
  const [dropping, setDropping] = useState(false);

  useEffect(() => {
    let cued = false;
    try {
      cued = sessionStorage.getItem(CUE_KEY) === '1';
    } catch {
      return;
    }
    if (!cued) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      sessionStorage.removeItem(CUE_KEY);
      return;
    }

    // Keep it out of sight until it can fall, so it doesn't flash in its corner first.
    const el = launcher.current;
    setShown(el, false);
    const show = () => setShown(el, true);

    const live = new Set<Animation>();
    let done = false;
    let tries = 0;
    let raf = 0;
    const start = () => {
      const body = launcher.current && plutoBody(launcher.current);
      if (!body) {
        if (++tries < MAX_TRIES) raf = requestAnimationFrame(start);
        else show();
        return;
      }
      // Cleared here, not on mount: a dev double-mount would otherwise eat the cue.
      sessionStorage.removeItem(CUE_KEY);
      // From just above the top edge down to its corner.
      const drop = Math.round(body.ball.getBoundingClientRect().bottom) + 8;
      const high = Math.min(150 * body.k, drop * 0.3);
      const b = bounceParts(body, [high, high * 0.35], drop);
      // Same arcs as a real fall, played faster so it all fits in a second.
      const speed = ENTRANCE_MS / b.ms;
      const parts = b.parts.map((p) => ({ ...p, ms: p.ms * speed }));
      setDropping(true);
      void playParts(parts, live).then(() => {
        if (!done) setDropping(false);
      });
      show();
    };
    raf = requestAnimationFrame(start);

    return () => {
      done = true;
      cancelAnimationFrame(raf);
      live.forEach((a) => a.cancel());
      show();
    };
  }, [launcher]);

  return dropping;
}
