/**
 * GhostType — a headline that types itself, then offers the rest as faded
 * "ghost" text (like an editor's autocomplete) with a Tab hint, and accepts
 * it with an accent-colour sweep. Our own build of the effect (the React Bits
 * Pro "Ghost Type" idea, 2026-12-08); no animation library.
 *
 *   <GhostType as="h1" text="Welcome" completion=" back" />
 *
 * Screen readers get the full sentence at once; reduced-motion users see the
 * finished text with no typing. Clicking accepts the suggestion early.
 */
'use client';

import { useEffect, useRef, useState, type CSSProperties, type ElementType } from 'react';
import { useReducedMotion } from './useReducedMotion';

type Phase = 'typing' | 'thinking' | 'ghost' | 'accepting' | 'done';

export interface GhostTypeProps {
  /** Typed first, character by character. */
  text: string;
  /** Offered as ghost text after `text`, then accepted. Start it with a space. */
  completion: string;
  as?: ElementType;
  accentColor?: string;
  /** Opacity of the ghost suggestion. */
  ghostOpacity?: number;
  /** ms per typed character (varied a little so it reads as human). */
  typeSpeed?: number;
  /** ms after typing before the suggestion appears. */
  thinkDelay?: number;
  /** ms the suggestion waits before it is accepted. */
  acceptDelay?: number;
  hintLabel?: string;
  /** ms before the caret is removed once done; 0 keeps it blinking. */
  caretHideAfter?: number;
  className?: string;
  style?: CSSProperties;
}

export default function GhostType({
  text,
  completion,
  as: Tag = 'h2',
  accentColor = '#2090FF',
  ghostOpacity = 0.38,
  typeSpeed = 70,
  thinkDelay = 450,
  acceptDelay = 1100,
  hintLabel = 'Tab',
  caretHideAfter = 2600,
  className,
  style,
}: GhostTypeProps) {
  const [phase, setPhase] = useState<Phase>('typing');
  const [typed, setTyped] = useState(0);
  const [caret, setCaret] = useState(true);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const later = (fn: () => void, ms: number) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(fn, ms);
  };

  // Reduced motion: show the finished line straight away, no caret.
  const still = useReducedMotion();

  useEffect(() => {
    if (still) return;
    if (phase === 'typing') {
      if (typed < text.length) {
        later(() => setTyped((n) => n + 1), typeSpeed * (0.7 + Math.random() * 0.6));
      } else {
        later(() => setPhase('thinking'), 0);
      }
    } else if (phase === 'thinking') {
      later(() => setPhase('ghost'), thinkDelay);
    } else if (phase === 'ghost') {
      later(() => setPhase('accepting'), acceptDelay);
    } else if (phase === 'accepting') {
      later(() => setPhase('done'), 650);
    } else if (phase === 'done' && caretHideAfter > 0) {
      later(() => setCaret(false), caretHideAfter);
    }
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [still, phase, typed, text.length, typeSpeed, thinkDelay, acceptDelay, caretHideAfter]);

  const accept = () => {
    if (phase === 'ghost') setPhase('accepting');
  };

  const shown: Phase = still ? 'done' : phase;
  const showGhost = shown === 'ghost' || shown === 'accepting' || shown === 'done';

  return (
    <Tag className={className} style={style} aria-label={text + completion} onClick={accept}>
      <span aria-hidden className="ghost-type">
        {still ? text : text.slice(0, typed)}
        {showGhost && (
          <span
            className={`ghost-type-completion ghost-type-${shown}`}
            style={{ '--ghost-opacity': ghostOpacity, '--ghost-accent': accentColor } as CSSProperties}
          >
            {completion}
          </span>
        )}
        {caret && !still && <span className={`ghost-type-caret${phase === 'typing' ? '' : ' ghost-type-blink'}`} />}
        {phase === 'ghost' && hintLabel && <kbd className="ghost-type-hint">{hintLabel}</kbd>}
      </span>
      <style>{`
        .ghost-type { white-space: pre; }
        .ghost-type-completion { transition: opacity .35s ease, color .35s ease; }
        .ghost-type-ghost { opacity: var(--ghost-opacity); animation: ghost-type-in .3s ease-out both; cursor: pointer; }
        .ghost-type-accepting {
          opacity: 1;
          background: linear-gradient(90deg, currentColor 0 50%, var(--ghost-accent) 50% 100%) 100% 0 / 200% 100% no-repeat;
          -webkit-background-clip: text; background-clip: text; -webkit-text-fill-color: transparent;
          animation: ghost-type-sweep .6s cubic-bezier(.4,0,.2,1) forwards;
        }
        .ghost-type-done { opacity: 1; }
        .ghost-type-caret {
          display: inline-block; width: .08em; min-width: 2px; height: .95em; margin-left: .06em;
          vertical-align: -0.1em; border-radius: 1px; background: var(--ghost-caret, #2090FF);
        }
        .ghost-type-blink { animation: ghost-type-blink 1s steps(1) infinite; }
        .ghost-type-hint {
          margin-left: .45em; padding: .1em .45em; border-radius: 6px; vertical-align: .2em;
          font: 600 11px/1.4 ui-sans-serif, system-ui, sans-serif; letter-spacing: .02em;
          color: #475569; background: #fff; border: 1px solid #cbd5e1; box-shadow: 0 1px 0 #cbd5e1;
          animation: ghost-type-in .3s ease-out both;
        }
        @keyframes ghost-type-in { from { opacity: 0; transform: translateY(2px); } }
        @keyframes ghost-type-sweep { from { background-position: 100% 0; } to { background-position: 0 0; } }
        @keyframes ghost-type-blink { 50% { opacity: 0; } }
      `}</style>
    </Tag>
  );
}
