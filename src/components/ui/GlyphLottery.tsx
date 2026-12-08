/**
 * GlyphLottery — letters spin like slot-machine reels and lock into a
 * headline one after another, left to right, with a small overshoot, a
 * motion blur while spinning and an accent flash as each one lands. Our own
 * build of the effect (the React Bits Pro "Glyph Lottery" idea, 2026-12-08);
 * CSS animations only, no library.
 *
 *   <GlyphLottery text="Salary credited" loop interval={6} />
 *
 * Capitals spin through capitals, lowercase through lowercase, digits through
 * digits; spaces and symbols (₹ etc.) don't spin. Screen readers get the
 * plain text; reduced-motion users see it without spinning. Click re-spins.
 */
'use client';

import { useCallback, useEffect, useState, type CSSProperties, type ElementType } from 'react';
import { useReducedMotion } from './useReducedMotion';

const SETS = {
  upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  lower: 'abcdefghijklmnopqrstuvwxyz',
  digit: '0123456789',
};

function setFor(ch: string): string | null {
  if (/[A-Z]/.test(ch)) return SETS.upper;
  if (/[a-z]/.test(ch)) return SETS.lower;
  if (/[0-9]/.test(ch)) return SETS.digit;
  return null;
}

export interface GlyphLotteryProps {
  text: string;
  as?: ElementType;
  color?: string;
  /** Colour each letter flashes as it locks in. */
  accentColor?: string;
  /** Glyphs per second while spinning. */
  spinSpeed?: number;
  /** Seconds before the first reel stops. */
  duration?: number;
  /** Seconds between one reel stopping and the next. */
  stagger?: number;
  /** Overshoot when a reel lands, 0–1. */
  bounce?: number;
  /** Motion blur while spinning, 0–1. */
  blur?: number;
  /** Line height of each reel window (unitless). */
  lineHeight?: number;
  /** Re-spin every `interval` seconds. */
  loop?: boolean;
  interval?: number;
  /** Seconds to wait before the first spin. */
  delay?: number;
  clickToSpin?: boolean;
  className?: string;
  style?: CSSProperties;
}

export default function GlyphLottery({
  text,
  as: Tag = 'span',
  color,
  accentColor = '#22d3ee',
  spinSpeed = 22,
  duration = 0.5,
  stagger = 0.06,
  bounce = 0.45,
  blur = 0.6,
  lineHeight = 1.15,
  loop = false,
  interval = 4,
  delay = 0.3,
  clickToSpin = true,
  className,
  style,
}: GlyphLotteryProps) {
  // 0 = not spun yet (plain text, also the server render — no random glyphs
  // before hydration). Each new value re-mounts the reels and spins them.
  const [run, setRun] = useState(0);
  const still = useReducedMotion();

  const spin = useCallback(() => setRun((r) => r + 1), []);

  useEffect(() => {
    if (still) return;
    const first = setTimeout(spin, delay * 1000);
    const every = loop ? setInterval(() => { if (!document.hidden) spin(); }, interval * 1000) : null;
    return () => {
      clearTimeout(first);
      if (every) clearInterval(every);
    };
  }, [spin, loop, interval, delay, still]);

  const lh = `${lineHeight}em`;
  const ease = `cubic-bezier(.22,.9,.3,${(1 + bounce * 0.6).toFixed(2)})`;

  return (
    <Tag
      className={className}
      style={{ ...style, color, lineHeight }}
      aria-label={text}
      onClick={clickToSpin && !still ? spin : undefined}
    >
      {run === 0 || still ? (
        <span aria-hidden>{text}</span>
      ) : (
        <span aria-hidden className="glyph-lottery" key={run}>
          {Array.from(text).map((ch, i) => {
            const set = setFor(ch);
            if (!set) return <span key={i} style={{ whiteSpace: 'pre' }}>{ch}</span>;
            const secs = duration + i * stagger;
            const n = Math.max(6, Math.round(spinSpeed * secs));
            const strip = Array.from({ length: n }, () => set[Math.floor(Math.random() * set.length)]);
            strip.push(ch);
            return (
              <span key={i} className="glyph-lottery-reel" style={{ height: lh }}>
                {/* sizer: the reel is exactly as wide as its final letter */}
                <span style={{ visibility: 'hidden' }}>{ch}</span>
                <span
                  className="glyph-lottery-strip"
                  style={{
                    '--gl-end': `calc(${-n} * ${lh})`,
                    '--gl-blur': `${(blur * 2.5).toFixed(2)}px`,
                    animationDuration: `${secs}s`,
                    animationTimingFunction: ease,
                  } as CSSProperties}
                >
                  {strip.map((g, k) => (
                    <span
                      key={k}
                      className={k === n ? 'glyph-lottery-final' : undefined}
                      style={{
                        height: lh,
                        ...(k === n ? { '--gl-accent': accentColor, animationDelay: `${secs * 0.92}s` } as CSSProperties : null),
                      }}
                    >
                      {g}
                    </span>
                  ))}
                </span>
              </span>
            );
          })}
        </span>
      )}
      <style>{`
        .glyph-lottery { white-space: pre; }
        .glyph-lottery-reel {
          position: relative; display: inline-block; vertical-align: top;
          clip-path: inset(0 -0.3em);
        }
        .glyph-lottery-strip {
          position: absolute; left: 50%; top: 0; display: flex; flex-direction: column; align-items: center;
          transform: translateX(-50%); animation-name: glyph-lottery-spin; animation-fill-mode: both;
        }
        .glyph-lottery-strip > span { display: block; }
        .glyph-lottery-final { animation: glyph-lottery-flash .7s ease-out both; }
        @keyframes glyph-lottery-spin {
          0%   { transform: translate(-50%, 0); filter: blur(var(--gl-blur)); }
          80%  { filter: blur(var(--gl-blur)); }
          100% { transform: translate(-50%, var(--gl-end)); filter: blur(0); }
        }
        @keyframes glyph-lottery-flash {
          0%   { color: var(--gl-accent); text-shadow: 0 0 .5em var(--gl-accent); }
          100% { color: inherit; text-shadow: none; }
        }
      `}</style>
    </Tag>
  );
}
