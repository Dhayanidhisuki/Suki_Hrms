'use client';

/**
 * Pluto's page tutorial — a Duolingo-style guided tour: the screen dims, a
 * spotlight slides from one part of the page to the next, a drawn arrow
 * points at it, and Pluto (the assistant mascot) explains it in a speech
 * bubble with Instagram-style progress bars.
 *
 * Usage: put `data-tour="<name>"` on the elements to point at, then render
 * <PageTour tourId="…" steps={[…]} ready={!loading} /> where the switch
 * should sit (usually the page header). A step whose element is not on the
 * page (e.g. an empty table) is skipped.
 *
 * On / off is remembered per page, per browser (localStorage — nothing is
 * sent to the server):
 * - On, never finished → plays by itself the first time the page loads.
 * - Off → never plays; turning it off mid-tour closes it at once.
 * - Turning it back on plays it straight away; Replay plays it again.
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { GraduationCap, RotateCcw, X } from 'lucide-react';
import AssistantRobot from '@/components/assistant/AssistantRobot';
import { arcMs, bounceParts, playParts, plutoBody, turnPart } from '@/components/assistant/plutoMotion';
import { useRegisterPageTour } from './PageTourContext';
import { useToast } from '@/components/ui';
import '@/components/assistant/pluto.css';
import './pageTour.css';

export interface TourStep {
  /** The `data-tour` value of the element to point at. Leave out (and `selector`) for a message in the middle of the screen. */
  target?: string;
  /** A CSS selector instead of `target`, e.g. `[data-field="code"]` for a FormModal field. */
  selector?: string;
  /** Finds the element in code, for one a selector can't pick (e.g. a button by its text). Tried first. */
  find?: () => HTMLElement | null;
  title: string;
  body: ReactNode;
  /** Shown before the title. */
  emoji?: string;
}

interface PageTourProps {
  /** One per page, e.g. "masters.salary-components". */
  tourId: string;
  steps: TourStep[];
  /** Builds the steps when the tour starts, from what is on the page then (used by the automatic tour). Overrides `steps`. */
  getSteps?: () => TourStep[];
  /** Hold the first automatic start until the page has its data (so the rows to point at exist). */
  ready?: boolean;
  /**
   * The tour whose switch turns this one on and off — e.g. a form's tour
   * follows its page's switch, so one switch stops both. Defaults to tourId.
   */
  onOffId?: string;
  /**
   * 'switch' (default): the On/Off switch + Replay. 'compact': the same, sized
   * for the top bar. 'replay-link': just a small Replay link (for a tour whose switch is elsewhere).
   */
  variant?: 'switch' | 'compact' | 'replay-link';
  /** The top bar's automatic tour sets this false; a page's own tour registers so the automatic one steps aside. */
  register?: boolean;
}

const selectorOf = (s: TourStep) => s.selector ?? (s.target ? `[data-tour="${s.target}"]` : null);
const pointsAtSomething = (s: TourStep) => !!(s.find || selectorOf(s));
const findStep = (s: TourStep) => {
  if (s.find) return s.find();
  const sel = selectorOf(s);
  return sel ? document.querySelector<HTMLElement>(sel) : null;
};

// ── Saved on / off ───────────────────────────────────────────────────────────

interface TourPrefs {
  enabled: boolean;
  done: boolean;
}

/**
 * Whether a tutorial is On for a page nobody has switched yet. Off for now
 * (Suresh, 2026-11-28): no tutorial plays by itself on any page; anyone can
 * still turn one on with the Tutorial switch. Set back to true to restore.
 */
const DEFAULT_ON = false;

const PREFS_EVENT = 'hrms-page-tour-prefs';
const SERVER = '__server__';
const keyFor = (tourId: string) => `hrms.tour.v1.${tourId}`;

function subscribe(onChange: () => void) {
  window.addEventListener('storage', onChange);
  window.addEventListener(PREFS_EVENT, onChange);
  return () => {
    window.removeEventListener('storage', onChange);
    window.removeEventListener(PREFS_EVENT, onChange);
  };
}

