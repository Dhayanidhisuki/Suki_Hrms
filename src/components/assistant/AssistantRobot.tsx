'use client';

/**
 * Pluto, the assistant mascot — a glossy black toy robot with electric-blue
 * trim and big goggle eyes that lives on the chat launcher. Shaded as a 3D
 * toy: one light from the top-left, a glowing visor and chest screen, ball
 * joints, and a soft ground shadow.
 *
 * Always: bobs, blinks, and its eyes follow the cursor.
 * Every few seconds it plays a short, calm reaction — wave, thinking, happy —
 * and on hover it perks up. No emoji: this is a business product.
 * Pure SVG + CSS (globals.css `.robot-*`); all motion stops under
 * prefers-reduced-motion.
 */

import { useEffect, useRef, useState } from 'react';

type Mood = 'idle' | 'wave' | 'jump' | 'love' | 'surprised' | 'think' | 'happy' | 'dance' | 'webshot';
// Idle reactions are kept calm for a business product: no heart-eyes, dancing or
// jumping at random, and no emoji. 'dance' and 'surprised' still play when the
// employee's status calls for them (see preferMood).
const REACTIONS: Mood[] = ['wave', 'think', 'happy'];
/** What the chest screen shows instead of its two dials. */
export type RobotScreen = { kind: 'count'; value: number } | { kind: 'tick' } | { kind: 'cross' } | { kind: 'party' };
const REACTION_MS = 2600;
const GAP_MS = 4200;

