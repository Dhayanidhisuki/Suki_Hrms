'use client';

/**
 * HrmsPayrollScene — the login card's payroll slide (2026-12-08).
 *
 * An isometric payroll room. One payslip is made in four steps:
 *   1. INPUTS    — attendance, leave and overtime leave their wall screens and
 *                  run along the floor into the payroll machine,
 *   2. CALCULATE — the machine works; PF, ESI and tax run out to their screens,
 *   3. PAYSLIP   — the machine prints the slip, line by line,
 *   4. NET PAY   — the employee beside it gets the net pay on their phone.
 * Then the next employee's slip runs.
 *
 * Every name and figure is a fixed SAMPLE — /login is public, so nothing is
 * fetched or real. prefers-reduced-motion shows the last step, still.
 */

import { useId } from 'react';
import { AMBER, Box, Bubble, FLOOR, FloorNode, IsoFloor, IsoStage, IsoWalls, MONO, P, Person, Plant, STEEL, TEAL, VIOLET, headOf, num, planeX, planeY, pts, useIsoCycle, wallLeft, wallRight } from './isoKit';

// ── Sample slips (not real data) ─────────────────────────────────────────
const SLIPS = [
  {
    id: '100248', name: 'A. Kumar',
    inputs: [['ATTEND', '26/26'], ['LEAVE', '0 LOP'], ['OT', '12.5H']],
    earn: [['BASIC + DA', 15000], ['HRA', 3000], ['ALLOWANCES', 2000], ['OT 12.5 H', 1250]],
    ded: [['PF', 1800], ['ESI', 150], ['PT', 200]],
  },
  {
    id: '100112', name: 'S. Priya',
    inputs: [['ATTEND', '25/26'], ['LEAVE', '1 CL'], ['OT', '0H']],
    earn: [['BASIC + DA', 24000], ['HRA', 9600], ['ALLOWANCES', 12400], ['OT 0 H', 0]],
    ded: [['PF', 1800], ['PT', 200], ['LOAN', 2000]],
  },
  {
    id: '100305', name: 'M. Ravi',
    inputs: [['ATTEND', '26/26'], ['LEAVE', '0 LOP'], ['OT', '6H']],
    earn: [['BASIC + DA', 15000], ['HRA', 2500], ['ALLOWANCES', 1500], ['OT 6 H', 600]],
    ded: [['PF', 1800], ['ESI', 143], ['PT', 200]],
  },
] as const;
const sum = (rows: readonly (readonly [string, number])[]) => rows.reduce((t, [, v]) => t + v, 0);

const STEP_MS = [2600, 2400, 2700, 3200];
const STEPS = ['INPUTS', 'CALCULATE', 'PAYSLIP', 'NET PAY'];
/** Floor paths: each input's wall screen to the machine, the machine out to each deduction screen, and on to the employee. */
const IN_PATHS = ['M2 68.5 L22 68.5 L22 57 L30 57', 'M2 50 L22 50 L22 57 L30 57', 'M2 31.5 L22 31.5 L22 57 L30 57'];
const OUT_PATHS = ['M56 49 L56 24 L36 24 L36 2', 'M59 49 L59 2', 'M62 49 L62 24 L82 24 L82 2'];
const PAY_PATH = 'M76 58 L88 58 L88 64';
const PAPER_W = 84;
const PAPER_H = 118;

export interface HrmsPayrollSceneProps {
  /** Pay month printed on the slip, e.g. "DEC 2026". */
  month?: string;
  /** Seconds before the first step plays (e.g. to follow the card's entrance). */
  delay?: number;
  /** No card of its own: for a surface that is already dark. */
  bare?: boolean;
  /** A big stage: larger stepper and caption. */
  roomy?: boolean;
  className?: string;
}