function readRaw(tourId: string): string | null {
  try {
    return window.localStorage.getItem(keyFor(tourId));
  } catch {
    return null;
  }
}

function parsePrefs(raw: string | null): TourPrefs {
  if (!raw) return { enabled: DEFAULT_ON, done: false };
  try {
    const p = JSON.parse(raw) as Partial<TourPrefs>;
    return { enabled: p.enabled ?? DEFAULT_ON, done: p.done === true };
  } catch {
    return { enabled: DEFAULT_ON, done: false };
  }
}

function savePrefs(tourId: string, prefs: TourPrefs) {
  try {
    window.localStorage.setItem(keyFor(tourId), JSON.stringify(prefs));
  } catch {
    // Private window / blocked storage: the switch still works for this visit.
  }
  window.dispatchEvent(new Event(PREFS_EVENT));
}

// ── Geometry ─────────────────────────────────────────────────────────────────

interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
}

const PAD = 8; // spotlight margin round the element
const GAP = 76; // room between spotlight and bubble for the arrow
const EDGE = 16; // keep clear of the screen edge
const WIDE = 640; // from here Pluto stands beside the bubble, below it sits on top
/** Pluto's bounces (px, for a full-size robot; plutoMotion.ts): dropping in on the first step, hopping over to each next one. */
const DROP_IN = 150;
const LAND = [46, 16];
const HOP_OVER = [110, 34, 12];

interface Layout {
  spot: Box | null;
  bubble: { top: number; left: number };
  arrow: { path: string; head: string } | null;
}

function layoutFor(rect: Box | null, view: { w: number; h: number }, size: { w: number; h: number }): Layout {
  const wide = view.w >= WIDE;
  // Pluto's share of the space: beside the bubble (wide) or above it (narrow).
  const plutoW = wide ? 100 : 0;
  const plutoH = wide ? 0 : 56;

  if (!rect) {
    return {
      spot: null,
      bubble: {
        top: Math.max(EDGE + plutoH, (view.h - size.h) / 2),
        left: Math.max(EDGE + plutoW, (view.w - size.w + plutoW) / 2),
      },
      arrow: null,
    };
  }

  const spot = { top: rect.top - PAD, left: rect.left - PAD, width: rect.width + PAD * 2, height: rect.height + PAD * 2 };
  const spotBottom = spot.top + spot.height;
  const cx = spot.left + spot.width / 2;
  const roomBelow = view.h - spotBottom;
  const need = size.h + GAP + EDGE;
  const place: 'below' | 'above' | 'over' =
    roomBelow >= need ? 'below' : spot.top >= need + plutoH ? 'above' : 'over';

  const left = Math.min(Math.max(cx - size.w / 2, EDGE + plutoW), view.w - size.w - EDGE);
  const top =
    place === 'below' ? spotBottom + GAP
    : place === 'above' ? spot.top - GAP - size.h
    : view.h - size.h - EDGE;

  if (place === 'over') return { spot, bubble: { top, left }, arrow: null };

  // A curved arrow from the bubble's edge to the spotlight's edge.
  const sx = Math.min(Math.max(cx, left + 36), left + size.w - 36);
  const sy = place === 'below' ? top - 8 : top + size.h + 8;
  const ex = cx;
  const ey = place === 'below' ? spotBottom + 6 : spot.top - 6;
  const dy = ey - sy;
  const bend = (sx > view.w / 2 ? -1 : 1) * 46;
  const c1x = sx + bend;
  const c1y = sy + dy * 0.35;
  const c2x = ex + bend * 0.6;
  const c2y = ey - dy * 0.45;
  const angle = Math.atan2(ey - c2y, ex - c2x);
  const wing = (a: number) => `${ex - 13 * Math.cos(angle + a)} ${ey - 13 * Math.sin(angle + a)}`;
  return {
    spot,
    bubble: { top, left },
    arrow: {
      path: `M ${sx} ${sy} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${ex} ${ey}`,
      head: `M ${wing(0.5)} L ${ex} ${ey} L ${wing(-0.5)}`,
    },
  };
}

