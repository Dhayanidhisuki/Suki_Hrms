'use client';

/**
 * Pluto, the assistant mascot on the chat launcher — the "AI Robo" Lottie
 * animation from LottieFiles (./ai-robo.json, bundled as its own chunk, with the demo's
 * on-canvas YES/NO/ALERT/THINK/JUMP buttons stripped out).
 *
 * The file is one 480-frame timeline cut into named segments. It loops the
 * idle segment, plays a short reaction every few seconds, and jumps on
 * hover. Between reactions it blinks (pluto.css). Each reaction floats its own set of emojis up beside the robot.
 * Under prefers-reduced-motion it holds the first frame.
 *
 * While the chat is open (`reading`) it stays put with an open book instead
 * of reacting or hiding; `busy` is when it is looking up or reading an answer.
 * `quiet` (empty states) only idles and blinks: no reactions, no hiding.
 * `moving`: something is bouncing or rolling it (plutoMotion.ts — the idle
 * play, the tutorial); meanwhile it only idles and blinks.
 *
 * Restored 2026-12-04: on 30 Nov the launcher had been switched to a drawn
 * SVG robot; Suresh asked for this ball back.
 */

import { useEffect, useRef, useState } from 'react';
import type { AnimationItem } from 'lottie-web';
import PlutoBook from './PlutoBook';
import { sculptPluto } from './pluto3d';

/** Status for a chest screen (usePlutoStatus.ts). The ball has no screen, so it does not draw it. */
export type RobotScreen = { kind: 'count'; value: number } | { kind: 'tick' } | { kind: 'cross' } | { kind: 'party' };

type Segment = [number, number];
const IDLE: Segment = [0, 29];
const YES: Segment = [31, 105];
const NO: Segment = [106, 180];
const ALERT: Segment = [181, 270];
const THINK: Segment = [271, 390];
const JUMP: Segment = [391, 479];

/**
 * A reaction = one motion from the file + the emojis that float up with it.
 * `spin` turns the whole ball a full circle (pluto.css) while the file idles
 * underneath — the file has no rotate of its own.
 */
type Spin = 'roll' | 'roll-back';
type Reaction = { seg: Segment | Segment[]; emojis: string[]; spin?: Spin };
/** 1.5 s of idle (three loops) — as long as a spin takes. */
const SPIN_SEG: Segment[] = [IDLE, IDLE, IDLE];
const REACTIONS: Reaction[] = [
  { seg: YES, emojis: ['👋', '✨', '🤖', '😊'] },
  { seg: YES, emojis: ['👍', '✅', '💯', '🙌'] },
  { seg: YES, emojis: ['💖', '💕', '❤️', '💗'] },
  { seg: YES, emojis: ['😊', '⭐', '🌟', '😄'] },
  { seg: JUMP, emojis: ['🎉', '🚀', '⭐', '🥳'] },
  { seg: JUMP, emojis: ['🎵', '🎶', '🎧', '✨'] },
  { seg: JUMP, emojis: ['🔥', '⚡', '💪', '😎'] },
  { seg: JUMP, emojis: ['🏆', '🎊', '👏', '🥇'] },
  { seg: ALERT, emojis: ['❗', '😮', '⚡', '🔔'] },
  { seg: ALERT, emojis: ['📅', '⏰', '📌', '👀'] },
  { seg: THINK, emojis: ['💭', '❓', '💡', '🤔'] },
  { seg: THINK, emojis: ['📊', '🔍', '🧠', '📈'] },
  { seg: THINK, emojis: ['☕', '😴', '💤', '🌙'] },
  { seg: NO, emojis: ['🙈', '😅', '🤷', '💫'] },
  { seg: SPIN_SEG, spin: 'roll', emojis: ['🌀', '💫', '✨', '😄'] },
  { seg: SPIN_SEG, spin: 'roll-back', emojis: ['🔄', '⭐', '🎡', '😎'] },
];
/** Emojis are off: the product is used in business settings. The motions still play. */
const SHOW_EMOJIS = false;
const HOVER: Reaction = { seg: JUMP, emojis: ['👋', '😄', '💬', '✨'] };
/**
 * Where each of the four emojis starts, relative to the launcher box. They
 * rise straight above the robot, inside its own column — floating out to the
 * left put them underneath any panel or drawer sitting beside the launcher.
 */
const SPOTS = [
  { left: '8%', top: '-12%', fontSize: '1.9rem' },
  { left: '50%', top: '-20%', fontSize: '1.7rem' },
  { left: '28%', top: '-38%', fontSize: '1.8rem' },
  { left: '66%', top: '-46%', fontSize: '1.5rem' },
];
/**
 * Between two reactions, counted in idle loops (half a second each): stay
 * out for a moment, roll into the corner to hide, roll back out, react.
 */
const HIDE_AT = 3;
const SHOW_AT = 13;
const REACT_AT = 15;

interface AssistantRobotProps {
  className?: string;
  excited?: boolean;
  reading?: boolean;
  busy?: boolean;
  /** Decoration only (empty states): idle loop and blink, no reactions or hiding. */
  quiet?: boolean;
  /** Being bounced or rolled (plutoMotion.ts): no reactions, hiding or spins of its own. */
  moving?: boolean;
  /** Placed in a page, not on the launcher (login): reacts and jumps as usual but never rolls away to hide. */
  stay?: boolean;
}

