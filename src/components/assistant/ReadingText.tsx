'use client';

/**
 * One of Pluto's answers, read out like a line from a book: the whole text is
 * on the page from the start, faint, and each word lights up as it is read.
 * Words are only re-styled, never added, so the bubble does not grow or jump.
 */

import { useEffect, useRef, useState } from 'react';

const WORD_MS = 110;

export default function ReadingText({ text, onDone }: { text: string; onDone: () => void }) {
  // Words and the whitespace between them — joined back they are the text.
  const parts = text.split(/(\s+)/);
  const [at, setAt] = useState(0);
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  });

  useEffect(() => {
    if (at >= parts.length) {
      done.current();
      return;
    }
    // Pause a little longer at the end of a sentence or line.
    const stop = /[.!?]$/.test(parts[at]) ? 2.4 : /[,—:]$/.test(parts[at]) ? 1.6 : 1;
    const timer = setTimeout(() => setAt(at + 2), WORD_MS * stop);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- parts is derived from text
  }, [at, text]);

  return (
    <>
      {parts.map((part, i) => (
        <span key={i} className={i === at ? 'pluto-word pluto-word--now' : i > at ? 'pluto-word pluto-word--next' : 'pluto-word'}>
          {part}
        </span>
      ))}
    </>
  );
}
