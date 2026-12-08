'use client';

/**
 * HrmsOfficeScene — the login card's hero (2026-12-08).
 *
 * An isometric office that shows how people use the HRMS and how the salary
 * comes out the other end, in four steps on a glowing floor path:
 *   1. an employee punches in at the attendance kiosk,
 *   2. HR approves at a desk under the wall dashboards,
 *   3. the payroll machine prints the payslip (a thermal-printer strip),
 *   4. the employee's phone shows the salary credited.
 * A stepper under the scene names the step and says what just happened.
 *
 * Every name and figure is a fixed SAMPLE — /login is public, so nothing is
 * fetched or real. prefers-reduced-motion shows the last step, still.
 *
 * Geometry is generated: P() projects grid units (x right-down, y left-down,
 * z up) to the SVG, Box() draws the three visible faces, and the wall, floor
 * and paper planes are drawn flat inside a matrix transform.
 */

import { useEffect, useId, useState } from 'react';
import { useReducedMotion } from './useReducedMotion';

// ── Projection ──────────────────────────────────────────────────────────
const CX = 17.32;
const CY = 10;
const CZ = 20;
const OX = 162.6;
const OY = 84;
const WALL_H = 2.6;

type Pt = [number, number];
const P = (x: number, y: number, z = 0): Pt => [OX + (x - y) * CX, OY + (x + y) * CY - z * CZ];
const pts = (...p: Pt[]) => p.map(([a, b]) => `${a.toFixed(1)},${b.toFixed(1)}`).join(' ');
/** [top, left face (toward +y), right face (toward +x)] */
type Shade = [string, string, string];

function Box({ x, y, z = 0, w, d, h, c }: { x: number; y: number; z?: number; w: number; d: number; h: number; c: Shade }) {
  return (
    <g>
      <polygon points={pts(P(x, y + d, z + h), P(x + w, y + d, z + h), P(x + w, y + d, z), P(x, y + d, z))} fill={c[1]} />
      <polygon points={pts(P(x + w, y, z + h), P(x + w, y + d, z + h), P(x + w, y + d, z), P(x + w, y, z))} fill={c[2]} />
      <polygon points={pts(P(x, y, z + h), P(x + w, y, z + h), P(x + w, y + d, z + h), P(x, y + d, z + h))} fill={c[0]} />
    </g>
  );
}

/** A plane standing along the x axis (faces front-left); local units are px, y down. */
const planeX = (x: number, y: number, z: number) => `matrix(0.866 0.5 0 1 ${P(x, y, z)[0].toFixed(1)} ${P(x, y, z)[1].toFixed(1)})`;
/** A plane standing along the y axis (faces front-right); local x runs toward smaller y. */
const planeY = (x: number, y: number, z: number) => `matrix(0.866 -0.5 0 1 ${P(x, y, z)[0].toFixed(1)} ${P(x, y, z)[1].toFixed(1)})`;
/** The floor; local units are a tenth of a grid unit. */
const FLOOR = `matrix(1.732 1 -1.732 1 ${OX} ${OY})`;

const BLUE: Shade = ['#93c5fd', '#3b82f6', '#2563eb'];
const TEAL: Shade = ['#5eead4', '#14b8a6', '#0d9488'];
const VIOLET: Shade = ['#c4b5fd', '#8b5cf6', '#7c3aed'];
const AMBER: Shade = ['#fcd34d', '#f59e0b', '#d97706'];
const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

function Person({ x, y, shirt, seated, hair = '#1f2937', className, children }: { x: number; y: number; shirt: Shade; seated?: boolean; hair?: string; className?: string; children?: React.ReactNode }) {
  const leg = seated ? 0.42 : 0.8;
  const [hx, hy] = P(x + 0.2, y + 0.14, leg + 0.62 + 0.24);
  const [fx, fy] = P(x + 0.2, y + 0.14, 0);
  return (
    <g>
      <ellipse cx={fx} cy={fy + 1} rx={8} ry={3.6} fill="rgba(0,0,0,0.38)" />
      <g className={className}>
        <Box x={x} y={y} w={0.4} d={0.28} h={leg} c={['#334155', '#273449', '#1c2637']} />
        <Box x={x - 0.03} y={y - 0.01} z={leg} w={0.46} d={0.3} h={0.62} c={shirt} />
        <circle cx={hx} cy={hy} r={5} fill="#f2c6a0" />
        <path d={`M${hx - 5} ${hy - 0.5} a5 5 0 0 1 10 0 q-5 -3.4 -10 0z`} fill={hair} />
        {children}
      </g>
    </g>
  );
}

