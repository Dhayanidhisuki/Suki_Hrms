'use client';

/**
 * Pluto's idle play (2026-12-04). After a minute with no mouse, key, scroll
 * or touch, Pluto leaves its corner and plays along the bottom of the screen,
 * in the space beside the sidebar:
 *  - it gets there one of two ways, taking turns: thrown — bouncing along
 *    the ground, each bounce lower, squashing as it lands — or rolling;
 *  - then every few seconds a little game: dribbling in place, a hop with a
 *    flip, or a short roll to the right and back.
 * As soon as the person is back it rolls straight home to the corner, fast.
 *
 * Not while the chat is open (`paused`), never under prefers-reduced-motion.
 * The ball's bounces, turns and squashes are plutoMotion.ts; this moves the
 * launcher button sideways (`translate`).
 */

import { useEffect, useRef, useState, type RefObject } from 'react';
import { arcMs, bounceParts, EASE_DOWN, playParts, plutoBody, turnPart, turnsFor, type Part, type PlutoBody } from './plutoMotion';

const IDLE_MS = 60_000;
/** The launcher may be rolled into its corner (globals.css, 0.7 s): let it come out first. */
const START_DELAY_MS = 750;
const PLAY_GAP_MS = [4_000, 7_500] as const;
/** Rolling out, slowly: about 110 px a second, between 3 and 12 seconds. */
const OUT_PX_PER_MS = 0.11;
const OUT_MS = [3_000, 12_000] as const;
const ROLL_EASE = 'cubic-bezier(0.45, 0, 0.3, 1)';
/** Rolling home once the person is back: quick. */
const BACK_MS = 600;
const BACK_EASE = 'cubic-bezier(0.3, 0, 0.2, 1)';
/** Stops this far right of the sidebar (the page's own side padding). */
const GAP_PX = 16;
/** Pointer moves smaller than this are not counted as the person being back. */
const NUDGE_PX = 3;
/** Bounce heights (px, for the full-size launcher) when thrown, dribbling, hopping. */
const THROW = [170, 95, 50, 22];
const DRIBBLE = [80, 45, 22, 10];
const HOP = [130, 26];
/** Short, slow roll to the right and back while waiting. */
const WANDER_PX = 160;
const WANDER_MS = 5_000;

type Play = 'dribble' | 'hop' | 'wander';
const PLAYS: Play[] = ['dribble', 'hop', 'wander'];

interface Stage {
  btn: HTMLElement;
  body: PlutoBody;
  /** Where it waits: offset from its corner, px (negative = left). */
  park: number;
}

const px = (x: number) => `${Math.round(x)}px 0px`;
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

function slide(btn: HTMLElement, from: number, to: number, ms: number, easing: string): Part {
  return { el: btn, prop: 'translate', frames: [{ translate: px(from) }, { translate: px(to) }], ms, easing, final: px(to) };
}

/** Rolling from the corner to the park spot. */
function rollOut({ btn, body, park }: Stage): Part[] {
  const ms = Math.min(OUT_MS[1], Math.max(OUT_MS[0], Math.round(-park / OUT_PX_PER_MS)));
  return [slide(btn, 0, park, ms, ROLL_EASE), turnPart(body, turnsFor(body, park), ms, ROLL_EASE)];
}

/** Thrown from the corner: bounces along the ground to the park spot. */
function throwOut({ btn, body, park }: Stage): Part[] {
  const top = Math.min(THROW[0] * body.k, window.innerHeight * 0.35);
  const b = bounceParts(body, THROW.map((h) => (h / THROW[0]) * top));
  return [...b.parts, slide(btn, 0, park, b.ms, 'cubic-bezier(0.3, 0.2, 0.6, 1)'), turnPart(body, turnsFor(body, park), b.ms)];
}

function play(kind: Play, { btn, body, park }: Stage): Part[] {
  if (kind === 'hop') {
    const b = bounceParts(body, HOP.map((h) => h * body.k));
    return [...b.parts, turnPart(body, Math.random() < 0.5 ? 1 : -1, arcMs(HOP[0] * body.k), 'ease-in-out')];
  }
  const room = Math.min(WANDER_PX * body.k, -park - 8);
  if (kind === 'dribble' || room < 40) return bounceParts(body, DRIBBLE.map((h) => h * body.k)).parts;
  const turns = turnsFor(body, room);
  return [
    {
      el: btn,
      prop: 'translate',
      frames: [{ translate: px(park), easing: ROLL_EASE }, { offset: 0.5, translate: px(park + room), easing: ROLL_EASE }, { translate: px(park) }],
      ms: WANDER_MS,
      final: px(park),
    },
    {
      el: body.ball,
      prop: 'rotate',
      frames: [{ rotate: '0deg', easing: ROLL_EASE }, { offset: 0.5, rotate: `${turns * 360}deg`, easing: ROLL_EASE }, { rotate: '0deg' }],
      ms: WANDER_MS,
      final: '',
    },
  ];
}

