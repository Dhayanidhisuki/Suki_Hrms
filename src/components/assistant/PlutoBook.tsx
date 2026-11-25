/**
 * The open book Pluto holds while the chat is open. Two pages of text with a
 * leaf that keeps turning — slowly while Pluto waits, quickly while it looks
 * something up or reads an answer (speeds are in pluto.css).
 */

const LINES = [0, 1, 2, 3];

/** In front of the ball, at its foot. Inline so the book can never fall out of place on a stale stylesheet. */
const PLACE = { position: 'absolute', zIndex: 1, bottom: -2, left: '50%', width: '84%', transform: 'translateX(-50%)' } as const;

export default function PlutoBook({ busy }: { busy: boolean }) {
  return (
    <svg viewBox="0 0 120 66" className={`pluto-book${busy ? ' pluto-book--busy' : ''}`} aria-hidden="true" style={PLACE}>
      {/* cover */}
      <path d="M60 15 C46 5 22 5 8 11 L3 55 C21 50 45 51 60 62 C75 51 99 50 117 55 L112 11 C98 5 74 5 60 15Z" fill="#1d4f9e" />
      {/* page block */}
      <path d="M60 15 C46 6 24 6 11 11 L7 51 C24 46 46 48 60 58Z" fill="#fffdf6" />
      <path d="M60 15 C74 6 96 6 109 11 L113 51 C96 46 74 48 60 58Z" fill="#fffdf6" />
      <path d="M60 15 C56 12 52 10.5 48 9.5 L47 49.5 C52 51.5 56 54.5 60 58Z" fill="#e9e2cf" />
      <path d="M60 15 C64 12 68 10.5 72 9.5 L73 49.5 C68 51.5 64 54.5 60 58Z" fill="#e9e2cf" />
      {LINES.map((n) => (
        <g key={n} fill="none" stroke="#9aa9c2" strokeWidth="2" strokeLinecap="round">
          <path d={`M${17 - n * 0.6} ${17 + n * 8} Q32 ${14.5 + n * 8} ${46} ${18.5 + n * 8}`} />
          <path d={`M74 ${18.5 + n * 8} Q88 ${14.5 + n * 8} ${n === 3 ? 96 : 103 + n * 0.6} ${(n === 3 ? 16 : 17) + n * 8}`} />
        </g>
      ))}
      {/* the turning leaf, hinged on the spine */}
      <g className="pluto-book__leaf">
        <path d="M60 15 C74 6 96 6 109 11 L113 51 C96 46 74 48 60 58Z" fill="#fff" stroke="#d8cfb8" strokeWidth="0.8" />
        {LINES.map((n) => (
          <path key={n} d={`M74 ${18.5 + n * 8} Q88 ${14.5 + n * 8} 103 ${17 + n * 8}`} fill="none" stroke="#9aa9c2" strokeWidth="2" strokeLinecap="round" />
        ))}
      </g>
      {/* hands on the two covers */}
      <g fill="#f4f7fb" stroke="#b9c6da" strokeWidth="1.2">
        <ellipse cx="7" cy="39" rx="6.5" ry="8.5" />
        <ellipse cx="113" cy="39" rx="6.5" ry="8.5" />
      </g>
    </svg>
  );
}