export default function AssistantRobot({
  className,
  excited,
  forceMood,
  preferMood,
  carrying,
  screen,
  hat,
  quiet,
  reading,
  busy,
}: {
  className?: string;
  excited?: boolean;
  /** Hold one pose instead of cycling (the entrance holds the web-shooting pose). */
  forceMood?: Mood;
  /** Reaction that fits what is going on for the employee — played every other time. */
  preferMood?: Mood;
  /** Hold a small file: the employee has requests waiting on someone. */
  carrying?: boolean;
  /** Live status on the chest screen (pending count, tick, cross, celebration). */
  screen?: RobotScreen;
  /** Party hat — birthdays and holidays. */
  hat?: boolean;
  /** Decoration only (empty states, login): no reaction loop, eyes do not follow the cursor. */
  quiet?: boolean;
  /** Chat is open: Pluto stays out and thinks instead of reacting. */
  reading?: boolean;
  /** Looking up or reading an answer: Pluto looks busier. */
  busy?: boolean;
}) {
  const [mood, setMood] = useState<Mood>(quiet ? 'idle' : 'wave');
  const [look, setLook] = useState<{ x: number; y: number } | null>(null);
  const ref = useRef<SVGSVGElement>(null);
  // Read through a ref so a status change does not restart the reaction loop.
  const preferRef = useRef(preferMood);
  useEffect(() => {
    preferRef.current = preferMood;
  }, [preferMood]);

  // Reaction loop — idle between reactions, never the same one twice in a row.
  useEffect(() => {
    if (quiet) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { setMood('idle'); return; }
    let last: Mood = 'wave';
    let turn = 0;
    let t: ReturnType<typeof setTimeout>;
    const next = () => {
      setMood('idle');
      t = setTimeout(() => {
        const prefer = preferRef.current;
        const pool = REACTIONS.filter((m) => m !== last);
        // Every other reaction is the one that matches the employee's status.
        last = prefer && turn++ % 2 === 0 ? prefer : pool[Math.floor(Math.random() * pool.length)];
        setMood(last);
        t = setTimeout(next, REACTION_MS);
      }, GAP_MS);
    };
    t = setTimeout(next, REACTION_MS);
    return () => clearTimeout(t);
  }, [quiet]);

  // Eyes follow the cursor; fall back to the idle glance after 2.5s still.
  useEffect(() => {
    if (quiet) return;
    // Throttled to one update per animation frame, rounded to a tenth, and
    // skipped when unchanged: the raw mousemove rate (hundreds/sec) was
    // re-rendering the whole SVG and forcing layout on every pointer move.
    let idle: ReturnType<typeof setTimeout>;
    let raf = 0;
    let lastX = NaN;
    let lastY = NaN;
    let pending: { x: number; y: number } | null = null;
    const flush = () => {
      raf = 0;
      if (!pending) return;
      const r = ref.current?.getBoundingClientRect();
      if (!r) return;
      const dx = pending.x - (r.left + r.width / 2);
      const dy = pending.y - (r.top + r.height * 0.3);
      const d = Math.hypot(dx, dy) || 1;
      const k = Math.min(1, d / 260);
      const x = Math.round((dx / d) * 3.4 * k * 10) / 10;
      const y = Math.round((dy / d) * 2.6 * k * 10) / 10;
      if (x !== lastX || y !== lastY) {
        lastX = x;
        lastY = y;
        setLook({ x, y });
      }
      clearTimeout(idle);
      idle = setTimeout(() => { lastX = NaN; lastY = NaN; setLook(null); }, 2500);
    };
    const onMove = (e: MouseEvent) => {
      pending = { x: e.clientX, y: e.clientY };
      if (!raf) raf = requestAnimationFrame(flush);
    };
    window.addEventListener('mousemove', onMove, { passive: true });
    return () => {
      window.removeEventListener('mousemove', onMove);
      clearTimeout(idle);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [quiet]);

  const active = forceMood ?? (reading ? (busy ? 'think' : 'happy') : excited ? 'excited' : mood);
  const pupilStyle = look ? { transform: `translate(${look.x}px, ${look.y}px)` } : undefined;

  return (
    <svg
      ref={ref}
      viewBox="-16 -14 152 156"
      className={`${className ?? ''} robot robot--${active}${look ? ' robot--tracking' : ''}${reading ? ' robot--reading' : ''}`}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="rb-orange" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#3b4250" />
          <stop offset="0.55" stopColor="#1b1f28" />
          <stop offset="1" stopColor="#0c0e13" />
        </linearGradient>
        <linearGradient id="rb-green" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#7cc8ff" />
          <stop offset="0.5" stopColor="#2f8cf5" />
          <stop offset="1" stopColor="#1559d6" />
        </linearGradient>
        <radialGradient id="rb-eye" cx="0.4" cy="0.35" r="0.7">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#e6e1f2" />
        </radialGradient>
        <radialGradient id="rb-pupil" cx="0.35" cy="0.3" r="0.75">
          <stop offset="0" stopColor="#6b4fb8" />
          <stop offset="1" stopColor="#24124d" />
        </radialGradient>
        <radialGradient id="rb-glow" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#cfe9ff" />
          <stop offset="1" stopColor="#2f8cf5" stopOpacity="0" />
        </radialGradient>
        {/* 3D materials: lit from the top-left */}
        <radialGradient id="rb-shell" cx="0.3" cy="0.18" r="1">
          <stop offset="0" stopColor="#5a6478" />
          <stop offset="0.32" stopColor="#262b37" />
          <stop offset="0.75" stopColor="#12151c" />
          <stop offset="1" stopColor="#05070b" />
        </radialGradient>
        <linearGradient id="rb-gloss" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.5" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="rb-rim" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#9fd4ff" />
          <stop offset="0.5" stopColor="#2f8cf5" />
          <stop offset="1" stopColor="#0d3f9e" />
        </linearGradient>
        <radialGradient id="rb-ball" cx="0.32" cy="0.28" r="0.85">
          <stop offset="0" stopColor="#bfe3ff" />
          <stop offset="0.45" stopColor="#3b96f7" />
          <stop offset="1" stopColor="#0f48b8" />
        </radialGradient>
        <linearGradient id="rb-screen" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#173463" />
          <stop offset="1" stopColor="#081226" />
        </linearGradient>
        <linearGradient id="rb-visor" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#1c6fe0" />
          <stop offset="0.5" stopColor="#6cc0ff" />
          <stop offset="1" stopColor="#1c6fe0" />
        </linearGradient>
        <radialGradient id="rb-ground" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#0f172a" stopOpacity="0.38" />
          <stop offset="1" stopColor="#0f172a" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* ground shadow — shrinks as the robot rises */}
      <ellipse className="robot-shadow" cx="60" cy="133" rx="36" ry="7" fill="url(#rb-ground)" />

      <g className="robot-bob">
        <g className="robot-hop">
          {/* legs + feet */}
          <g className="robot-legs">
            <rect x="42" y="104" width="10" height="16" rx="5" fill="url(#rb-rim)" />
            <rect x="68" y="104" width="10" height="16" rx="5" fill="url(#rb-rim)" />
            <rect x="43.5" y="105" width="3" height="12" rx="1.5" fill="#fff" opacity="0.35" />
            <rect x="69.5" y="105" width="3" height="12" rx="1.5" fill="#fff" opacity="0.35" />
            <path d="M33 126 q0 -10 13 -10 h8 q7 0 7 10 z" fill="url(#rb-ball)" stroke="#0d3f9e" strokeWidth="1.1" />
            <path d="M59 126 q0 -10 7 -10 h8 q13 0 13 10 z" fill="url(#rb-ball)" stroke="#0d3f9e" strokeWidth="1.1" />
            <path d="M37 120.5 q4 -3 10 -3" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" fill="none" opacity="0.55" />
            <path d="M66 117.5 q8 -0.5 13 3" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" fill="none" opacity="0.55" />
          </g>

          <g className="robot-sway">
            {/* body */}
            <rect x="29" y="67" width="62" height="42" rx="15" fill="url(#rb-shell)" stroke="#05070b" strokeWidth="1.2" />
            <rect x="29.8" y="67.8" width="60.4" height="40.4" rx="14.2" fill="none" stroke="url(#rb-rim)" strokeWidth="1" opacity="0.55" />
            <path d="M36 72 q24 -5 48 0 q-2 9 -24 9 t-24 -9 z" fill="url(#rb-gloss)" opacity="0.45" />
            <rect x="40" y="74" width="40" height="22" rx="7" fill="url(#rb-screen)" stroke="url(#rb-rim)" strokeWidth="1.6" />
            <path d="M43 77 h20 q-6 5 -20 5 z" fill="#fff" opacity="0.12" />
            {screen ? (
              // Chest screen as a status display: pending count, tick, cross or a star.
              <g>
                {screen.kind === 'count' && (
                  <text x="60" y="90.5" textAnchor="middle" fontSize="15" fontWeight="700" fill="#ffd166" style={{ fontFamily: 'inherit' }}>
                    {screen.value > 9 ? '9+' : screen.value}
                  </text>
                )}
                {screen.kind === 'tick' && <path d="M52 85.5 l5.5 5.5 l10.5 -11" stroke="#34d399" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" fill="none" />}
                {screen.kind === 'cross' && <path d="M53.5 79 l13 12 M66.5 79 l-13 12" stroke="#f87171" strokeWidth="3.2" strokeLinecap="round" fill="none" />}
                {screen.kind === 'party' && (
                  <path d="M60 77 l2.5 5.2 5.7 0.8 -4.1 4 1 5.7 -5.1 -2.7 -5.1 2.7 1 -5.7 -4.1 -4 5.7 -0.8 z" fill="#ffd166" stroke="#f59e0b" strokeWidth="0.8" strokeLinejoin="round" />
                )}
              </g>
            ) : (
              <>
                <circle cx="51" cy="85" r="5.5" fill="#f4f1fb" stroke="#24124d" strokeWidth="1.4" />
                <circle cx="69" cy="85" r="5.5" fill="#f4f1fb" stroke="#24124d" strokeWidth="1.4" />
                <path className="robot-dial" d="M51 85 l3 -3" stroke="#24124d" strokeWidth="1.4" strokeLinecap="round" />
                <path className="robot-dial robot-dial--b" d="M69 85 l-3 -3" stroke="#24124d" strokeWidth="1.4" strokeLinecap="round" />
              </>
            )}
            <rect x="50" y="98" width="20" height="6" rx="3" fill="#6cc0ff" opacity="0.25" />
            <rect x="52" y="99" width="16" height="4" rx="2" fill="url(#rb-visor)" />

            {/* neck */}
            <rect x="52" y="61" width="16" height="9" rx="3.5" fill="url(#rb-rim)" stroke="#0d3f9e" strokeWidth="0.8" />

            {/* head */}
            <g className="robot-head">
              {/* antenna */}
              <line x1="60" y1="16" x2="60" y2="7" stroke="#0d3f9e" strokeWidth="2.5" strokeLinecap="round" />
              <circle className="robot-antenna-glow" cx="60" cy="5" r="7.5" fill="url(#rb-glow)" />
              <circle className="robot-antenna" cx="60" cy="5" r="3.8" fill="url(#rb-ball)" stroke="#05070b" strokeWidth="0.9" />
              <circle cx="58.8" cy="3.8" r="1.1" fill="#fff" opacity="0.85" />

              <circle cx="16.5" cy="40" r="6.8" fill="url(#rb-ball)" stroke="#0d3f9e" strokeWidth="1" />
              <circle cx="103.5" cy="40" r="6.8" fill="url(#rb-ball)" stroke="#0d3f9e" strokeWidth="1" />
              <rect x="17" y="14" width="86" height="52" rx="25" fill="url(#rb-shell)" stroke="#05070b" strokeWidth="1.4" />
              <rect x="17.9" y="14.9" width="84.2" height="50.2" rx="24.2" fill="none" stroke="url(#rb-rim)" strokeWidth="1" opacity="0.5" />
              <path d="M19 39 q41 -15 82 0 v8 q-41 -13 -82 0 z" fill="#6cc0ff" opacity="0.22" />
              <path d="M19 40 q41 -14 82 0 v6 q-41 -12 -82 0 z" fill="url(#rb-visor)" />
              {/* helmet gloss: broad top sheen + a small hard highlight */}
              <path d="M30 20 q30 -7 60 0 q4 2 3 7 q-33 -8 -66 0 q-1 -5 3 -7 z" fill="url(#rb-gloss)" />
              <ellipse cx="34" cy="22.5" rx="6" ry="2.4" fill="#fff" opacity="0.5" transform="rotate(-18 34 22.5)" />
              {/* party hat, tipped to one side so the antenna still shows */}
              {hat && (
                <g>
                  <path d="M68 16.5 L88 -11 L99 24 Z" fill="#ff5d8f" stroke="#c2255c" strokeWidth="1.1" strokeLinejoin="round" />
                  <path d="M74.5 7.5 L92.6 3.5 M79.8 0.2 L90.4 -3.2 M70.5 13.4 L95.6 13.2" stroke="#ffd166" strokeWidth="2.4" strokeLinecap="round" />
                  <path d="M68 16.5 L88 -11 L80 14 Z" fill="#fff" opacity="0.18" />
                  <circle cx="88" cy="-11" r="3.6" fill="#ffd166" stroke="#f59e0b" strokeWidth="0.9" />
                </g>
              )}

              {/* blush (happy / love) */}
              <ellipse className="robot-blush" cx="30" cy="54" rx="5" ry="2.6" fill="#ff7a9a" />
              <ellipse className="robot-blush" cx="90" cy="54" rx="5" ry="2.6" fill="#ff7a9a" />

              {/* goggle eyes */}
              {[43, 77].map((cx) => (
                <g key={cx}>
                  <circle cx={cx} cy="39" r="15.6" fill="#05070b" opacity="0.35" />
                  <circle cx={cx} cy="38" r="15" fill="url(#rb-ball)" stroke="#0d3f9e" strokeWidth="1.5" />
                  <g className="robot-eye" style={{ transformOrigin: `${cx}px 38px` }}>
                    <circle cx={cx} cy="38" r="11" fill="url(#rb-eye)" />
                    <g className="robot-pupil-track" style={pupilStyle}>
                      <g className="robot-pupil" style={{ transformOrigin: `${cx}px 39px` }}>
                        <circle cx={cx} cy="39" r="6.5" fill="url(#rb-pupil)" />
                        <circle cx={cx - 2.4} cy="36.4" r="2" fill="#fff" />
                        <circle cx={cx + 2} cy="41.5" r="0.9" fill="#fff" opacity="0.8" />
                      </g>
                    </g>
                    {/* heart pupils (love) */}
                    <path className="robot-heart-eye" style={{ transformOrigin: `${cx}px 39px` }}
                      d={`M${cx} ${44} l-6 -6 a3.6 3.6 0 0 1 6 -4.2 a3.6 3.6 0 0 1 6 4.2 z`} fill="#ff3d6e" />
                  </g>
                  <path d={`M${cx - 11} 30 a 14 14 0 0 1 10 -6`} stroke="#fff" strokeWidth="1.6" strokeLinecap="round" fill="none" opacity="0.7" />
                </g>
              ))}

              {/* mouths — one shows per mood */}
              <g className="robot-mouth robot-mouth--grille">
                <rect x="52" y="54" width="16" height="6" rx="3" fill="#0d3f9e" />
                <line x1="56" y1="54.5" x2="56" y2="59.5" stroke="#5bb4ff" strokeWidth="1" />
                <line x1="60" y1="54.5" x2="60" y2="59.5" stroke="#5bb4ff" strokeWidth="1" />
                <line x1="64" y1="54.5" x2="64" y2="59.5" stroke="#5bb4ff" strokeWidth="1" />
              </g>
              <path className="robot-mouth robot-mouth--smile" d="M51 54 q9 9 18 0 z" fill="#0d3f9e" stroke="#0d3f9e" strokeWidth="1.5" strokeLinejoin="round" />
              <ellipse className="robot-mouth robot-mouth--o" cx="60" cy="57" rx="4" ry="5" fill="#0d3f9e" />
              <path className="robot-mouth robot-mouth--hmm" d="M53 57 q4 -3 7 0 t7 0" stroke="#0d3f9e" strokeWidth="2.2" fill="none" strokeLinecap="round" />
            </g>
          </g>

          {/* arms — drawn last so they sit in front of body and head */}
          <g className="robot-arm-right">
            {/* a request file in hand while something is waiting for approval */}
            {carrying && (
              <g transform="rotate(12 106 100)">
                <rect x="97" y="88" width="19" height="24" rx="2.5" fill="#ffffff" stroke="#0d3f9e" strokeWidth="1.2" />
                <path d="M110 88 v6 h6" fill="#dbeafe" stroke="#0d3f9e" strokeWidth="1" strokeLinejoin="round" />
                <path d="M101 98 h11 M101 102.5 h11 M101 107 h7" stroke="#2f8cf5" strokeWidth="1.5" strokeLinecap="round" />
              </g>
            )}
            <line x1="89" y1="80" x2="101" y2="94" stroke="#1b1f28" strokeWidth="9" strokeLinecap="round" />
            <line x1="88.5" y1="78.5" x2="99" y2="91" stroke="#5a6478" strokeWidth="2" strokeLinecap="round" opacity="0.7" />
            <circle cx="103" cy="98" r="6.8" fill="url(#rb-ball)" stroke="#0d3f9e" strokeWidth="1" />
          </g>
          {/* Spider-Man pose: arm up beside the head, two-finger gesture, web bursting from the hand */}
          <g className="robot-arm-web">
            <line x1="31" y1="80" x2="6" y2="68" stroke="#1b1f28" strokeWidth="9" strokeLinecap="round" />
            <line x1="6" y1="68" x2="-1" y2="34" stroke="#1b1f28" strokeWidth="9" strokeLinecap="round" />
            <rect x="-5.8" y="10" width="3.8" height="11" rx="1.9" transform="rotate(-20 -3.9 16)" fill="url(#rb-green)" stroke="#0d3f9e" strokeWidth="0.9" />
            <rect x="2.2" y="10" width="3.8" height="11" rx="1.9" transform="rotate(20 4.1 16)" fill="url(#rb-green)" stroke="#0d3f9e" strokeWidth="0.9" />
            <circle cx="-1" cy="27" r="8" fill="url(#rb-green)" stroke="#0d3f9e" strokeWidth="1.2" />
            <g className="robot-web-burst" strokeLinecap="round" fill="none">
              <path d="M-1 6 l0 -9 M-9 8 l-7 -6 M7 8 l7 -6" stroke="#ffffff" strokeWidth="3.4" opacity="0.8" />
              <path d="M-1 6 l0 -9 M-9 8 l-7 -6 M7 8 l7 -6" stroke="#2f8cf5" strokeWidth="2" />
            </g>
          </g>
          <g className="robot-arm-left">
            {/* upper arm, out from the shoulder */}
            <line x1="31" y1="80" x2="13" y2="76" stroke="#1b1f28" strokeWidth="9" strokeLinecap="round" />
            {/* forearm + hand, waving from the elbow */}
            <g className="robot-wave">
              <line x1="13" y1="76" x2="5" y2="58" stroke="#1b1f28" strokeWidth="9" strokeLinecap="round" />
              <circle cx="3" cy="52" r="7.5" fill="url(#rb-green)" stroke="#0d3f9e" strokeWidth="1.2" />
              <rect x="-4.5" y="41" width="4" height="8" rx="2" fill="url(#rb-green)" stroke="#0d3f9e" strokeWidth="0.8" transform="rotate(-20 -2.5 45)" />
              <rect x="1" y="39" width="4" height="9" rx="2" fill="url(#rb-green)" stroke="#0d3f9e" strokeWidth="0.8" />
              <rect x="6.5" y="41" width="4" height="8" rx="2" fill="url(#rb-green)" stroke="#0d3f9e" strokeWidth="0.8" transform="rotate(20 8.5 45)" />
            </g>
          </g>
        </g>
      </g>

    </svg>
  );
}