export default function HrmsPayrollScene({ month = 'DEC 2026', delay = 1.4, bare = false, roomy = false, className }: HrmsPayrollSceneProps) {
  const clipId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const { step, live, lit, reduced, round, on } = useIsoCycle(STEP_MS, delay, SLIPS.length);

  const slip = SLIPS[round];
  const gross = sum(slip.earn);
  const ded = sum(slip.ded);
  const net = gross - ded;

  const caption = !lit
    ? 'Every input flows into one payroll run.'
    : [
        `${slip.name}: attendance ${slip.inputs[0][1]} · leave ${slip.inputs[1][1]} · OT ${slip.inputs[2][1]}`,
        `Gross ₹${num(gross)} · ${slip.ded.map(([l]) => l).join(', ')} worked out by rule`,
        `Payslip ${slip.id} prints · each line from its input`,
        `${slip.name} takes home ₹${num(net)} · right the first time`,
      ][step];

  // Paper: the last slip tears away on step 0, hides on step 1, feeds on step 2, holds on step 3.
  const paperStyle: React.CSSProperties =
    reduced || step >= 2
      ? { transform: 'translateY(0px)', transition: reduced ? undefined : 'transform 2300ms steps(40)' }
      : step === 1
        ? { transform: `translateY(${PAPER_H + 6}px)` }
        : { transform: 'translateY(-26px)', opacity: 0, transition: 'transform 450ms ease-out, opacity 450ms ease-out' };

  const [ox, oy] = headOf(2.3, 7.2); // payroll officer
  const [ex, ey] = headOf(8.5, 6.5); // the employee being paid
  const lcd = !lit ? 'IDLE' : ['COLLECTING', 'CALCULATING', 'PRINTING', 'DONE'][step];

  /** A wall screen: label over value. Flashes while its data is moving, stays lit once it has. */
  const screen = (x: number, w: number, label: string, value: string, i: number, flashing: boolean, done: boolean) => (
    <g key={`${round}-${label}`}>
      <rect
        className={flashing && live ? 'pr-flash' : 'os-fade'}
        style={{ animationDelay: `${i * 420}ms` }}
        x={x} y={8} width={w} height={15} rx={0.8}
        fill={done ? '#0b3f6b' : '#04102e'}
        stroke={done || flashing ? '#67e8f9' : 'rgba(56,189,248,0.6)'}
        strokeWidth={done || flashing ? 0.45 : 0.3}
      />
      <text x={x + 1.5} y={12.7} fontFamily={MONO} fontSize={2.9} fontWeight={700} fill="#a5f3fc">{label}</text>
      <text x={x + 1.5} y={20} fontFamily={MONO} fontSize={4.3} fontWeight={700} fill="#ffffff">{value}</text>
    </g>
  );

  return (
    <IsoStage bare={bare} roomy={roomy} className={className} steps={STEPS} step={step} lit={lit} caption={caption} captionKey={`${round}-${step}-${lit}`}>
      <defs>
        <clipPath id={`${clipId}-paper`}>
          <rect x={-6} y={-(PAPER_H + 40)} width={PAPER_W + 12} height={PAPER_H + 40} />
        </clipPath>
      </defs>
      <style>{`
        @keyframes pr-flash { 0%, 100% { fill: #04102e; } 30%, 75% { fill: #0e7490; } }
        .pr-flash { animation: pr-flash 1.3s ease-in-out both; }
        @media (prefers-reduced-motion: reduce) { .pr-flash { animation: none; } }
      `}</style>

      <IsoFloor />
      <IsoWalls />

      {/* Left wall: what payroll reads — attendance, leave, overtime. */}
      <g transform={wallLeft(8)}>
        <text x={3} y={5.6} fontFamily={MONO} fontSize={3} fontWeight={700} letterSpacing={0.4} fill="#ffffff">INPUTS</text>
        {slip.inputs.map(([label, value], i) => screen(3 + i * 18.5, 17, label, value, i, on(0), lit && step >= 1))}
      </g>

      {/* Right wall: what payroll takes off — PF, ESI, tax, loans. */}
      <g transform={wallRight()}>
        <text x={26} y={5.6} fontFamily={MONO} fontSize={3} fontWeight={700} letterSpacing={0.4} fill="#ffffff">DEDUCTIONS</text>
        {slip.ded.map(([label, value], i) => screen(26 + i * 23, 20, label, lit && step >= 1 ? `₹${num(value)}` : '—', i, on(1), lit && step >= 2))}
      </g>

      {/* Floor paths: inputs in, deductions out, pay to the employee. */}
      <g transform={FLOOR}>
        {[...IN_PATHS, ...OUT_PATHS, PAY_PATH].map((d, i) => {
          const hot = (i < 3 && on(0)) || (i >= 3 && i < 6 && on(1)) || (i === 6 && on(3));
          return (
            <g key={d}>
              <path d={d} fill="none" stroke="rgba(34,211,238,0.2)" strokeWidth={2.6} strokeLinejoin="round" />
              <path className={hot ? 'os-glow os-fade' : 'os-fade'} d={d} fill="none" stroke={hot ? '#67e8f9' : '#2f7fd6'} strokeWidth={hot ? 1 : 0.7} strokeLinejoin="round" />
            </g>
          );
        })}
        {[68.5, 50, 31.5].map((y, i) => <FloorNode key={`in${i}`} x={2} y={y} on={on(0)} lit={lit} />)}
        {[36, 59, 82].map((x, i) => <FloorNode key={`out${i}`} x={x} y={2} on={on(1)} lit={lit && step >= 1} />)}
        <FloorNode x={88} y={66} on={on(3)} lit={lit && step >= 3} />
        {live && on(0) && IN_PATHS.map((d, i) => (
          <circle key={`pin${i}`} r={1.5} fill="#ffffff">
            <animateMotion dur="1.5s" begin={`${i * -0.5}s`} repeatCount="indefinite" path={d} />
          </circle>
        ))}
        {live && on(1) && OUT_PATHS.map((d, i) => (
          <circle key={`pout${i}`} r={1.5} fill="#fcd34d">
            <animateMotion dur="1.5s" begin={`${i * -0.5}s`} repeatCount="indefinite" path={d} />
          </circle>
        ))}
        {live && on(3) && (
          <circle r={1.6} fill="#fcd34d">
            <animateMotion dur="1s" repeatCount="indefinite" path={PAY_PATH} />
          </circle>
        )}
      </g>

      {/* Payroll officer at the run console. */}
      <Box x={1.2} y={7.1} w={0.9} d={0.5} h={0.9} c={['#3b82f6', '#1d4ed8', '#1e3a8a']} />
      <polygon className="os-glow os-fade" points={pts(P(2.1, 7.16, 0.82), P(2.1, 7.54, 0.82), P(2.1, 7.54, 0.5), P(2.1, 7.16, 0.5))} fill={on(0) ? '#4ade80' : '#67e8f9'} />
      <Person x={2.3} y={7.2} shirt={VIOLET} hair="#111827" className="os-bob">
        <g className={on(0) && live ? 'os-tap' : undefined}>
          <line x1={P(2.3, 7.35, 1.22)[0]} y1={P(2.3, 7.35, 1.22)[1]} x2={P(2.14, 7.35, 0.84)[0] + 1} y2={P(2.14, 7.35, 0.84)[1]} stroke="#7c3aed" strokeWidth={2.4} strokeLinecap="round" />
          <circle cx={P(2.14, 7.35, 0.84)[0] + 1} cy={P(2.14, 7.35, 0.84)[1]} r={1.6} fill="#f2c6a0" />
        </g>
      </Person>

      {/* A colleague waits their turn. */}
      <Person x={9.1} y={5.2} shirt={AMBER} hair="#3f2a1d" className="os-bob-b" />
      <Plant x={9.3} y={0.5} />

      {/* The payroll machine: slot on top, name and display on the front. */}
      <g className={(on(1) || on(2)) && live ? 'os-shake' : undefined}>
        <Box x={3.0} y={4.9} w={4.6} d={1.6} h={1.2} c={STEEL} />
        <polygon points={pts(P(3.2, 5.5, 1.2), P(7.4, 5.5, 1.2), P(7.4, 5.7, 1.2), P(3.2, 5.7, 1.2))} fill="#050608" />
        <g transform={planeX(3.0, 6.5, 1.2)}>
          <text x={5} y={8.6} fontFamily={MONO} fontSize={5.2} fontWeight={700} letterSpacing={0.7} fill="#9da2ae">PAYROLL RUN</text>
          <rect x={5} y={12} width={50} height={8} rx={1} fill="#050608" />
          <text x={7.5} y={18} fontFamily={MONO} fontSize={4.8} fill="#86efac">{lcd}</text>
          <circle className={(on(1) || on(2)) && live ? 'os-blink os-glow' : 'os-glow'} cx={84} cy={7} r={1.8} fill="#4ade80" />
        </g>
        <g transform={planeY(7.6, 6.5, 1.2)}>
          {[6, 9.5, 13, 16.5].map((v) => (
            <line key={v} x1={5} y1={v} x2={24} y2={v} stroke="rgba(255,255,255,0.12)" strokeWidth={1} />
          ))}
        </g>
      </g>

      {/* The payslip, fed up out of the slot. */}
      <g transform={planeX(3.3, 5.6, 1.2)} clipPath={`url(#${clipId}-paper)`}>
        <g style={paperStyle}>
          <path d={`M0 ${-PAPER_H} ${'l3 -3 l3 3 '.repeat(PAPER_W / 6)} V0 H0 Z`} fill="#f4f1ea" />
          <rect x={0} y={-PAPER_H} width={PAPER_W} height={18} fill="rgba(0,0,0,0.07)" />
          <g fontFamily={MONO} fill="#25252a" fontSize={5}>
            <text x={PAPER_W / 2} y={-106} textAnchor="middle" fontSize={7.6} fontWeight={700} letterSpacing={0.8}>SUKI HRMS</text>
            <text x={PAPER_W / 2} y={-98.5} textAnchor="middle" fontSize={4.6}>PAYSLIP · {month}</text>
            <line x1={5} y1={-94.5} x2={PAPER_W - 5} y2={-94.5} stroke="#25252a" strokeWidth={0.5} strokeDasharray="2 1.6" />
            <text x={5} y={-88}>EMP {slip.id}</text>
            <text x={PAPER_W - 5} y={-88} textAnchor="end">{slip.name.toUpperCase()}</text>
            {slip.earn.map(([l, v], i) => (
              <g key={l}>
                <text x={5} y={-80 + i * 6.6}>{l}</text>
                <text x={PAPER_W - 5} y={-80 + i * 6.6} textAnchor="end">{num(v)}</text>
              </g>
            ))}
            <text x={5} y={-53} fontWeight={700}>GROSS</text>
            <text x={PAPER_W - 5} y={-53} textAnchor="end" fontWeight={700}>{num(gross)}</text>
            <line x1={5} y1={-49.5} x2={PAPER_W - 5} y2={-49.5} stroke="#25252a" strokeWidth={0.5} strokeDasharray="2 1.6" />
            {slip.ded.map(([l, v], i) => (
              <g key={l}>
                <text x={5} y={-43 + i * 6.6}>{l}</text>
                <text x={PAPER_W - 5} y={-43 + i * 6.6} textAnchor="end">{num(v)}</text>
              </g>
            ))}
            <line x1={5} y1={-25.5} x2={PAPER_W - 5} y2={-25.5} stroke="#25252a" strokeWidth={0.9} strokeDasharray="2 1.6" />
            <text x={5} y={-15} fontSize={5.6} fontWeight={700}>NET PAY</text>
            <text x={PAPER_W - 5} y={-14.5} fontSize={9.4} fontWeight={700} textAnchor="end">₹{num(net)}</text>
            <text x={PAPER_W / 2} y={-5} textAnchor="middle" fontSize={3.8} opacity={0.7}>SAMPLE PAYSLIP</text>
          </g>
        </g>
      </g>

      {/* The employee gets paid: phone in hand, the coin flies in from the machine. */}
      <Person x={8.5} y={6.5} shirt={TEAL} hair="#3f2a1d" className={on(3) && live ? 'os-jump' : 'os-bob'}>
        <rect x={ex + 5.5} y={ey + 7} width={4.2} height={7} rx={1} fill="#0f172a" stroke="#67e8f9" strokeWidth={0.6} />
      </Person>
      {on(3) && live && (
        <g key={round} className="os-coin">
          <circle cx={ex + 7.5} cy={ey + 4} r={5} fill="#fbbf24" stroke="#d97706" strokeWidth={0.9} />
          <text x={ex + 7.5} y={ey + 6.4} textAnchor="middle" fontSize={6.6} fontWeight={700} fill="#78350f">₹</text>
        </g>
      )}

      <Bubble x={ox + 4} y={oy - 15} text="RUN PAYROLL ▶" show={on(0)} tone="#4ade80" />
      <Bubble x={138} y={228} text={`GROSS ₹${num(gross)}`} show={on(1)} />
      <Bubble x={138} y={228} text={`PAYSLIP ${slip.id}`} show={on(2)} />
      <Bubble x={ex + 46} y={ey + 12} text={`NET ₹${num(net)}`} show={on(3)} tone="#fbbf24" />
    </IsoStage>
  );
}
