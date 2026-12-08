'use client';

/**
 * isoKit — the shared drawing kit behind the login card's isometric scenes
 * (HrmsOfficeScene, HrmsPayrollScene, HrmsModulesScene; 2026-12-08).
 *
 * P() projects grid units (x right-down, y left-down, z up) to the SVG,
 * Box() draws the three visible faces of a block, and planeX / planeY / FLOOR
 * / wallLeft / wallRight give a matrix to draw flat artwork on a standing
 * plane, the floor or a back wall. Person, Plant, Bubble and Tag are the
 * props; IsoStage is the frame (svg + stepper + caption) and useIsoCycle the
 * step clock. Everything the scenes show is SAMPLE data — /login is public.
 */

import { useEffect, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { useReducedMotion } from './useReducedMotion';

// ── Projection ──────────────────────────────────────────────────────────
export const CX = 17.32;
export const CY = 10;
export const CZ = 20;
export const OX = 162.6;
export const OY = 84;
export const WALL_H = 2.6;

export type Pt = [number, number];
export const P = (x: number, y: number, z = 0): Pt => [OX + (x - y) * CX, OY + (x + y) * CY - z * CZ];
export const pts = (...p: Pt[]) => p.map(([a, b]) => `${a.toFixed(1)},${b.toFixed(1)}`).join(' ');
/** [top, left face (toward +y), right face (toward +x)] */
export type Shade = [string, string, string];

export function Box({ x, y, z = 0, w, d, h, c }: { x: number; y: number; z?: number; w: number; d: number; h: number; c: Shade }) {
  return (
    <g>
      <polygon points={pts(P(x, y + d, z + h), P(x + w, y + d, z + h), P(x + w, y + d, z), P(x, y + d, z))} fill={c[1]} />
      <polygon points={pts(P(x + w, y, z + h), P(x + w, y + d, z + h), P(x + w, y + d, z), P(x + w, y, z))} fill={c[2]} />
      <polygon points={pts(P(x, y, z + h), P(x + w, y, z + h), P(x + w, y + d, z + h), P(x, y + d, z + h))} fill={c[0]} />
    </g>
  );
}

const at = (m: string, x: number, y: number, z: number) => `matrix(${m} ${P(x, y, z)[0].toFixed(1)} ${P(x, y, z)[1].toFixed(1)})`;
/** A plane standing along the x axis (faces front-left); local units are px, y down. 20 px = 1 grid unit. */
export const planeX = (x: number, y: number, z: number) => at('0.866 0.5 0 1', x, y, z);
/** A plane standing along the y axis (faces front-right); local x runs toward smaller y. */
export const planeY = (x: number, y: number, z: number) => at('0.866 -0.5 0 1', x, y, z);
/** The floor; local units are a tenth of a grid unit. */
export const FLOOR = `matrix(1.732 1 -1.732 1 ${OX} ${OY})`;
/** The left back wall (x = 0) of a room `depth` deep; local x runs from the outer end to the corner, 10 per grid unit, y down 10 per unit of height. */
export const wallLeft = (depth: number, h = WALL_H) => at('1.732 -1 0 2', 0, depth, h);
/** The right back wall (y = 0); local x runs from the corner outward. */
export const wallRight = (h = WALL_H) => at('1.732 1 0 2', 0, 0, h);

export const BLUE: Shade = ['#93c5fd', '#3b82f6', '#2563eb'];
export const TEAL: Shade = ['#5eead4', '#14b8a6', '#0d9488'];
export const VIOLET: Shade = ['#c4b5fd', '#8b5cf6', '#7c3aed'];
export const AMBER: Shade = ['#fcd34d', '#f59e0b', '#d97706'];
export const ROSE: Shade = ['#fda4af', '#f43f5e', '#e11d48'];
export const GREEN: Shade = ['#86efac', '#22c55e', '#16a34a'];
export const STEEL: Shade = ['#3a3d46', '#23252b', '#17181c'];
export const DESK: Shade = ['#e2ecfb', '#a9bfe3', '#8399c4'];
export const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
export const num = (v: number) => v.toLocaleString('en-IN');

export function Person({ x, y, z = 0, shirt, seated, hair = '#1f2937', className, children }: { x: number; y: number; z?: number; shirt: Shade; seated?: boolean; hair?: string; className?: string; children?: ReactNode }) {
  const leg = seated ? 0.42 : 0.8;
  const [hx, hy] = P(x + 0.2, y + 0.14, z + leg + 0.62 + 0.24);
  const [fx, fy] = P(x + 0.2, y + 0.14, z);
  return (
    <g>
      <ellipse cx={fx} cy={fy + 1} rx={8} ry={3.6} fill="rgba(0,0,0,0.38)" />
      <g className={className}>
        <Box x={x} y={y} z={z} w={0.4} d={0.28} h={leg} c={['#334155', '#273449', '#1c2637']} />
        <Box x={x - 0.03} y={y - 0.01} z={z + leg} w={0.46} d={0.3} h={0.62} c={shirt} />
        <circle cx={hx} cy={hy} r={5} fill="#f2c6a0" />
        <path d={`M${hx - 5} ${hy - 0.5} a5 5 0 0 1 10 0 q-5 -3.4 -10 0z`} fill={hair} />
        {children}
      </g>
    </g>
  );
}

/** Where a Person's head sits on screen — for bubbles, phones and coins. */
export const headOf = (x: number, y: number, z = 0, seated = false): Pt => P(x + 0.2, y + 0.14, z + (seated ? 0.42 : 0.8) + 0.86);

/** A speech bubble that fades in while `show` is true. */
export function Bubble({ x, y, text, show, tone = '#22d3ee' }: { x: number; y: number; text: string; show: boolean; tone?: string }) {
  const w = text.length * 4.5 + 12;
  return (
    <g className="os-bubble" style={{ opacity: show ? 1 : 0, transform: show ? 'translateY(0)' : 'translateY(5px)' }}>
      <rect x={x - w / 2} y={y - 7} width={w} height={14} rx={7} fill="#04102e" stroke={tone} strokeWidth={0.9} />
      <text x={x} y={y + 2.6} textAnchor="middle" fontFamily={MONO} fontSize={7.2} fontWeight={700} fill="#ffffff">
        {text}
      </text>
    </g>
  );
}

/** A small name tag that is always there; `show` false fades it out (e.g. while a Bubble takes its place). */
export function Tag({ x, y, text, show = true }: { x: number; y: number; text: string; show?: boolean }) {
  const w = text.length * 3.9 + 8;
  return (
    <g className="os-bubble" style={{ opacity: show ? 1 : 0 }}>
      <rect x={x - w / 2} y={y - 5.5} width={w} height={11} rx={3} fill="rgba(4,16,46,0.82)" stroke="rgba(125,211,252,0.45)" strokeWidth={0.6} />
      <text x={x} y={y + 2.2} textAnchor="middle" fontFamily={MONO} fontSize={6.2} fontWeight={700} letterSpacing={0.3} fill="#ffffff">
        {text}
      </text>
    </g>
  );
}

export function Plant({ x, y }: { x: number; y: number }) {
  const [cx, cy] = P(x + 0.2, y + 0.2, 0.75);
  return (
    <g>
      <Box x={x} y={y} w={0.4} d={0.4} h={0.36} c={['#cbd5e1', '#94a3b8', '#64748b']} />
      <circle cx={cx - 4} cy={cy + 2} r={5} fill="#15803d" />
      <circle cx={cx + 4} cy={cy + 1} r={5} fill="#16a34a" />
      <circle cx={cx} cy={cy - 4} r={5.5} fill="#22c55e" />
    </g>
  );
}

/** Floor slab with a faint grid and a glowing front edge. `w` × `d` grid units from the origin. */
export function IsoFloor({ w = 10, d = 8 }: { w?: number; d?: number }) {
  return (
    <>
      <Box x={0} y={0} z={-0.4} w={w} d={d} h={0.4} c={['#0d2c66', '#081d47', '#06163a']} />
      <g transform={FLOOR}>
        {Array.from({ length: w - 1 }, (_, i) => (
          <line key={`gx${i}`} x1={(i + 1) * 10} y1={0} x2={(i + 1) * 10} y2={d * 10} stroke="rgba(125,211,252,0.07)" strokeWidth={0.3} />
        ))}
        {Array.from({ length: d - 1 }, (_, i) => (
          <line key={`gy${i}`} x1={0} y1={(i + 1) * 10} x2={w * 10} y2={(i + 1) * 10} stroke="rgba(125,211,252,0.07)" strokeWidth={0.3} />
        ))}
      </g>
      <polygon className="os-glow" points={pts(P(0, d), P(w, d), P(w, 0))} fill="none" stroke="rgba(56,189,248,0.75)" strokeWidth={1} />
    </>
  );
}

/** The two back walls of a room `w` × `d`. */
export function IsoWalls({ w = 10, d = 8 }: { w?: number; d?: number }) {
  return (
    <>
      <Box x={0} y={-0.12} w={w} d={0.12} h={WALL_H} c={['#2563eb', '#113a80', '#0b2a63']} />
      <Box x={-0.12} y={0} w={0.12} d={d} h={WALL_H} c={['#2563eb', '#113a80', '#0c2d69']} />
    </>
  );
}

/** A glowing floor node; `on` pulses a ring, `lit` brightens it. Use inside a FLOOR group. */
export function FloorNode({ x, y, on, lit }: { x: number; y: number; on: boolean; lit: boolean }) {
  return (
    <g>
      {on && <circle className="os-ring" cx={x} cy={y} r={3.4} fill="none" stroke="#67e8f9" strokeWidth={0.8} />}
      <circle cx={x} cy={y} r={3.4} fill="#04102e" stroke={lit ? '#67e8f9' : '#2563eb'} strokeWidth={0.9} />
      <circle cx={x} cy={y} r={1.4} fill={lit ? '#a5f3fc' : '#3b82f6'} />
    </g>
  );
}

// ── Step clock ──────────────────────────────────────────────────────────
/**
 * Walks through `stepMs.length` steps after `delay` seconds, then starts the
 * next round (0 … rounds-1). Under prefers-reduced-motion it rests on the last
 * step of round 0. Pass a module-level array for `stepMs`.
 */
export function useIsoCycle(stepMs: readonly number[], delay: number, rounds = 1) {
  const reduced = useReducedMotion();
  const [started, setStarted] = useState(false);
  const [stepState, setStep] = useState(0);
  const [roundState, setRound] = useState(0);

  useEffect(() => {
    if (reduced) return;
    const id = window.setTimeout(
      () => {
        if (!started) return setStarted(true);
        if (stepState === stepMs.length - 1) {
          setRound((r) => (r + 1) % rounds);
          setStep(0);
        } else {
          setStep(stepState + 1);
        }
      },
      started ? stepMs[stepState] : delay * 1000,
    );
    return () => window.clearTimeout(id);
  }, [started, stepState, reduced, delay, stepMs, rounds]);

  const step = reduced ? stepMs.length - 1 : stepState;
  const live = started && !reduced;
  const lit = live || reduced;
  return { step, live, lit, reduced, round: reduced ? 0 : roundState, on: (n: number) => lit && step === n };
}

// ── Frame ───────────────────────────────────────────────────────────────
const STYLES = `
  @keyframes os-bob { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-1.2px); } }
  @keyframes os-jump { 0%, 100% { transform: translateY(0); } 25% { transform: translateY(-6px); } 50% { transform: translateY(0); } 70% { transform: translateY(-3px); } }
  @keyframes os-tap { 0%, 100% { transform: translate(0, 0); } 50% { transform: translate(-2.6px, -1px); } }
  @keyframes os-type { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-1px); } }
  @keyframes os-shake { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(0.6px); } }
  @keyframes os-blink { 0%, 100% { opacity: 1; } 50% { opacity: 0.2; } }
  @keyframes os-ring { 0% { transform: scale(0.7); opacity: 0.95; } 100% { transform: scale(2.4); opacity: 0; } }
  @keyframes os-bar { 0%, 100% { transform: scaleY(0.55); } 50% { transform: scaleY(1); } }
  @keyframes os-coin { 0% { transform: translate(-50px, -52px) scale(0.5); opacity: 0; } 15% { opacity: 1; } 75% { transform: translate(0, 0) scale(1); opacity: 1; } 100% { transform: translate(0, -5px) scale(1); opacity: 0; } }
  @keyframes os-float { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-3px); } }
  @keyframes os-dash { to { stroke-dashoffset: -16; } }
  @keyframes os-pop { 0% { transform: scale(0.4); opacity: 0; } 60% { transform: scale(1.2); opacity: 1; } 100% { transform: scale(1); opacity: 1; } }
  @keyframes os-spin { to { transform: rotate(360deg); } }
  .os-bob { animation: os-bob 2.6s ease-in-out infinite; }
  .os-bob-b { animation: os-bob 3.1s ease-in-out -1.2s infinite; }
  .os-jump { animation: os-jump 1.1s ease-out 2; }
  .os-tap { animation: os-tap 0.5s ease-in-out 4; }
  .os-type { animation: os-type 0.28s ease-in-out infinite; }
  .os-shake { animation: os-shake 90ms linear infinite; }
  .os-blink { animation: os-blink 0.36s steps(2) infinite; }
  .os-ring { animation: os-ring 1.3s ease-out infinite; transform-box: fill-box; transform-origin: center; }
  .os-bar { animation: os-bar 2.2s ease-in-out infinite; transform-box: fill-box; transform-origin: 50% 100%; }
  .os-coin { animation: os-coin 1.5s ease-in 1 both; }
  .os-float { animation: os-float 3.4s ease-in-out infinite; }
  .os-dash { animation: os-dash 0.9s linear infinite; }
  .os-pop { animation: os-pop 500ms cubic-bezier(0.2, 0.9, 0.3, 1.2) both; transform-box: fill-box; transform-origin: center; }
  .os-spin { animation: os-spin 6s linear infinite; transform-box: fill-box; transform-origin: center; }
  .os-bubble { transition: opacity 320ms ease, transform 320ms ease; }
  .os-fade { transition: opacity 400ms ease, fill 300ms ease, stroke 300ms ease; }
  .os-glow { filter: drop-shadow(0 0 2.5px rgba(34,211,238,0.9)); }
  @media (prefers-reduced-motion: reduce) {
    .os-bob, .os-bob-b, .os-jump, .os-tap, .os-type, .os-shake, .os-blink, .os-ring, .os-bar, .os-coin, .os-float, .os-dash, .os-pop, .os-spin { animation: none; }
    .os-coin { opacity: 0; }
  }
`;

export interface IsoStageProps {
  /** No card of its own: for a surface that is already dark, where the scene should run to the edges. */
  bare?: boolean;
  /** A big stage (the scene fills a page side): larger stepper and caption. */
  roomy?: boolean;
  className?: string;
  /** The scene, drawn in the 360-wide isometric viewBox. */
  children: ReactNode;
  /** Step names under the scene. */
  steps: readonly string[];
  step: number;
  /** False until the scene has started: nothing in the stepper is lit yet. */
  lit: boolean;
  /** Steps are stages of one run (earlier ones get a tick), or — false — equal stops on a tour. */
  sequential?: boolean;
  /** Show only the current step's name (for many steps); `note` sits at the right end. */
  compact?: boolean;
  note?: string;
  caption: string;
  captionKey: string;
}

/** The scene's frame: the SVG, then a stepper and a one-line caption of what just happened. */
export function IsoStage({ bare = false, roomy = false, className, children, steps, step, lit, sequential = true, compact = false, note, caption, captionKey }: IsoStageProps) {
  return (
    <div
      className={`relative flex flex-col ${bare ? '' : 'overflow-hidden rounded-2xl border border-[#0b2a5c] shadow-[0_18px_40px_-22px_rgba(2,12,40,0.85),inset_0_1px_0_rgba(255,255,255,0.06)]'} ${className ?? ''}`}
      style={bare ? undefined : { background: 'radial-gradient(120% 90% at 50% 0%, #0b2f73 0%, #061a45 55%, #030c26 100%)' }}
    >
      <style>{STYLES}</style>
      <svg aria-hidden viewBox="0 22 360 254" preserveAspectRatio="xMidYMid meet" className={`min-h-0 flex-1 ${bare && !roomy ? '-mx-5' : 'w-full'}`}>
        {children}
      </svg>

      <div className={`shrink-0 border-t ${roomy ? 'pt-3' : 'pt-2'} ${bare ? 'border-white/15 pb-1' : 'border-white/[0.07] px-3 pb-2.5'}`}>
        <div className={`flex items-center font-mono font-bold tracking-[0.06em] ${roomy ? 'text-[11px]' : 'text-[8.5px]'}`}>
          {steps.map((s, i) => {
            const active = lit && step === i;
            const done = sequential && lit && step > i;
            const color: CSSProperties['color'] = active ? '#ffffff' : done ? '#a5f3fc' : 'rgba(255,255,255,0.7)';
            return (
              <div key={s} className={`flex min-w-0 items-center gap-1 ${compact ? '' : 'flex-1 last:flex-none'}`}>
                <span
                  className={`grid shrink-0 place-items-center rounded-full border transition-colors duration-300 ${roomy ? 'h-5 w-5 text-[10px]' : 'h-4 w-4 text-[8px]'}`}
                  style={{ borderColor: active || done ? '#67e8f9' : 'rgba(255,255,255,0.4)', background: active ? '#22d3ee' : 'transparent', color: active ? '#04102e' : color }}
                >
                  {done ? '✓' : i + 1}
                </span>
                {(!compact || active) && (
                  <span className="truncate transition-colors duration-300" style={{ color }}>
                    {s}
                  </span>
                )}
                {i < steps.length - 1 && <span className={`mx-1 h-px ${compact ? 'w-2.5 shrink-0' : 'min-w-1 flex-1'}`} style={{ background: done ? '#22d3ee' : '#1f4288' }} />}
              </div>
            );
          })}
          {note && <span className="ml-auto shrink-0 pl-2 text-white/70">{note}</span>}
        </div>
        <p key={captionKey} className={`truncate font-medium text-white ${roomy ? 'mt-2 text-[14.5px]' : 'mt-1.5 text-[11.5px]'}`}>
          {caption}
        </p>
      </div>
    </div>
  );
}
