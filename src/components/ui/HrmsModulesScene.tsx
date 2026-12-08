'use client';

/**
 * HrmsModulesScene — the login card's "one platform" slide (2026-12-08).
 *
 * An isometric campus: the HRMS core tower in the middle, linked to the cloud,
 * with six module stations around it on glowing floor paths — recruitment,
 * attendance, leave, learning, performance and payroll. The scene tours them
 * in the order an employee meets them (hire → punch → leave → learn → review
 * → pay): the station lights up, a pulse runs to it from the core, its people
 * move and a bubble shows that module's headline figure.
 *
 * Every figure is a fixed SAMPLE — /login is public, so nothing is fetched or
 * real. prefers-reduced-motion shows the last stop, still.
 */

import { AMBER, BLUE, Box, Bubble, DESK, FLOOR, GREEN, IsoFloor, IsoStage, MONO, P, Person, ROSE, STEEL, TEAL, Tag, VIOLET, headOf, planeX, planeY, pts, useIsoCycle, type Pt, type Shade } from './isoKit';

/** Stations, in tour order. `pad` is the platform's corner, `path` runs from the core's hub to it (floor units). */
const MODS = [
  { key: 'hire', step: 'HIRE', tag: 'RECRUITMENT', metric: '48 CANDIDATES', pad: [7.7, 1.1], path: 'M61 34 L86 34 L86 29', caption: 'Recruitment · 48 candidates, 6 offers out' },
  { key: 'att', step: 'ATTEND', tag: 'ATTENDANCE', metric: '96% PRESENT', pad: [0.6, 5.5], path: 'M39 45 L15 45 L15 55', caption: 'Attendance · 248 of 258 in, geo-fenced punches' },
  { key: 'leave', step: 'LEAVE', tag: 'LEAVE', metric: '3 DAYS APPROVED', pad: [0.4, 2.1], path: 'M39 33 L22 33', caption: 'Leave · applied, approved and balanced in one tap' },
  { key: 'learn', step: 'LEARN', tag: 'LEARNING', metric: 'SAFETY OJT 72%', pad: [4.4, 0.2], path: 'M53 28 L53 20', caption: 'Learning · skill matrix moving from L3 to L4' },
  { key: 'review', step: 'REVIEW', tag: 'PERFORMANCE', metric: 'RATING 4.2 ★', pad: [3.9, 6.0], path: 'M48 50 L48 60', caption: 'Performance · goals, appraisals and 360 feedback' },
  { key: 'pay', step: 'PAY', tag: 'PAYROLL', metric: '₹42.6L PAID', pad: [7.4, 5.1], path: 'M61 44 L83 44 L83 51', caption: 'Payroll · every payslip on ESS, on time' },
] as const;
const STEP_MS = MODS.map(() => 2200);
const STEPS = MODS.map((m) => m.step);
const PAD = 1.8;
/** Where a station's tag floats: above the middle of its platform, clear of the heads. */
const tagAt = ([x, y]: readonly [number, number]): Pt => P(x + PAD / 2, y + PAD / 2, 2.55);

const PAD_OFF: Shade = ['#123b86', '#0a2760', '#081f4e'];
const PAD_ON: Shade = ['#1d5fd0', '#0e3a8c', '#0b2f75'];
const FRAME: Shade = ['#1e3a8a', '#0b1f4d', '#0a1a40'];

function Pad({ at, active }: { at: readonly [number, number]; active: boolean }) {
  const [x, y] = at;
  return (
    <>
      <Box x={x} y={y} w={PAD} d={PAD} h={0.1} c={active ? PAD_ON : PAD_OFF} />
      <polygon
        className={active ? 'os-glow os-fade' : 'os-fade'}
        points={pts(P(x, y, 0.1), P(x + PAD, y, 0.1), P(x + PAD, y + PAD, 0.1), P(x, y + PAD, 0.1))}
        fill="none"
        stroke={active ? '#67e8f9' : 'rgba(56,189,248,0.35)'}
        strokeWidth={active ? 1 : 0.5}
      />
    </>
  );
}

const star = (cx: number, cy: number, r: number) =>
  Array.from({ length: 10 }, (_, i) => {
    const a = (Math.PI / 5) * i - Math.PI / 2;
    const k = i % 2 ? r * 0.45 : r;
    return `${(cx + Math.cos(a) * k).toFixed(1)},${(cy + Math.sin(a) * k).toFixed(1)}`;
  }).join(' ');

