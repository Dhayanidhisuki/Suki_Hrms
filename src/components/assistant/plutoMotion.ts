/**
 * Pluto's ball moves (2026-12-04), shared by the idle play on the launcher
 * (usePlutoRoam.ts) and the page tutorial (PageTour.tsx): bounces on the
 * ground, each lower than the last and squashing as it lands, plus rolls and
 * flips.
 *
 * Web Animations on the robot's own elements, each on its own transform
 * property so they add up with the page's CSS:
 *  - the ball (.assistant-launcher__ball): `translate` to rise and fall,
 *    `rotate` to turn round its centre;
 *  - the robot box (.assistant-launcher__robot): `scale` to squash at the
 *    floor, from the ball's bottom.
 * Whatever carries the robot sideways (the launcher, the tutorial bubble)
 * adds its own `translate`. Turns are always whole turns, so the face ends
 * upright and the ball's `rotate` can go back to none.
 */

/** px/s² for the bounce arcs. */
const GRAVITY = 1_500;
/** Rising slows down, falling speeds up: the shape of a thrown ball's path. */
const EASE_UP = 'cubic-bezier(0.25, 0.46, 0.45, 0.94)';
export const EASE_DOWN = 'cubic-bezier(0.55, 0.085, 0.68, 0.53)';
const SQUASH_MS = 60;
/** Bounces lower than this are left out: too small to see, too short to squash. */
const MIN_BOUNCE_PX = 10;
/** The ball's width as a share of the robot box (AssistantRobot crop: 300 of 380). */
const BALL_SHARE = 300 / 380;
/** The ball's bottom inside the robot box: squashing starts from the floor. */
const FLOOR_ORIGIN = '50% 87.5%';
/** The launcher's robot is 120 px wide; moves are drawn for that size. */
const BASE_WIDTH = 120;

export interface Part {
  el: HTMLElement;
  prop: 'translate' | 'rotate' | 'scale';
  frames: Keyframe[];
  ms: number;
  easing?: string;
  /** The value left on the element once the move ends ('' = none). */
  final: string;
}

export interface PlutoBody {
  box: HTMLElement;
  ball: HTMLElement;
  /** Ball radius, px. */
  radius: number;
  /** Robot size against the launcher's: bounce heights scale with it. */
  k: number;
}

/** The robot's moving parts inside `root`, or null when it is not drawn there. */
export function plutoBody(root: ParentNode): PlutoBody | null {
  const box = root.querySelector<HTMLElement>('.assistant-launcher__robot');
  const ball = root.querySelector<HTMLElement>('.assistant-launcher__ball');
  if (!box || !ball || !box.offsetWidth) return null;
  box.style.transformOrigin = FLOOR_ORIGIN;
  const width = box.offsetWidth;
  return { box, ball, radius: (width * BALL_SHARE) / 2, k: width / BASE_WIDTH };
}

/** Time for one bounce `h` px high: up and back down. */
export const arcMs = (h: number) => 2 * Math.sqrt((2 * h) / GRAVITY) * 1000;

/** Whole turns for rolling `dx` px (at least one for any real distance), signed: + is clockwise, rolling right. */
export function turnsFor(body: PlutoBody, dx: number): number {
  if (Math.abs(dx) < 4) return 0;
  return Math.sign(dx) * Math.max(1, Math.round(Math.abs(dx) / (2 * Math.PI * body.radius)));
}

/** The ball turning `turns` times, from upright back to upright. */
export function turnPart(body: PlutoBody, turns: number, ms: number, easing = 'linear'): Part {
  return { el: body.ball, prop: 'rotate', frames: [{ rotate: '0deg' }, { rotate: `${turns * 360}deg` }], ms, easing, final: '' };
}

/**
 * The ball rising and falling through bounces `heights` px high, and the box
 * squashing at every touch of the floor (harder for higher bounces). With
 * `drop` the ball starts that high in the air and falls first.
 */
export function bounceParts(body: PlutoBody, heights: number[], drop = 0): { parts: Part[]; ms: number } {
  const arcs = heights.filter((h) => h >= MIN_BOUNCE_PX);
  const fall = drop > 0 ? arcMs(drop) / 2 : 0;
  const ms = fall + arcs.reduce((sum, h) => sum + arcMs(h), 0);
  if (ms === 0) return { parts: [], ms: 0 };

  const y: Keyframe[] = [];
  const touches: { at: number; h: number }[] = [];
  let t = 0;
  if (drop > 0) {
    y.push({ offset: 0, translate: `0px ${-drop}px`, easing: EASE_DOWN });
    t = fall;
    touches.push({ at: t, h: drop });
  } else {
    touches.push({ at: 0, h: arcs[0] });
  }
  for (const h of arcs) {
    const arc = arcMs(h);
    y.push({ offset: t / ms, translate: '0px 0px', easing: EASE_UP });
    y.push({ offset: (t + arc / 2) / ms, translate: `0px ${-h}px`, easing: EASE_DOWN });
    t += arc;
    touches.push({ at: t, h });
  }
  y.push({ offset: 1, translate: '0px 0px' });

  // Room after the last landing for the ball to spring back round.
  const squashMs = ms + SQUASH_MS * 2;
  const squash: Keyframe[] = [];
  for (const { at, h } of touches) {
    const s = Math.min(0.2, 0.04 + h / 900);
    if (at > 0) squash.push({ offset: Math.max(0, at - SQUASH_MS) / squashMs, scale: '1 1' });
    squash.push({ offset: at / squashMs, scale: `${(1 + s).toFixed(3)} ${(1 - s).toFixed(3)}` });
    squash.push({ offset: Math.min(squashMs, at + SQUASH_MS * (at === 0 ? 1 : 2)) / squashMs, scale: '1 1' });
  }
  if (squash[0].offset !== 0) squash.unshift({ offset: 0, scale: '1 1' });

  return {
    ms,
    parts: [
      { el: body.ball, prop: 'translate', frames: y, ms, final: '' },
      { el: body.box, prop: 'scale', frames: squash, ms: squashMs, final: '' },
    ],
  };
}

/**
 * Plays the parts together; resolves when all have ended or were cancelled.
 * Each element is given its end value first, so nothing jumps when its
 * animation ends. Running animations are kept in `live` for cancelling.
 */
export function playParts(parts: Part[], live?: Set<Animation>): Promise<void> {
  return Promise.all(
    parts.map((p) => {
      p.el.style[p.prop] = p.final;
      const a = p.el.animate(p.frames, { duration: p.ms, easing: p.easing ?? 'linear' });
      live?.add(a);
      return a.finished.then(
        () => live?.delete(a),
        () => live?.delete(a),
      );
    }),
  ).then(() => undefined);
}