/** True while Pluto is out playing or on its way home. */
export function usePlutoRoam(launcher: RefObject<HTMLElement | null>, paused: boolean): boolean {
  const [roaming, setRoaming] = useState(false);
  const pausedRef = useRef(paused);
  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    let phase: 'home' | 'out' | 'back' = 'home';
    let stage: Stage | null = null;
    /** Bumped to stop the current show. */
    let run = 0;
    let threwLast = false;
    let last = Date.now();
    let pointer: { x: number; y: number } | null = null;
    const live = new Set<Animation>();

    const show = async (id: number, s: Stage) => {
      await sleep(START_DELAY_MS);
      if (id !== run) return;
      threwLast = !threwLast;
      await playParts(threwLast ? throwOut(s) : rollOut(s), live);
      let prev: Play | null = null;
      while (id === run) {
        await sleep(PLAY_GAP_MS[0] + Math.random() * (PLAY_GAP_MS[1] - PLAY_GAP_MS[0]));
        if (id !== run) return;
        const pool = PLAYS.filter((p) => p !== prev);
        prev = pool[Math.floor(Math.random() * pool.length)];
        await playParts(play(prev, s), live);
      }
    };

    const goOut = () => {
      const btn = launcher.current;
      const body = btn && plutoBody(btn);
      if (!btn || !body) return;
      const home = document.documentElement.clientWidth - btn.offsetWidth;
      const left = (document.querySelector('main')?.getBoundingClientRect().left ?? 0) + GAP_PX;
      const park = Math.round(left - home);
      if (park > -btn.offsetWidth) return; // no room to play
      stage = { btn, body, park };
      phase = 'out';
      setRoaming(true);
      void show(++run, stage);
    };

    const goHome = () => {
      if (phase !== 'out' || !stage) return;
      phase = 'back';
      run += 1;
      const { btn, body } = stage;
      // Wherever it is right now, mid-bounce or mid-roll.
      const at = (el: HTMLElement, prop: 'translate' | 'rotate' | 'scale', none: string) => {
        const v = getComputedStyle(el)[prop];
        return !v || v === 'none' ? none : v;
      };
      const from = { x: at(btn, 'translate', '0px 0px'), y: at(body.ball, 'translate', '0px 0px'), turn: at(body.ball, 'rotate', '0deg'), squash: at(body.box, 'scale', '1 1') };
      live.forEach((a) => a.cancel());
      live.clear();
      const x = parseFloat(from.x) || 0;
      const deg = parseFloat(from.turn) || 0;
      // Rolling right turns it clockwise; end on a whole turn, upright.
      const end = Math.round((deg + (-x * 180) / (Math.PI * body.radius)) / 360) * 360;
      void playParts(
        [
          { el: btn, prop: 'translate', frames: [{ translate: from.x }, { translate: '0px 0px' }], ms: BACK_MS, easing: BACK_EASE, final: '' },
          { el: body.ball, prop: 'translate', frames: [{ translate: from.y }, { translate: '0px 0px' }], ms: BACK_MS * 0.5, easing: EASE_DOWN, final: '' },
          { el: body.ball, prop: 'rotate', frames: [{ rotate: `${deg}deg` }, { rotate: `${end}deg` }], ms: BACK_MS, easing: BACK_EASE, final: '' },
          { el: body.box, prop: 'scale', frames: [{ scale: from.squash }, { scale: '1 1' }], ms: 150, final: '' },
        ],
        live,
      ).then(() => {
        if (phase !== 'back') return;
        phase = 'home';
        stage = null;
        setRoaming(false);
      });
    };

    const back = () => {
      last = Date.now();
      goHome();
    };
    // Only a real move counts: the ball rolling under a still cursor can fire
    // pointer events without the person touching anything.
    const moved = (e: PointerEvent) => {
      const prev = pointer;
      pointer = { x: e.clientX, y: e.clientY };
      if (prev && Math.abs(e.clientX - prev.x) < NUDGE_PX && Math.abs(e.clientY - prev.y) < NUDGE_PX) return;
      back();
    };
    const visible = () => {
      if (document.visibilityState === 'visible') last = Date.now();
    };

    const tick = setInterval(() => {
      if (phase !== 'home' || pausedRef.current || document.visibilityState !== 'visible') return;
      if (Date.now() - last >= IDLE_MS) goOut();
    }, 1_000);

    const opts = { capture: true, passive: true } as const;
    const others = ['pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll', 'resize'] as const;
    window.addEventListener('pointermove', moved, opts);
    others.forEach((type) => window.addEventListener(type, back, opts));
    document.addEventListener('visibilitychange', visible);
    return () => {
      run += 1;
      clearInterval(tick);
      live.forEach((a) => a.cancel());
      window.removeEventListener('pointermove', moved, opts);
      others.forEach((type) => window.removeEventListener(type, back, opts));
      document.removeEventListener('visibilitychange', visible);
    };
  }, [launcher]);

  return roaming;
}
