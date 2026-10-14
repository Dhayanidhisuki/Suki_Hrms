'use client';

/**
 * Pluto, the assistant mascot — a glossy black toy robot with electric-blue
 * trim and big goggle eyes that lives on the chat launcher.
 *
 * Always: bobs, blinks, and its eyes follow the cursor.
 * Every few seconds it plays a short reaction — wave, hop, heart-eyes,
 * surprised, thinking, happy, dance — and on hover it gets excited.
 * Pure SVG + CSS (globals.css `.robot-*`); all motion stops under
 * prefers-reduced-motion.
 */

import { useEffect, useRef, useState } from 'react';

type Mood = 'idle' | 'wave' | 'jump' | 'love' | 'surprised' | 'think' | 'happy' | 'dance' | 'webshot';
const REACTIONS: Mood[] = ['wave', 'jump', 'love', 'surprised', 'think', 'happy', 'dance'];
const REACTION_MS = 2600;
const GAP_MS = 4200;

export default function AssistantRobot({ className, excited, forceMood }: { className?: string; excited?: boolean; /** Hold one pose instead of cycling (the entrance holds the web-shooting pose). */ forceMood?: Mood }) {
  const [mood, setMood] = useState<Mood>('wave');
  const [look, setLook] = useState<{ x: number; y: number } | null>(null);
  const ref = useRef<SVGSVGElement>(null);

  // Reaction loop — idle between reactions, never the same one twice in a row.
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { setMood('idle'); return; }
    let last: Mood = 'wave';
    let t: ReturnType<typeof setTimeout>;
    const next = () => {
      setMood('idle');
      t = setTimeout(() => {
        const pool = REACTIONS.filter((m) => m !== last);
        last = pool[Math.floor(Math.random() * pool.length)];
        setMood(last);
        t = setTimeout(next, REACTION_MS);
      }, GAP_MS);
    };
    t = setTimeout(next, REACTION_MS);
    return () => clearTimeout(t);
  }, []);

  // Eyes follow the cursor; fall back to the idle glance after 2.5s still.
  useEffect(() => {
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
  }, []);

  const active = forceMood ?? (excited ? 'excited' : mood);
  const pupilStyle = look ? { transform: `translate(${look.x}px, ${look.y}px)` } : undefined;

  return (
    <svg
      ref={ref}
      viewBox="-16 -14 152 156"
      className={`${className ?? ''} robot robot--${active}${look ? ' robot--tracking' : ''}`}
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
      </defs>

      {/* ground shadow — shrinks as the robot rises */}
      <ellipse className="robot-shadow" cx="60" cy="134" rx="30" ry="5" fill="#0f172a" opacity="0.18" />

      <g className="robot-bob">
        <g className="robot-hop">
          {/* legs + feet */}
          <g className="robot-legs">
            <rect x="42" y="104" width="10" height="16" rx="4" fill="url(#rb-green)" />
            <rect x="68" y="104" width="10" height="16" rx="4" fill="url(#rb-green)" />
            <path d="M34 125 q0 -8 12 -8 h8 q6 0 6 8 z" fill="url(#rb-green)" stroke="#0d3f9e" strokeWidth="1.2" />
            <path d="M60 125 q0 -8 6 -8 h8 q12 0 12 8 z" fill="url(#rb-green)" stroke="#0d3f9e" strokeWidth="1.2" />
          </g>

          <g className="robot-sway">
            {/* body */}
            <rect x="30" y="68" width="60" height="40" rx="12" fill="url(#rb-orange)" stroke="#05070b" strokeWidth="1.2" />
            <rect x="40" y="74" width="40" height="22" rx="6" fill="#0e1c3a" stroke="#2f8cf5" strokeWidth="1.6" />
            <circle cx="51" cy="85" r="5.5" fill="#f4f1fb" stroke="#24124d" strokeWidth="1.4" />
            <circle cx="69" cy="85" r="5.5" fill="#f4f1fb" stroke="#24124d" strokeWidth="1.4" />
            <path className="robot-dial" d="M51 85 l3 -3" stroke="#24124d" strokeWidth="1.4" strokeLinecap="round" />
            <path className="robot-dial robot-dial--b" d="M69 85 l-3 -3" stroke="#24124d" strokeWidth="1.4" strokeLinecap="round" />
            <rect x="52" y="99" width="16" height="4" rx="2" fill="#2f8cf5" opacity="0.7" />

            {/* neck */}
            <rect x="53" y="62" width="14" height="8" rx="3" fill="#0d3f9e" />

            {/* head */}
            <g className="robot-head">
              {/* antenna */}
              <line x1="60" y1="16" x2="60" y2="7" stroke="#0d3f9e" strokeWidth="2.5" strokeLinecap="round" />
              <circle className="robot-antenna-glow" cx="60" cy="5" r="7.5" fill="url(#rb-glow)" />
              <circle className="robot-antenna" cx="60" cy="5" r="3.4" fill="#3aa0ff" stroke="#05070b" strokeWidth="1" />

              <rect x="18" y="15" width="84" height="50" rx="22" fill="url(#rb-orange)" stroke="#05070b" strokeWidth="1.4" />
              <path d="M20 40 q40 -14 80 0 v6 q-40 -12 -80 0 z" fill="#2f8cf5" opacity="0.9" />
              <circle cx="17" cy="40" r="6" fill="url(#rb-green)" stroke="#0d3f9e" strokeWidth="1" />
              <circle cx="103" cy="40" r="6" fill="url(#rb-green)" stroke="#0d3f9e" strokeWidth="1" />

              {/* blush (happy / love) */}
              <ellipse className="robot-blush" cx="30" cy="54" rx="5" ry="2.6" fill="#ff7a9a" />
              <ellipse className="robot-blush" cx="90" cy="54" rx="5" ry="2.6" fill="#ff7a9a" />

              {/* goggle eyes */}
              {[43, 77].map((cx) => (
                <g key={cx}>
                  <circle cx={cx} cy="38" r="15" fill="#2f8cf5" stroke="#0d3f9e" strokeWidth="1.5" />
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
            <line x1="89" y1="80" x2="101" y2="94" stroke="#1b1f28" strokeWidth="9" strokeLinecap="round" />
            <circle cx="103" cy="98" r="6.5" fill="url(#rb-green)" stroke="#0d3f9e" strokeWidth="1" />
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

      {/* reaction emojis — big, floating up beside the robot, one set per mood */}
      <g className="robot-emo robot-emo--love">
        <text className="robot-float robot-float--a" x="-34" y="30" fontSize="44">💖</text>
        <text className="robot-float robot-float--b" x="-10" y="-4" fontSize="36">💕</text>
        <text className="robot-float robot-float--c" x="16" y="-20" fontSize="40">❤️</text>
        <text className="robot-float robot-float--d" x="-44" y="4" fontSize="30">💗</text>
      </g>
      <g className="robot-emo robot-emo--dance">
        <text className="robot-float robot-float--a" x="-34" y="30" fontSize="42">🎵</text>
        <text className="robot-float robot-float--b" x="-8" y="-6" fontSize="38">🎶</text>
        <text className="robot-float robot-float--c" x="16" y="-20" fontSize="36">✨</text>
        <text className="robot-float robot-float--d" x="-46" y="2" fontSize="32">🎧</text>
      </g>
      <g className="robot-emo robot-emo--happy">
        <text className="robot-float robot-float--a" x="-34" y="30" fontSize="44">😊</text>
        <text className="robot-float robot-float--b" x="-8" y="-6" fontSize="38">⭐</text>
        <text className="robot-float robot-float--c" x="16" y="-20" fontSize="34">✨</text>
        <text className="robot-float robot-float--d" x="-46" y="4" fontSize="30">👍</text>
      </g>
      <g className="robot-emo robot-emo--wave">
        <text className="robot-float robot-float--a" x="-36" y="24" fontSize="48">👋</text>
        <text className="robot-float robot-float--b" x="-8" y="-10" fontSize="36">✨</text>
        <text className="robot-float robot-float--c" x="-48" y="-2" fontSize="32">🤖</text>
      </g>
      <g className="robot-emo robot-emo--jump">
        <text className="robot-float robot-float--a" x="-34" y="30" fontSize="44">🎉</text>
        <text className="robot-float robot-float--b" x="-8" y="-8" fontSize="38">⭐</text>
        <text className="robot-float robot-float--c" x="16" y="-22" fontSize="36">🚀</text>
      </g>
      <g className="robot-emo robot-emo--surprised">
        <text className="robot-float robot-float--a" x="-30" y="26" fontSize="52">❗</text>
        <text className="robot-float robot-float--b" x="-6" y="-8" fontSize="38">😮</text>
        <text className="robot-float robot-float--c" x="-48" y="2" fontSize="30">⚡</text>
      </g>
      <g className="robot-emo robot-emo--webshot">
        <text className="robot-float robot-float--a" x="-46" y="14" fontSize="40">🕸️</text>
        <text className="robot-float robot-float--b" x="-6" y="-16" fontSize="34">⚡</text>
        <text className="robot-float robot-float--c" x="22" y="-6" fontSize="30">✨</text>
      </g>
      <g className="robot-emo robot-emo--think">
        <text className="robot-float robot-float--a" x="-34" y="28" fontSize="46">💭</text>
        <text className="robot-float robot-float--b" x="-6" y="-8" fontSize="42">❓</text>
        <text className="robot-float robot-float--c" x="18" y="-22" fontSize="32">💡</text>
      </g>
    </svg>
  );
}