const CONFETTI = ['🎉', '⭐', '✨', '🥳', '💜', '🎊', '👏', '🌟'];

// ── Component ────────────────────────────────────────────────────────────────

export default function PageTour({
  tourId,
  steps,
  ready = true,
  onOffId = tourId,
  variant = 'switch',
  register = true,
  getSteps,
}: PageTourProps) {
  const toast = useToast();
  useRegisterPageTour(register);
  // Own record: whether this tour was finished. onOffId's record: whether it is on.
  const raw = useSyncExternalStore(subscribe, () => readRaw(tourId), () => SERVER);
  const rawOnOff = useSyncExternalStore(subscribe, () => readRaw(onOffId), () => SERVER);
  const known = raw !== SERVER && rawOnOff !== SERVER;
  const onOff = parsePrefs(known ? rawOnOff : null);
  const prefs = { enabled: onOff.enabled, done: parsePrefs(known ? raw : null).done };

  const [active, setActive] = useState<TourStep[]>([]);
  const [step, setStep] = useState<number | null>(null);
  const [rect, setRect] = useState<Box | null>(null);
  const [view, setView] = useState({ w: 1280, h: 800 });
  const [size, setSize] = useState({ w: 360, h: 220 });
  const [hopping, setHopping] = useState(false);
  const bubbleRef = useRef<HTMLDivElement>(null);
  const plutoRef = useRef<HTMLDivElement>(null);
  const prevStep = useRef<number | null>(null);
  /** Where the bubble is heading (its left, px): the way Pluto turns as it hops over. */
  const bubbleTarget = useRef<number | null>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const autoStarted = useRef(false);

  const running = step !== null && active.length > 0;
  const current = running ? active[step] : null;
  const last = running && step === active.length - 1;

  const start = useCallback(() => {
    // Only the steps whose element is on the page right now.
    const present = (getSteps ? getSteps() : steps).filter((s) => !pointsAtSomething(s) || findStep(s));
    if (present.length === 0) return;
    setActive(present);
    setRect(null);
    setStep(0);
  }, [steps, getSteps]);

  const finish = useCallback(() => {
    // Only this tour's "finished" mark; on / off belongs to onOffId.
    savePrefs(tourId, { ...parsePrefs(readRaw(tourId)), done: true });
    setStep(null);
  }, [tourId]);

  const turnOff = useCallback(() => {
    savePrefs(onOffId, { ...parsePrefs(readRaw(onOffId)), enabled: false });
    setStep(null);
    toast.info('Tutorial turned off for this page. Use the Tutorial switch to turn it back on.');
  }, [onOffId, toast]);

  const toggle = () => {
    if (prefs.enabled) {
      turnOff();
      return;
    }
    savePrefs(onOffId, { ...parsePrefs(readRaw(onOffId)), enabled: true });
    start();
  };

  const go = useCallback(
    (delta: number) => {
      if (step === null) return;
      const next = step + delta;
      if (next >= active.length) finish();
      else if (next >= 0) setStep(next);
    },
    [step, active.length, finish],
  );

  // First visit: play by itself once the page has its data.
  useEffect(() => {
    if (!known || !ready || autoStarted.current || !prefs.enabled || prefs.done) return;
    // Marked only when it really starts: React (dev) mounts twice and the first
    // mount's timer is cleared — marking it up front left the tour never starting.
    const t = setTimeout(() => {
      autoStarted.current = true;
      start();
    }, 700);
    return () => clearTimeout(t);
  }, [known, ready, prefs.enabled, prefs.done, start]);

  // Turned off anywhere (another tab, the in-bubble button): close at once.
  useEffect(() => {
    if (!prefs.enabled && step !== null) {
      const t = setTimeout(() => setStep(null), 0);
      return () => clearTimeout(t);
    }
  }, [prefs.enabled, step]);

  // Follow the element: scroll it into view, then track where it is every frame.
  useEffect(() => {
    if (!current) return;
    const el = findStep(current);
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el?.scrollIntoView({ block: 'center', inline: 'nearest', behavior: still ? 'auto' : 'smooth' });
    let frame = 0;
    let lastKey = '';
    const tick = () => {
      const r = el?.getBoundingClientRect();
      const key = r ? `${Math.round(r.top)}|${Math.round(r.left)}|${Math.round(r.width)}|${Math.round(r.height)}` : '-';
      const viewKey = `${window.innerWidth}x${window.innerHeight}`;
      if (key + viewKey !== lastKey) {
        lastKey = key + viewKey;
        setRect(r ? { top: r.top, left: r.left, width: r.width, height: r.height } : null);
        setView({ w: window.innerWidth, h: window.innerHeight });
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [current]);

  // Bubble size, for placing it and its arrow.
  useLayoutEffect(() => {
    const el = bubbleRef.current;
    if (!el || !running) return;
    const ro = new ResizeObserver(() => setSize({ w: el.offsetWidth, h: el.offsetHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [running]);

  // Each step: Pluto bounces over to it with the bubble, turning the way it
  // goes (on the first step it drops in from above), the card pops up as it
  // comes down (pageTour.css), and Next takes the focus. Same bounces as its
  // idle play on the launcher (plutoMotion.ts).
  useEffect(() => {
    if (step === null) {
      prevStep.current = null;
      return;
    }
    nextRef.current?.focus({ preventScroll: true });
    const first = prevStep.current === null;
    prevStep.current = step;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const live = new Set<Animation>();
    let done = false;
    const startLeft = bubbleRef.current?.getBoundingClientRect().left ?? 0;
    // A moment in, the new step's element has been measured and the bubble
    // knows where it is going.
    const t = setTimeout(
      () => {
        const body = plutoRef.current && plutoBody(plutoRef.current);
        if (!body) return;
        const dx = (bubbleTarget.current ?? startLeft) - startLeft;
        const b = first
          ? bounceParts(body, LAND.map((h) => h * body.k), DROP_IN * body.k)
          : bounceParts(body, HOP_OVER.map((h) => h * body.k));
        const parts = [...b.parts];
        if (!first && Math.abs(dx) > 2) parts.push(turnPart(body, Math.sign(dx), arcMs(HOP_OVER[0] * body.k), 'ease-in-out'));
        setHopping(true);
        void playParts(parts, live).then(() => {
          if (!done) setHopping(false);
        });
      },
      first ? 0 : 90,
    );
    return () => {
      done = true;
      clearTimeout(t);
      live.forEach((a) => a.cancel());
    };
  }, [step]);

  // Keyboard: → next, ← back, Esc closes. Caught first (capture) and kept
  // from the page, so Esc over a form closes only the tour, not the form too.
  useEffect(() => {
    if (!running) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' && e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      e.stopPropagation();
      e.preventDefault();
      if (e.key === 'Escape') finish();
      else go(e.key === 'ArrowRight' ? 1 : -1);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [running, go, finish]);

  const layout = running ? layoutFor(rect, view, size) : null;
  const bubbleLeft = layout?.bubble.left ?? null;
  useEffect(() => {
    bubbleTarget.current = bubbleLeft;
  }, [bubbleLeft]);
  const spot = layout?.spot ?? { top: view.h / 2, left: view.w / 2, width: 0, height: 0 };

  return (
    <>
      {variant === 'replay-link' ? (
        prefs.enabled && !running && (
          <button type="button" onClick={start} className="page-tour-switch__replay page-tour-switch__replay--link">
            <GraduationCap size={14} aria-hidden="true" />
            Show me this form again
          </button>
        )
      ) : (
      <div className={`page-tour-switch${variant === 'compact' ? ' is-compact' : ''}`} data-tour="tour-switch">
        <button
          type="button"
          role="switch"
          aria-checked={prefs.enabled}
          onClick={toggle}
          className="page-tour-switch__toggle"
          title={prefs.enabled ? 'Turn this page’s tutorial off' : 'Turn this page’s tutorial on (plays it now)'}
        >
          <GraduationCap size={15} aria-hidden="true" />
          <span>Tutorial</span>
          <span className={`page-tour-switch__track${prefs.enabled ? ' is-on' : ''}`} aria-hidden="true">
            <span className="page-tour-switch__thumb" />
          </span>
          <span className="page-tour-switch__state">{prefs.enabled ? 'On' : 'Off'}</span>
        </button>
        {prefs.enabled && !running && (
          <button type="button" onClick={start} className="page-tour-switch__replay" title="Play this page’s tutorial again">
            <RotateCcw size={13} aria-hidden="true" />
            <span className="page-tour-switch__replay-text">Replay</span>
          </button>
        )}
      </div>
      )}

      {running && current && layout &&
        createPortal(
          <div className="page-tour" role="dialog" aria-modal="true" aria-labelledby="page-tour-title">
            {/* Catches clicks so the page behind can't be used mid-tour. */}
            <div className="page-tour__blocker" />
            <div
              className={`page-tour__spot${layout.spot ? ' has-target' : ''}`}
              style={{ top: spot.top, left: spot.left, width: spot.width, height: spot.height }}
            />
            {layout.arrow && (
              <svg className="page-tour__arrow" width={view.w} height={view.h} aria-hidden="true">
                <path key={`p${step}`} className="page-tour__arrow-line" d={layout.arrow.path} pathLength={1} />
                <path key={`h${step}`} className="page-tour__arrow-head" d={layout.arrow.head} />
              </svg>
            )}

            <div
              ref={bubbleRef}
              className={`page-tour__bubble${view.w >= WIDE ? ' is-wide' : ''}`}
              style={{ top: layout.bubble.top, left: layout.bubble.left }}
            >
              <div ref={plutoRef} className="page-tour__pluto" aria-hidden="true">
                <AssistantRobot className="assistant-launcher__robot" moving={hopping} />
              </div>

              <div key={step} className="page-tour__card">
                <div className="page-tour__progress" aria-hidden="true">
                  {active.map((_, i) => (
                    <span key={i} className={`page-tour__seg${i < step ? ' is-done' : i === step ? ' is-now' : ''}`}>
                      <i />
                    </span>
                  ))}
                </div>

                <div className="page-tour__head">
                  <h2 id="page-tour-title" className="page-tour__title">
                    {current.emoji && <span className="page-tour__emoji">{current.emoji}</span>}
                    {current.title}
                  </h2>
                  <span className="page-tour__count">
                    {step + 1} / {active.length}
                  </span>
                  <button type="button" onClick={finish} className="page-tour__close" aria-label="Close tutorial">
                    <X size={16} />
                  </button>
                </div>

                <div className="page-tour__body" aria-live="polite">
                  {current.body}
                </div>

                <div className="page-tour__foot">
                  <button type="button" onClick={turnOff} className="page-tour__off">
                    Turn off for this page
                  </button>
                  <div className="page-tour__nav">
                    {step > 0 && (
                      <button type="button" onClick={() => go(-1)} className="page-tour__back">
                        Back
                      </button>
                    )}
                    <button ref={nextRef} type="button" onClick={() => go(1)} className="page-tour__next">
                      {last ? 'Got it!' : step === 0 ? 'Let’s go' : 'Next'}
                    </button>
                  </div>
                </div>

                {last && (
                  <div className="page-tour__confetti" aria-hidden="true">
                    {CONFETTI.map((c, i) => (
                      <span key={i} style={{ ['--i' as string]: i }}>
                        {c}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