function Bubble({ x, y, text, show, tone = '#22d3ee' }: { x: number; y: number; text: string; show: boolean; tone?: string }) {
  const w = text.length * 4.5 + 12;
  return (
    <g className="os-bubble" style={{ opacity: show ? 1 : 0, transform: show ? 'translateY(0)' : 'translateY(5px)' }}>
      <rect x={x - w / 2} y={y - 7} width={w} height={14} rx={7} fill="#04102e" stroke={tone} strokeWidth={0.9} />
      <text x={x} y={y + 2.6} textAnchor="middle" fontFamily={MONO} fontSize={7.2} fontWeight={700} fill="#e0f2fe">
        {text}
      </text>
    </g>
  );
}

function Plant({ x, y }: { x: number; y: number }) {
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

// ── Sample people (not real data) ────────────────────────────────────────
const PEOPLE = [
  { id: '100248', name: 'A. Kumar', time: '09:02', gross: 21250, ded: 2150 },
  { id: '100112', name: 'S. Priya', time: '08:57', gross: 46000, ded: 4000 },
  { id: '100305', name: 'M. Ravi', time: '09:05', gross: 19600, ded: 2143 },
];
const num = (v: number) => v.toLocaleString('en-IN');
const STEP_MS = [2600, 2400, 2900, 3400];
const STEPS = ['PUNCH IN', 'APPROVE', 'PAYROLL', 'SALARY PAID'];
const PATH = 'M27 53 L27 29 L70 29 L70 38 L56 38 L56 69 L88 69';
const NODES: Pt[] = [[27, 53], [70, 29], [56, 69], [88, 69]];

export interface HrmsOfficeSceneProps {
  /** Pay month printed on the slip, e.g. "DEC 2026". */
  month?: string;
  /** Seconds before the first step plays (e.g. to follow the card's entrance). */
  delay?: number;
  /** No card of its own: for a surface that is already dark, where the scene should run to the edges. */
  bare?: boolean;
  className?: string;
}

export default function HrmsOfficeScene({ month = 'DEC 2026', delay = 1.4, bare = false, className }: HrmsOfficeSceneProps) {
  const reduced = useReducedMotion();
  const clipId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const [started, setStarted] = useState(false);
  const [stepState, setStep] = useState(0);
  const [emp, setEmp] = useState(0);
  const [slip, setSlip] = useState(0);
  const step = reduced ? 3 : stepState;
  const live = started && !reduced;

  useEffect(() => {
    if (reduced) return;
    const id = window.setTimeout(
      () => {
        if (!started) return setStarted(true);
        if (stepState === 3) {
          setEmp((e) => (e + 1) % PEOPLE.length);
          setStep(0);
        } else {
          if (stepState === 0) setSlip(emp);
          setStep(stepState + 1);
        }
      },
      started ? STEP_MS[stepState] : delay * 1000,
    );
    return () => window.clearTimeout(id);
  }, [started, stepState, emp, reduced, delay]);

  const person = PEOPLE[emp];
  const printed = PEOPLE[reduced ? 0 : slip];
  const net = person.gross - person.ded;
  const on = (n: number) => (live || reduced) && step === n;

  const caption = !live && !reduced
    ? 'One platform, from the first punch to the payslip.'
    : [
        `${person.name} punches in · ${person.time} · on site`,
        'HR approves attendance, leave and OT in one inbox',
        `Payroll runs · payslip ${person.id} is printing`,
        `₹${num(net)} credited to ${person.name} · payslip on ESS`,
      ][step];

  // Paper: torn away on step 0, reset hidden on step 1, feeds on step 2, holds on step 3.
  const paperStyle: React.CSSProperties =
    reduced || step === 3
      ? { transform: 'translateY(0px)', transition: reduced ? undefined : 'transform 2300ms steps(34)' }
      : step === 2
        ? { transform: 'translateY(0px)', transition: 'transform 2300ms steps(34)' }
        : step === 1
          ? { transform: 'translateY(96px)' }
          : { transform: 'translateY(-26px)', opacity: 0, transition: 'transform 450ms ease-out, opacity 450ms ease-out' };

  const [mx, my] = P(5.6, 5.31, 1.1); // payroll machine slot, left end is (4.15, 5.31)
  const [px, py] = P(9.2, 6.14, 1.66); // paid employee's head
  const [ux, uy] = P(1.95, 5.19, 1.66); // puncher's head
  const [hx, hy] = P(7.0, 1.89, 1.28); // HR's head

  return (
    <div
      className={`relative flex flex-col ${bare ? '' : 'overflow-hidden rounded-2xl border border-[#0b2a5c] shadow-[0_18px_40px_-22px_rgba(2,12,40,0.85),inset_0_1px_0_rgba(255,255,255,0.06)]'} ${className ?? ''}`}
      style={bare ? undefined : { background: 'radial-gradient(120% 90% at 50% 0%, #0b2f73 0%, #061a45 55%, #030c26 100%)' }}
    >
      <style>{`
        @keyframes os-bob { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-1.2px); } }
        @keyframes os-jump { 0%, 100% { transform: translateY(0); } 25% { transform: translateY(-6px); } 50% { transform: translateY(0); } 70% { transform: translateY(-3px); } }
        @keyframes os-tap { 0%, 100% { transform: translate(0, 0); } 50% { transform: translate(-2.6px, -1px); } }
        @keyframes os-type { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-1px); } }
        @keyframes os-shake { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(0.6px); } }
        @keyframes os-blink { 0%, 100% { opacity: 1; } 50% { opacity: 0.2; } }
        @keyframes os-ring { 0% { transform: scale(0.7); opacity: 0.95; } 100% { transform: scale(2.4); opacity: 0; } }
        @keyframes os-bar { 0%, 100% { transform: scaleY(0.55); } 50% { transform: scaleY(1); } }
        @keyframes os-coin { 0% { transform: translate(-50px, -52px) scale(0.5); opacity: 0; } 15% { opacity: 1; } 75% { transform: translate(0, 0) scale(1); opacity: 1; } 100% { transform: translate(0, -5px) scale(1); opacity: 0; } }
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
        .os-bubble { transition: opacity 320ms ease, transform 320ms ease; }
        .os-glow { filter: drop-shadow(0 0 2.5px rgba(34,211,238,0.9)); }
        @media (prefers-reduced-motion: reduce) { .os-bob, .os-bob-b, .os-jump, .os-tap, .os-type, .os-shake, .os-blink, .os-ring, .os-bar, .os-coin { animation: none; } .os-coin { opacity: 0; } }
      `}</style>

      <svg aria-hidden viewBox="0 22 360 254" preserveAspectRatio="xMidYMid meet" className={`min-h-0 flex-1 ${bare ? '-mx-5' : 'w-full'}`}>
        <defs>
          <clipPath id={`${clipId}-paper`}>
            <rect x={-6} y={-130} width={80} height={130} />
          </clipPath>
        </defs>

        {/* Floor slab, grid and glowing edge. */}
        <Box x={0} y={0} z={-0.4} w={10} d={8} h={0.4} c={['#0d2c66', '#081d47', '#06163a']} />
        <g transform={FLOOR}>
          {Array.from({ length: 9 }, (_, i) => (
            <line key={`gx${i}`} x1={(i + 1) * 10} y1={0} x2={(i + 1) * 10} y2={80} stroke="rgba(125,211,252,0.07)" strokeWidth={0.3} />
          ))}
          {Array.from({ length: 7 }, (_, i) => (
            <line key={`gy${i}`} x1={0} y1={(i + 1) * 10} x2={100} y2={(i + 1) * 10} stroke="rgba(125,211,252,0.07)" strokeWidth={0.3} />
          ))}
        </g>
        <polygon className="os-glow" points={pts(P(0, 8), P(10, 8), P(10, 0))} fill="none" stroke="rgba(56,189,248,0.75)" strokeWidth={1} />

        {/* Back walls. */}
        <Box x={0} y={-0.12} w={10} d={0.12} h={WALL_H} c={['#2563eb', '#113a80', '#0b2a63']} />
        <Box x={-0.12} y={0} w={0.12} d={8} h={WALL_H} c={['#2563eb', '#113a80', '#0c2d69']} />

        {/* Left wall: attendance board and the sign. */}
        <g transform={`matrix(1.732 -1 0 2 ${P(0, 8, WALL_H)[0].toFixed(1)} ${P(0, 8, WALL_H)[1].toFixed(1)})`}>
          <rect x={6} y={5} width={21} height={13.5} rx={0.8} fill="#04102e" stroke="rgba(56,189,248,0.6)" strokeWidth={0.3} />
          {Array.from({ length: 24 }, (_, i) => {
            const k = (i * 7 + 3) % 11;
            return <rect key={i} x={7.6 + (i % 6) * 3.1} y={6.6 + Math.floor(i / 6) * 2.9} width={2.3} height={2.1} fill={k === 0 ? '#f87171' : k === 4 ? '#22d3ee' : '#3b82f6'} opacity={k === 0 || k === 4 ? 0.95 : 0.7} />;
          })}
          <text className="os-glow" x={36} y={13.4} fontFamily={MONO} fontSize={4.6} fontWeight={700} letterSpacing={0.5} fill="#a5f3fc">
            SUKI HRMS
          </text>
        </g>

        {/* Right wall: live dashboards. */}
        <g transform={`matrix(1.732 1 0 2 ${P(0, 0, WALL_H)[0].toFixed(1)} ${P(0, 0, WALL_H)[1].toFixed(1)})`}>
          <rect x={59} y={4.5} width={17} height={13} rx={0.8} fill="#04102e" stroke="rgba(56,189,248,0.6)" strokeWidth={0.3} />
          {[5.5, 8, 6.5, 9.5, 7].map((h, i) => (
            <rect key={i} className="os-bar" style={{ animationDelay: `${i * -0.45}s` }} x={61 + i * 2.9} y={16 - h} width={1.9} height={h} fill={i === 3 ? '#67e8f9' : '#3b82f6'} />
          ))}
          <rect x={79} y={4.5} width={17} height={13} rx={0.8} fill="#04102e" stroke="rgba(56,189,248,0.6)" strokeWidth={0.3} />
          <circle cx={84} cy={11} r={3.4} fill="none" stroke="#1d4ed8" strokeWidth={1.7} />
          <circle cx={84} cy={11} r={3.4} fill="none" stroke="#22d3ee" strokeWidth={1.7} strokeDasharray="13 30" transform="rotate(-90 84 11)" />
          <polyline points="89,14 90.5,11.5 92,12.6 93.5,8.6 95,9.6" fill="none" stroke="#67e8f9" strokeWidth={0.5} />
        </g>

        {/* Glowing floor path, nodes and data pulses. */}
        <g transform={FLOOR}>
          <path d={PATH} fill="none" stroke="rgba(34,211,238,0.22)" strokeWidth={3} strokeLinejoin="round" />
          <path className="os-glow" d={PATH} fill="none" stroke="#38bdf8" strokeWidth={0.9} strokeLinejoin="round" />
          {NODES.map(([nx, ny], i) => (
            <g key={i}>
              {on(i) && <circle className="os-ring" cx={nx} cy={ny} r={3.4} fill="none" stroke="#67e8f9" strokeWidth={0.8} />}
              <circle cx={nx} cy={ny} r={3.4} fill="#04102e" stroke={step >= i && (live || reduced) ? '#67e8f9' : '#2563eb'} strokeWidth={0.9} />
              <circle cx={nx} cy={ny} r={1.4} fill={step >= i && (live || reduced) ? '#a5f3fc' : '#3b82f6'} />
            </g>
          ))}
          {live &&
            [0, -2, -4].map((b) => (
              <circle key={b} r={1.3} fill="#e0f2fe">
                <animateMotion dur="6s" begin={`${b}s`} repeatCount="indefinite" path={PATH} />
              </circle>
            ))}
        </g>

        {/* 1 — Attendance kiosk and the employee punching in. */}
        <Box x={0.8} y={5.0} w={0.5} d={0.4} h={1.5} c={['#3b82f6', '#1d4ed8', '#1e3a8a']} />
        <polygon points={pts(P(1.3, 5.06, 1.38), P(1.3, 5.34, 1.38), P(1.3, 5.34, 0.98), P(1.3, 5.06, 0.98))} fill={on(0) ? '#4ade80' : '#67e8f9'} className="os-glow" style={{ transition: 'fill 300ms ease' }} />
        <Person x={1.75} y={5.05} shirt={BLUE} className="os-bob">
          <g className={on(0) && live ? 'os-tap' : undefined}>
            <line x1={P(1.75, 5.2, 1.25)[0]} y1={P(1.75, 5.2, 1.25)[1]} x2={P(1.36, 5.2, 1.2)[0] + 1} y2={P(1.36, 5.2, 1.2)[1]} stroke="#2563eb" strokeWidth={2.4} strokeLinecap="round" />
            <circle cx={P(1.36, 5.2, 1.2)[0] + 1} cy={P(1.36, 5.2, 1.2)[1]} r={1.6} fill="#f2c6a0" />
          </g>
        </Person>
        <Person x={2.2} y={6.3} shirt={AMBER} hair="#3f2a1d" className="os-bob-b" />

        {/* 2 — HR desk: monitor with a live chart, HR seated. */}
        <Box x={6.6} y={0.8} w={1.8} d={0.8} h={0.7} c={['#e2ecfb', '#a9bfe3', '#8399c4']} />
        <Box x={7.8} y={0.97} z={0.7} w={0.1} d={0.05} h={0.1} c={['#334155', '#1e293b', '#0f172a']} />
        <Box x={7.45} y={0.95} z={0.78} w={0.8} d={0.08} h={0.55} c={['#334155', '#111827', '#0b1220']} />
        <g transform={planeX(7.5, 1.03, 1.28)}>
          <rect x={0} y={0} width={14} height={8.8} fill={on(1) ? '#0e7490' : '#0b3b8f'} style={{ transition: 'fill 300ms ease' }} />
          {[4, 6, 3.4, 5.2].map((h, i) => (
            <rect key={i} className="os-bar" style={{ animationDelay: `${i * -0.5}s` }} x={1.6 + i * 3} y={7.8 - h} width={1.9} height={h} fill="#a5f3fc" />
          ))}
        </g>
        <Person x={6.8} y={1.75} shirt={VIOLET} seated hair="#111827" className={on(1) && live ? 'os-type' : 'os-bob-b'} />
        <Plant x={9.3} y={0.5} />

        {/* 3 — Payroll machine: a thermal printer feeding the payslip up out of its slot. */}
        <g className={on(2) && live ? 'os-shake' : undefined}>
          <Box x={3.9} y={4.8} w={3.4} d={1.3} h={1.1} c={['#3a3d46', '#23252b', '#17181c']} />
          <polygon points={pts(P(4.1, 5.22, 1.1), P(7.1, 5.22, 1.1), P(7.1, 5.4, 1.1), P(4.1, 5.4, 1.1))} fill="#050608" />
          <g transform={planeX(3.9, 6.1, 1.1)}>
            <text x={5} y={8.4} fontFamily={MONO} fontSize={5} fontWeight={700} letterSpacing={0.6} fill="#8b909c">
              PAYROLL
            </text>
            <rect x={5} y={11.5} width={34} height={7} rx={1} fill="#050608" />
            <text x={7} y={16.8} fontFamily={MONO} fontSize={4.4} fill="#86efac">
              {on(2) ? 'PRINTING' : on(3) ? 'READY' : 'IDLE'}
            </text>
            <circle className={on(2) && live ? 'os-blink os-glow' : 'os-glow'} cx={61} cy={7} r={1.6} fill="#4ade80" />
          </g>
          <g transform={planeY(7.3, 6.1, 1.1)}>
            {[6, 9.5, 13].map((v) => (
              <line key={v} x1={5} y1={v} x2={21} y2={v} stroke="rgba(255,255,255,0.12)" strokeWidth={1} />
            ))}
          </g>
        </g>
        <g transform={planeX(4.15, 5.31, 1.1)} clipPath={`url(#${clipId}-paper)`}>
          <g style={paperStyle}>
            <path d={`M0 -92 ${'l2.75 -3 l2.75 3 '.repeat(12)} V0 H0 Z`} fill="#f4f1ea" />
            <rect x={0} y={-92} width={66} height={16} fill="rgba(0,0,0,0.07)" />
            <g fontFamily={MONO} fill="#25252a">
              <text x={33} y={-80} textAnchor="middle" fontSize={7} fontWeight={700} letterSpacing={0.8}>
                SUKI HRMS
              </text>
              <text x={33} y={-72.5} textAnchor="middle" fontSize={4.6}>
                PAYSLIP · {month}
              </text>
              <line x1={5} y1={-68} x2={61} y2={-68} stroke="#25252a" strokeWidth={0.5} strokeDasharray="2 1.6" />
              <text x={5} y={-61} fontSize={5}>EMP {printed.id}</text>
              <text x={5} y={-53} fontSize={5}>GROSS</text>
              <text x={61} y={-53} fontSize={5} textAnchor="end">{num(printed.gross)}</text>
              <text x={5} y={-45.5} fontSize={5}>DEDUCTIONS</text>
              <text x={61} y={-45.5} fontSize={5} textAnchor="end">{num(printed.ded)}</text>
              <line x1={5} y1={-41} x2={61} y2={-41} stroke="#25252a" strokeWidth={0.8} strokeDasharray="2 1.6" />
              <text x={5} y={-31} fontSize={5.4} fontWeight={700}>NET</text>
              <text x={61} y={-30.5} fontSize={9} fontWeight={700} textAnchor="end">₹{num(printed.gross - printed.ded)}</text>
              {Array.from({ length: 22 }, (_, i) => (
                <rect key={i} x={9 + i * 2.2} y={-24} width={((printed.id.charCodeAt(i % 6) * (i + 3)) % 3) * 0.45 + 0.5} height={11} />
              ))}
              <text x={33} y={-6} textAnchor="middle" fontSize={3.8} opacity={0.7}>SAMPLE PAYSLIP</text>
            </g>
          </g>
        </g>

        {/* 4 — The employee gets paid: phone in hand, coin flies in from the machine. */}
        <Person x={9.0} y={6.0} shirt={TEAL} hair="#3f2a1d" className={on(3) && live ? 'os-jump' : 'os-bob'}>
          <rect x={px + 5.5} y={py + 7} width={4.2} height={7} rx={1} fill="#0f172a" stroke="#67e8f9" strokeWidth={0.6} />
        </Person>
        {on(3) && live && (
          <g key={emp} className="os-coin">
            <circle cx={px + 7.5} cy={py + 4} r={5} fill="#fbbf24" stroke="#d97706" strokeWidth={0.9} />
            <text x={px + 7.5} y={py + 6.4} textAnchor="middle" fontSize={6.6} fontWeight={700} fill="#78350f">₹</text>
          </g>
        )}
        <Plant x={9.3} y={7.3} />

        {/* Speech bubbles. */}
        <Bubble x={ux - 4} y={uy - 15} text={`IN ${person.time} ✓`} show={on(0)} tone="#4ade80" />
        <Bubble x={hx + 2} y={hy - 15} text="APPROVED ✓" show={on(1)} />
        <Bubble x={mx - 24} y={my + 60} text={`PAYSLIP ${person.id}`} show={on(2)} />
        <Bubble x={px + 48} y={py + 12} text={`₹${num(net)} CREDITED`} show={on(3)} tone="#fbbf24" />
      </svg>

      {/* Stepper and what just happened. */}
      <div className={`shrink-0 border-t pt-2 ${bare ? 'border-white/15 pb-1' : 'border-white/[0.07] px-3 pb-2.5'}`}>
        <div className="flex items-center font-mono text-[8.5px] font-bold tracking-[0.06em]">
          {STEPS.map((s, i) => {
            const active = (live || reduced) && step === i;
            const done = (live || reduced) && step > i;
            return (
              <div key={s} className="flex min-w-0 flex-1 items-center gap-1 last:flex-none">
                <span
                  className="grid h-4 w-4 shrink-0 place-items-center rounded-full border text-[8px] transition-colors duration-300"
                  style={{ borderColor: active || done ? '#67e8f9' : 'rgba(255,255,255,0.4)', background: active ? '#22d3ee' : 'transparent', color: active ? '#04102e' : done ? '#a5f3fc' : 'rgba(255,255,255,0.7)' }}
                >
                  {done ? '✓' : i + 1}
                </span>
                <span className="truncate transition-colors duration-300" style={{ color: active ? '#ffffff' : done ? '#a5f3fc' : 'rgba(255,255,255,0.7)' }}>
                  {s}
                </span>
                {i < STEPS.length - 1 && <span className="mx-1 h-px min-w-1 flex-1" style={{ background: done ? '#22d3ee' : '#1f4288' }} />}
              </div>
            );
          })}
        </div>
        <p key={`${emp}-${step}-${live}`} className="mt-1.5 truncate text-[11.5px] font-medium text-white">
          {caption}
        </p>
      </div>
    </div>
  );
}