export default function AssistantRobot({ className, excited, reading = false, busy = false, quiet = false, moving = false, stay = false }: AssistantRobotProps) {
  const box = useRef<HTMLDivElement>(null);
  const anim = useRef<AnimationItem | null>(null);
  const still = useRef(false);
  const [emojis, setEmojis] = useState<string[] | null>(null);
  const [spin, setSpin] = useState<Spin | null>(null);
  /** Rolled into the corner, half behind the screen edge (globals.css). */
  const [hidden, setHidden] = useState(false);
  const idleCount = useRef(0);
  const readingNow = useRef(reading);
  const quietNow = useRef(quiet);
  const movingNow = useRef(moving);
  const stayNow = useRef(stay);

  useEffect(() => {
    let cancelled = false;
    let item: AnimationItem | null = null;
    still.current = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    void Promise.all([
      import('lottie-web/build/player/lottie_light'),
      import('./ai-robo.json'),
    ]).then(([{ default: lottie }, { default: animationData }]) => {
      if (cancelled || !box.current) return;
      // Shade the flat ball into a lit sphere with glowing eyes (pluto3d.ts).
      sculptPluto(animationData as unknown as Parameters<typeof sculptPluto>[0]);
      item = lottie.loadAnimation({
        container: box.current,
        renderer: 'svg',
        loop: false,
        autoplay: false,
        animationData,
        // The orb is 300px wide in a 700px canvas — crop to it so it fills the
        // launcher. The crop holds the whole motion: the squash-and-stretch
        // (120% wide / tall) and the full height of the jump, so nothing is
        // ever drawn outside the svg and nothing can clip it. The drawing box
        // is taller than the button by the same ratio (see the div below).
        rendererSettings: { preserveAspectRatio: 'xMidYMax meet', viewBoxSize: '160 20 380 530' },
      });
      anim.current = item;

      let last = -1;
      item.addEventListener('DOMLoaded', () => {
        if (still.current) item?.goToAndStop(0, true);
        else item?.playSegments(IDLE, true);
      });
      item.addEventListener('complete', () => {
        if (still.current || !item) return;
        if (readingNow.current || quietNow.current || movingNow.current) {
          idleCount.current = 0;
          item.playSegments(IDLE, true);
          return;
        }
        if (idleCount.current < REACT_AT) {
          setEmojis(null); // back to idle — no-op unless a reaction just ended
          setSpin(null);
          idleCount.current += 1;
          if (idleCount.current === HIDE_AT && !stayNow.current) setHidden(true);
          if (idleCount.current === SHOW_AT) setHidden(false);
          item.playSegments(IDLE, true);
          return;
        }
        idleCount.current = 0;
        let i = Math.floor(Math.random() * REACTIONS.length);
        if (i === last) i = (i + 1) % REACTIONS.length;
        last = i;
        setEmojis(REACTIONS[i].emojis);
        setSpin(REACTIONS[i].spin ?? null);
        item.playSegments(REACTIONS[i].seg, true);
      });
    });

    return () => {
      cancelled = true;
      anim.current = null;
      item?.destroy();
    };
  }, []);

  // Chat opened: drop whatever it was doing and settle down with the book.
  useEffect(() => {
    readingNow.current = reading;
    if (!reading || still.current) return;
    idleCount.current = 0;
    setSpin(null);
    anim.current?.playSegments(IDLE, true);
  }, [reading]);

  // Being moved: out of the corner, no reactions or spins (a spin's CSS
  // animation would override the move's turn), just idle and blink.
  useEffect(() => {
    movingNow.current = moving;
    if (!moving || still.current) return;
    idleCount.current = 0;
    setHidden(false);
    setSpin(null);
    setEmojis(null);
    anim.current?.playSegments(IDLE, true);
  }, [moving]);

  // Hover / focus: roll out and jump straight away.
  useEffect(() => {
    if (!excited || readingNow.current || quietNow.current || movingNow.current || still.current || !anim.current) return;
    idleCount.current = 0;
    setHidden(false);
    setSpin(null);
    setEmojis(HOVER.emojis);
    anim.current.playSegments(HOVER.seg, true);
  }, [excited]);

  const mode = reading
    ? ` assistant-launcher__robot--reading${busy ? ' assistant-launcher__robot--busy' : ''}`
    : hidden
      ? ' assistant-launcher__robot--hidden'
      : emojis
        ? spin ? ` assistant-launcher__robot--${spin}` : ''
        : ' assistant-launcher__robot--idle';

  return (
    <div className={`relative ${className ?? ''}${mode}`} aria-hidden="true">
      {/* 530 / 400 of the button's height: the extra third is headroom for the jump. */}
      <div ref={box} className="assistant-launcher__ball pointer-events-none absolute bottom-0 left-0 w-full" style={{ height: '132.5%' }} />
      {reading && <PlutoBook busy={busy} />}
      {SHOW_EMOJIS && !reading && emojis?.map((e, i) => (
        <span key={`${e}${i}`} className="assistant-emo" style={{ ...SPOTS[i], animationDelay: `${i * 0.45}s` }}>
          {e}
        </span>
      ))}
    </div>
  );
}