export interface HrmsModulesSceneProps {
  /** How many modules the product has in all, for the note beside the stepper. */
  total?: number;
  /** Seconds before the tour starts (e.g. to follow the card's entrance). */
  delay?: number;
  /** No card of its own: for a surface that is already dark. */
  bare?: boolean;
  /** A big stage: larger stepper and caption. */
  roomy?: boolean;
  className?: string;
}

export default function HrmsModulesScene({ total = 14, delay = 1.4, bare = false, roomy = false, className }: HrmsModulesSceneProps) {
  const { step, live, lit, on } = useIsoCycle(STEP_MS, delay);
  const is = (key: (typeof MODS)[number]['key']) => on(MODS.findIndex((m) => m.key === key));
  const pad = (key: (typeof MODS)[number]['key']) => MODS.find((m) => m.key === key)!.pad;

  const caption = lit ? MODS[step].caption : 'One platform for the whole employee journey.';
  const [cx, cy] = P(5, 3.9, 5.1); // the cloud above the core
  const [tx, ty] = P(5, 3.9, 2.15); // top of the core tower
  const [sx, sy] = P(4.5, 6.7, 1.15); // the star over the performance podium
  const [candX, candY] = headOf(8.35, 2.3, 0.1);
  const [payX, payY] = headOf(8.7, 5.75, 0.1);

  return (
    <IsoStage bare={bare} roomy={roomy} className={className} steps={STEPS} step={step} lit={lit} sequential={false} compact note={`${total} MODULES`} caption={caption} captionKey={`${step}-${lit}`}>
      <IsoFloor />

      {/* Floor paths from the core's hub to every station. */}
      <g transform={FLOOR}>
        {MODS.map((m, i) => (
          <g key={m.key}>
            <path d={m.path} fill="none" stroke="rgba(34,211,238,0.2)" strokeWidth={2.6} strokeLinejoin="round" />
            <path className={on(i) ? 'os-glow os-fade' : 'os-fade'} d={m.path} fill="none" stroke={on(i) ? '#67e8f9' : '#2f7fd6'} strokeWidth={on(i) ? 1 : 0.7} strokeLinejoin="round" />
            {live && on(i) && (
              <circle r={1.6} fill="#ffffff">
                <animateMotion dur="0.9s" repeatCount="indefinite" path={m.path} />
              </circle>
            )}
          </g>
        ))}
      </g>

      {/* LEAVE — a calendar board with the approved days marked. */}
      <Pad at={pad('leave')} active={is('leave')} />
      <Box x={0.7} y={2.5} z={0.1} w={1.2} d={0.08} h={1.25} c={FRAME} />
      <g transform={planeX(0.7, 2.58, 1.35)}>
        <rect x={0} y={0} width={24} height={25} fill="#04102e" />
        <rect x={0} y={0} width={24} height={5} fill="#2563eb" />
        {Array.from({ length: 12 }, (_, i) => {
          const marked = i >= 5 && i <= 7;
          return <rect key={i} className="os-fade" x={1.6 + (i % 4) * 5.4} y={7.2 + Math.floor(i / 4) * 5.7} width={4.4} height={4.4} rx={0.6} fill={marked ? (is('leave') ? '#4ade80' : '#22d3ee') : '#123b86'} />;
        })}
      </g>
      <Person x={1.55} y={3.2} z={0.1} shirt={AMBER} hair="#3f2a1d" className={is('leave') && live ? 'os-jump' : 'os-bob-b'} />

      {/* LEARNING — a trainer at the board, a trainee seated. */}
      <Pad at={pad('learn')} active={is('learn')} />
      <Box x={4.6} y={0.45} z={0.1} w={1.3} d={0.08} h={1.2} c={FRAME} />
      <g transform={planeX(4.6, 0.53, 1.3)}>
        <rect x={0} y={0} width={26} height={24} fill="#04102e" />
        <polygon points="9,4 9,13 17,8.5" fill="#a5f3fc" />
        <rect x={2} y={17} width={22} height={3} rx={1.5} fill="#123b86" />
        <rect className={is('learn') && live ? 'os-blink' : undefined} x={2} y={17} width={15.8} height={3} rx={1.5} fill="#22d3ee" />
      </g>
      <Person x={5.75} y={0.75} z={0.1} shirt={VIOLET} hair="#111827" className={is('learn') && live ? 'os-type' : 'os-bob'} />
      <Person x={4.9} y={1.35} z={0.1} shirt={TEAL} seated hair="#3f2a1d" className="os-bob-b" />

      {/* ATTENDANCE — the punch kiosk. */}
      <Pad at={pad('att')} active={is('att')} />
      <Box x={0.85} y={6.0} z={0.1} w={0.45} d={0.4} h={1.4} c={['#3b82f6', '#1d4ed8', '#1e3a8a']} />
      <polygon className="os-glow os-fade" points={pts(P(1.3, 6.06, 1.38), P(1.3, 6.34, 1.38), P(1.3, 6.34, 1.0), P(1.3, 6.06, 1.0))} fill={is('att') ? '#4ade80' : '#67e8f9'} />
      <Person x={1.7} y={6.05} z={0.1} shirt={BLUE} className="os-bob">
        <g className={is('att') && live ? 'os-tap' : undefined}>
          <line x1={P(1.7, 6.2, 1.35)[0]} y1={P(1.7, 6.2, 1.35)[1]} x2={P(1.36, 6.2, 1.3)[0] + 1} y2={P(1.36, 6.2, 1.3)[1]} stroke="#2563eb" strokeWidth={2.4} strokeLinecap="round" />
          <circle cx={P(1.36, 6.2, 1.3)[0] + 1} cy={P(1.36, 6.2, 1.3)[1]} r={1.6} fill="#f2c6a0" />
        </g>
      </Person>

      {/* CORE — the hub, the tower and its link to the cloud. */}
      <Box x={3.9} y={2.8} w={2.2} d={2.2} h={0.15} c={['#1a4fb5', '#0c327c', '#0a2a68']} />
      <polygon className="os-glow" points={pts(P(3.9, 2.8, 0.15), P(6.1, 2.8, 0.15), P(6.1, 5.0, 0.15), P(3.9, 5.0, 0.15))} fill="none" stroke="rgba(103,232,249,0.8)" strokeWidth={0.8} />
      <Box x={4.45} y={3.35} z={0.15} w={1.1} d={1.1} h={2.0} c={['#334155', '#0f172a', '#0b1220']} />
      <g transform={planeX(4.45, 4.45, 2.15)}>
        {[4, 12, 20, 28].map((v, i) => (
          <g key={v}>
            <rect x={3} y={v} width={16} height={5} rx={0.8} fill="#0b3b8f" />
            <circle className="os-blink" style={{ animationDelay: `${i * -0.13}s`, animationDuration: `${0.7 + i * 0.25}s` }} cx={6} cy={v + 2.5} r={1} fill="#4ade80" />
            <rect x={9} y={v + 1.8} width={8} height={1.4} rx={0.7} fill="#67e8f9" opacity={0.7} />
          </g>
        ))}
      </g>
      <g transform={planeY(5.55, 4.45, 2.15)}>
        {[5, 13, 21, 29].map((v) => (
          <rect key={v} x={3} y={v} width={16} height={3} rx={0.8} fill="rgba(103,232,249,0.22)" />
        ))}
      </g>
      <polygon className="os-glow" points={pts(P(4.45, 3.35, 2.15), P(5.55, 3.35, 2.15), P(5.55, 4.45, 2.15), P(4.45, 4.45, 2.15))} fill="none" stroke="#67e8f9" strokeWidth={0.8} />

      {/* RECRUITMENT — an interview across a desk; the candidate's CV pops up. */}
      <Pad at={pad('hire')} active={is('hire')} />
      <Person x={8.4} y={1.25} z={0.1} shirt={VIOLET} seated hair="#111827" className="os-bob" />
      <Box x={8.0} y={1.6} z={0.1} w={1.2} d={0.5} h={0.6} c={DESK} />
      <Person x={8.35} y={2.3} z={0.1} shirt={ROSE} hair="#3f2a1d" className={is('hire') && live ? 'os-jump' : 'os-bob-b'} />
      <g key={`cv-${is('hire')}`} className={is('hire') && live ? 'os-pop' : undefined} opacity={is('hire') ? 1 : 0.85}>
        <rect x={candX + 7} y={candY - 4} width={8} height={10.5} rx={1} fill="#ffffff" stroke="#93c5fd" strokeWidth={0.5} />
        <circle cx={candX + 9.6} cy={candY - 1.4} r={1.3} fill="#f43f5e" />
        <path d={`M${candX + 8.4} ${candY + 2.2} h5.2 M${candX + 8.4} ${candY + 4} h5.2`} stroke="#64748b" strokeWidth={0.7} />
      </g>

      {/* PERFORMANCE — a podium and a star. */}
      <Pad at={pad('review')} active={is('review')} />
      <Box x={4.2} y={6.4} z={0.1} w={0.6} d={0.6} h={0.45} c={AMBER} />
      <g className="os-float">
        <polygon key={`star-${is('review')}`} className={is('review') && live ? 'os-pop os-glow' : undefined} points={star(sx, sy, is('review') ? 7.5 : 6)} fill="#fbbf24" stroke="#d97706" strokeWidth={0.7} />
      </g>
      <Person x={5.0} y={6.8} z={0.1} shirt={GREEN} hair="#111827" className={is('review') && live ? 'os-jump' : 'os-bob'} />

      {/* PAYROLL — a small printer with a slip, and someone paid. */}
      <Pad at={pad('pay')} active={is('pay')} />
      <g className={is('pay') && live ? 'os-shake' : undefined}>
        <Box x={7.55} y={5.3} z={0.1} w={0.9} d={0.6} h={0.55} c={STEEL} />
      </g>
      <g transform={planeX(7.62, 5.6, 0.65)} className={is('pay') && live ? 'os-float' : undefined}>
        <rect x={0} y={-22} width={15} height={22} fill="#f4f1ea" />
        <path d="M2 -18 h11 M2 -14.5 h11 M2 -11 h11" stroke="#25252a" strokeWidth={0.7} strokeDasharray="4.5 1.5" />
        <rect x={2} y={-7.5} width={11} height={3} fill="#25252a" />
      </g>
      <Person x={8.7} y={5.75} z={0.1} shirt={TEAL} hair="#3f2a1d" className={is('pay') && live ? 'os-jump' : 'os-bob-b'}>
        <rect x={payX + 5.5} y={payY + 7} width={4.2} height={7} rx={1} fill="#0f172a" stroke="#67e8f9" strokeWidth={0.6} />
      </Person>
      {is('pay') && live && (
        <g className="os-coin">
          <circle cx={payX + 7.5} cy={payY + 4} r={5} fill="#fbbf24" stroke="#d97706" strokeWidth={0.9} />
          <text x={payX + 7.5} y={payY + 6.4} textAnchor="middle" fontSize={6.6} fontWeight={700} fill="#78350f">₹</text>
        </g>
      )}

      {/* The cloud: the tower's data goes up and comes back down. */}
      <line className="os-dash os-glow" x1={tx - 3} y1={ty - 2} x2={tx - 3} y2={cy + 12} stroke="#67e8f9" strokeWidth={1} strokeDasharray="3 5" />
      <line className="os-dash" style={{ animationDirection: 'reverse' }} x1={tx + 3} y1={ty - 2} x2={tx + 3} y2={cy + 12} stroke="#a5f3fc" strokeWidth={1} strokeDasharray="3 5" />
      <g className="os-float">
        <g className="os-glow" fill="#e8f4ff">
          <circle cx={cx - 14} cy={cy + 3} r={9} />
          <circle cx={cx - 2} cy={cy - 4} r={12} />
          <circle cx={cx + 13} cy={cy + 2} r={10} />
          <rect x={cx - 14} y={cy + 2} width={27} height={10} />
        </g>
        <text x={cx} y={cy + 6.5} textAnchor="middle" fontFamily={MONO} fontSize={6.4} fontWeight={700} letterSpacing={0.3} fill="#0b3b8f">SUKI HRMS</text>
      </g>

      {/* Station names; the current one swaps its name for its headline figure. */}
      {MODS.map((m, i) => {
        const [x, y] = tagAt(m.pad);
        return (
          <g key={m.key}>
            <Tag x={x} y={y} text={m.tag} show={!on(i)} />
            <Bubble x={x} y={y} text={m.metric} show={on(i)} tone={m.key === 'pay' || m.key === 'review' ? '#fbbf24' : '#22d3ee'} />
          </g>
        );
      })}
    </IsoStage>
  );
}
