/**
 * Animated HR scene for the login brand panel: a presenter at a dashboard
 * board, a colleague with a tablet, someone working at a desk, and three
 * floating cards (attendance, leave approval, payslip). Pure SVG + CSS so it
 * stays sharp at any size and needs no assets; all motion stops under
 * prefers-reduced-motion.
 */

const NAVY = '#0b2a55';
const BLUE = '#1d6fbf';
const SKY = '#3b92f0';
const CYAN = '#22d3ee';
const TEAL = '#0891b2';
const INDIGO = '#4f46e5';
const GREEN = '#10b981';
const INK = '#1f2a37';
const LINE = '#dbe7f6';
const SKIN_1 = '#f2c4a0';
const SKIN_2 = '#c98e6b';
const SKIN_3 = '#8d5a3b';

export function HrIllustration({ className, dark = false }: { className?: string; /** Drawn for a dark navy surface. */ dark?: boolean }) {
  // On navy the dark suit, trousers, hair and device frames would vanish, so they lift a few steps.
  const suit = dark ? '#2f7df0' : NAVY;
  const leg = dark ? '#a9bbd9' : INK;
  const shoe = dark ? '#e2e8f0' : NAVY;
  const hair = dark ? '#51627f' : INK;
  const brown = dark ? '#8a5632' : '#3b2416';
  const frame = dark ? '#51607a' : INK;
  const cast = dark ? '#000814' : NAVY;
  const castOp = dark ? 0.45 : 0.12;
  return (
    <svg viewBox="0 0 580 390" className={className} role="img" aria-label="An HR team working with attendance, approvals and payroll">
      <defs>
        <radialGradient id="hr-blob" cx="50%" cy="45%" r="55%">
          <stop offset="0%" stopColor={dark ? '#2f7df0' : '#ffffff'} stopOpacity={dark ? 0.42 : 0.95} />
          <stop offset="100%" stopColor={dark ? '#2f7df0' : '#ffffff'} stopOpacity="0" />
        </radialGradient>
        <linearGradient id="hr-head" x1="0" x2="1">
          <stop offset="0%" stopColor={SKY} />
          <stop offset="100%" stopColor={BLUE} />
        </linearGradient>
        <filter id="hr-shadow" x="-20%" y="-20%" width="140%" height="160%">
          <feDropShadow dx="0" dy="8" stdDeviation="9" floodColor={dark ? '#000814' : '#0c4ea3'} floodOpacity={dark ? 0.5 : 0.16} />
        </filter>
      </defs>

      {/* Backdrop glow + floor */}
      <circle cx="290" cy="195" r="185" fill="url(#hr-blob)" />
      <ellipse cx="290" cy="364" rx="265" ry="16" fill={dark ? CYAN : BLUE} opacity={dark ? 0.16 : 0.08} />

      {/* Gears */}
      <g className="hr-gear">
        <circle cx="440" cy="46" r="17" fill="none" stroke={SKY} strokeWidth="8" strokeDasharray="6 4.7" opacity="0.55" />
        <circle cx="440" cy="46" r="11" fill={SKY} opacity="0.55" />
        <circle cx="440" cy="46" r="4" fill="#fff" />
      </g>
      <g className="hr-gear hr-gear-rev">
        <circle cx="467" cy="72" r="10" fill="none" stroke={CYAN} strokeWidth="6" strokeDasharray="4 3.85" opacity="0.6" />
        <circle cx="467" cy="72" r="6" fill={CYAN} opacity="0.6" />
        <circle cx="467" cy="72" r="2.5" fill="#fff" />
      </g>

      {/* Dashboard board */}
      <line x1="232" y1="236" x2="216" y2="352" stroke="#9fb6d3" strokeWidth="5" strokeLinecap="round" />
      <line x1="318" y1="236" x2="334" y2="352" stroke="#9fb6d3" strokeWidth="5" strokeLinecap="round" />
      <g filter="url(#hr-shadow)">
        <rect x="150" y="48" width="250" height="192" rx="14" fill="#fff" stroke={LINE} />
      </g>
      <path d="M164 48h222a14 14 0 0 1 14 14v12H150V62a14 14 0 0 1 14-14z" fill="url(#hr-head)" />
      <circle cx="166" cy="61" r="3" fill="#fff" opacity="0.8" />
      <circle cx="176" cy="61" r="3" fill="#fff" opacity="0.6" />
      <circle cx="186" cy="61" r="3" fill="#fff" opacity="0.4" />
      <rect x="320" y="58" width="66" height="6" rx="3" fill="#fff" opacity="0.5" />

      {/* KPI tiles */}
      <rect x="164" y="88" width="76" height="40" rx="8" fill="#eef5ff" />
      <rect x="172" y="97" width="30" height="5" rx="2.5" fill="#9fb6d3" />
      <rect x="172" y="108" width="48" height="10" rx="3" fill={BLUE} />
      <rect x="248" y="88" width="64" height="40" rx="8" fill="#ecfeff" />
      <rect x="256" y="97" width="26" height="5" rx="2.5" fill="#9fb6d3" />
      <rect x="256" y="108" width="38" height="10" rx="3" fill={TEAL} />
      <g transform="translate(320 88)">
        <rect width="66" height="40" rx="8" fill="#f5f3ff" />
        {[0, 1, 2].map((i) => (
          <circle key={i} cx={14 + i * 14} cy="20" r="8" fill={[SKIN_1, SKIN_2, SKIN_3][i]} stroke="#fff" strokeWidth="2" />
        ))}
        <text x="52" y="24" fontSize="10" fontWeight="700" fill={INDIGO}>+9</text>
      </g>

      {/* Line chart */}
      <rect x="164" y="138" width="76" height="88" rx="8" fill="#f8fbff" />
      <polyline
        className="hr-line"
        points="170,214 182,198 194,204 206,180 218,186 232,160"
        fill="none"
        stroke={CYAN}
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle className="hr-dot" cx="232" cy="160" r="4" fill={CYAN} stroke="#fff" strokeWidth="2" />

      {/* Bar chart */}
      <rect x="248" y="138" width="138" height="88" rx="8" fill="#f8fbff" />
      {[
        { x: 258, h: 44, c: SKY, d: '0s' },
        { x: 282, h: 66, c: BLUE, d: '0.3s' },
        { x: 306, h: 52, c: SKY, d: '0.6s' },
        { x: 330, h: 76, c: BLUE, d: '0.9s' },
        { x: 354, h: 60, c: CYAN, d: '1.2s' },
      ].map((b) => (
        <rect key={b.x} className="hr-bar" style={{ animationDelay: b.d }} x={b.x} y={218 - b.h} width="16" height={b.h} rx="4" fill={b.c} />
      ))}

      {/* Presenter (left), pointing at the board */}
      <ellipse cx="114" cy="360" rx="26" ry="4" fill={cast} opacity={castOp} />
      <rect x="101" y="286" width="10" height="72" rx="5" fill={leg} />
      <rect x="115" y="286" width="10" height="72" rx="5" fill={leg} />
      <path d="M95 359h18v-5h-14a4 4 0 0 0-4 4z M113 359h18v-1a4 4 0 0 0-4-4h-14z" fill={shoe} />
      <rect x="94" y="204" width="38" height="92" rx="15" fill={suit} />
      <path d="M106 205l7 20 7-20z" fill="#fff" />
      <path d="M111 212l2 14 2-14z" fill={dark ? NAVY : SKY} />
      <line x1="99" y1="218" x2="93" y2="268" stroke={suit} strokeWidth="10" strokeLinecap="round" />
      <circle cx="93" cy="271" r="5" fill={SKIN_1} />
      <g className="hr-point">
        <line x1="127" y1="216" x2="160" y2="176" stroke={suit} strokeWidth="10" strokeLinecap="round" />
        <circle cx="163" cy="172" r="5.5" fill={SKIN_1} />
      </g>
      <rect x="108" y="192" width="10" height="12" rx="4" fill={SKIN_1} />
      <circle cx="113" cy="182" r="16" fill={SKIN_1} />
      <path d="M97 180a16 16 0 0 1 32-2c-6-6-16-7-24-2-3 2-6 3-8 4z" fill={hair} />

      {/* Colleague with tablet (front right of board) */}
      <ellipse cx="420" cy="360" rx="24" ry="4" fill={cast} opacity={castOp} />
      <rect x="409" y="298" width="8" height="58" rx="4" fill={SKIN_2} />
      <rect x="423" y="298" width="8" height="58" rx="4" fill={SKIN_2} />
      <path d="M404 358h16v-4h-12a4 4 0 0 0-4 4z M420 358h16a4 4 0 0 0-4-4h-12z" fill={dark ? shoe : INK} />
      <path d="M405 214h30l12 90h-54z" fill={INDIGO} />
      <rect x="414" y="200" width="12" height="14" rx="4" fill={SKIN_2} />
      <line x1="408" y1="222" x2="402" y2="270" stroke={INDIGO} strokeWidth="9" strokeLinecap="round" />
      <line x1="432" y1="222" x2="440" y2="252" stroke={INDIGO} strokeWidth="9" strokeLinecap="round" />
      <g transform="rotate(-12 446 252)">
        <rect x="436" y="236" width="22" height="30" rx="4" fill={frame} />
        <rect x="439" y="240" width="16" height="20" rx="2" fill={CYAN} opacity="0.85" className="hr-screen" />
      </g>
      <circle cx="442" cy="254" r="4.5" fill={SKIN_2} />
      <path d="M404 196c-2-18 8-30 20-28 12 1 18 12 16 26l-4 26c-2-10-4-20-4-26-6 0-14-2-20-8l-2 30c-4-6-6-12-6-20z" fill={brown} />
      <circle cx="420" cy="190" r="14" fill={SKIN_2} />
      <path d="M406 188c0-10 7-16 15-16s14 6 13 14c-8 0-16-3-20-8-2 4-5 8-8 10z" fill={brown} />

      {/* Desk worker (far right) */}
      <ellipse cx="510" cy="360" rx="62" ry="4" fill={cast} opacity={castOp} />
      <rect x="452" y="266" width="9" height="56" rx="4.5" fill="#94a3b8" />
      <rect x="452" y="318" width="40" height="7" rx="3.5" fill="#94a3b8" />
      <line x1="472" y1="325" x2="472" y2="352" stroke="#94a3b8" strokeWidth="5" />
      <line x1="458" y1="354" x2="486" y2="354" stroke="#94a3b8" strokeWidth="4" strokeLinecap="round" />
      <path d="M470 316h26v38" fill="none" stroke={leg} strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="462" y="266" width="30" height="54" rx="13" fill={TEAL} />
      <rect x="473" y="252" width="10" height="14" rx="4" fill={SKIN_3} />
      <circle cx="478" cy="244" r="13" fill={SKIN_3} />
      <path d="M465 242a13 13 0 0 1 26-1c-5-4-13-5-19-1-2 1-5 2-7 2z" fill={hair} />
      <g className="hr-type">
        <line x1="484" y1="282" x2="510" y2="296" stroke={TEAL} strokeWidth="9" strokeLinecap="round" />
        <circle cx="513" cy="297" r="4.5" fill={SKIN_3} />
      </g>
      {/* Desk + monitor */}
      <rect x="490" y="300" width="88" height="7" rx="3.5" fill="#9fb6d3" />
      <line x1="500" y1="307" x2="500" y2="356" stroke="#9fb6d3" strokeWidth="5" />
      <line x1="568" y1="307" x2="568" y2="356" stroke="#9fb6d3" strokeWidth="5" />
      <rect x="506" y="294" width="34" height="5" rx="2.5" fill="#cbd5e1" />
      <rect x="524" y="250" width="50" height="36" rx="5" fill={frame} />
      <rect x="528" y="254" width="42" height="26" rx="2" fill={SKY} />
      <rect x="532" y="259" width="22" height="3" rx="1.5" fill="#fff" opacity="0.8" />
      <rect x="532" y="265" width="30" height="3" rx="1.5" fill="#fff" opacity="0.55" />
      <rect x="532" y="271" width="16" height="3" rx="1.5" fill="#fff" opacity="0.55" />
      <rect className="hr-caret" x="550" y="270" width="2" height="5" fill="#fff" />
      <rect x="546" y="286" width="6" height="10" fill={frame} />

      {/* Floating cards */}
      <g className="hr-float">
        <FloatCard x={4} y={92} w={142} title="Checked in" sub="09:02 AM · On time" color={CYAN}>
          <circle cx="0" cy="0" r="6.5" fill="none" stroke="#fff" strokeWidth="1.8" />
          <path d="M0 -3.5V0l2.5 1.8" fill="none" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" />
        </FloatCard>
      </g>
      <g className="hr-float" style={{ animationDelay: '-1.7s' }}>
        <FloatCard x={414} y={100} w={162} title="Leave approved" sub="3 days · Annual leave" color={GREEN}>
          <path className="hr-tick" d="M-4 0l3 3 5-6" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </FloatCard>
      </g>
      <g className="hr-float" style={{ animationDelay: '-3.2s' }}>
        <FloatCard x={196} y={296} w={154} title="Payslip ready" sub="October · Net pay" color={INDIGO}>
          <rect x="-5" y="-6" width="10" height="12" rx="1.5" fill="none" stroke="#fff" strokeWidth="1.8" />
          <path d="M-2.5 -2h5M-2.5 1h5" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" />
        </FloatCard>
      </g>

      <style>{`
        @keyframes hr-float { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-8px); } }
        @keyframes hr-bar { from { transform: scaleY(0.55); } to { transform: scaleY(1); } }
        @keyframes hr-spin { to { transform: rotate(360deg); } }
        @keyframes hr-point { from { transform: rotate(-7deg); } to { transform: rotate(5deg); } }
        @keyframes hr-type { 0%, 100% { transform: translate(0, 0); } 50% { transform: translate(-1.5px, 1.5px); } }
        @keyframes hr-draw { 0% { stroke-dashoffset: 120; } 55%, 85% { stroke-dashoffset: 0; } 100% { stroke-dashoffset: 0; opacity: 0; } }
        @keyframes hr-blink { 0%, 49% { opacity: 1; } 50%, 100% { opacity: 0; } }
        @keyframes hr-glow { 0%, 100% { opacity: 0.85; } 50% { opacity: 0.5; } }
        @keyframes hr-pop { 0%, 70%, 100% { transform: scale(1); } 80% { transform: scale(1.25); } }
        .hr-float { animation: hr-float 5s ease-in-out infinite; }
        .hr-bar { transform-box: fill-box; transform-origin: bottom; animation: hr-bar 1.8s ease-in-out infinite alternate; }
        .hr-gear { transform-box: fill-box; transform-origin: center; animation: hr-spin 10s linear infinite; }
        .hr-gear-rev { animation-direction: reverse; animation-duration: 6s; }
        .hr-point { transform-origin: 127px 216px; animation: hr-point 1.6s ease-in-out infinite alternate; }
        .hr-type { animation: hr-type 0.45s ease-in-out infinite; }
        .hr-line { stroke-dasharray: 120; animation: hr-draw 4.5s ease-in-out infinite; }
        .hr-caret { animation: hr-blink 1s step-end infinite; }
        .hr-screen { animation: hr-glow 2.6s ease-in-out infinite; }
        .hr-tick { transform-box: fill-box; transform-origin: center; animation: hr-pop 2.8s ease-in-out infinite; }
        @media (prefers-reduced-motion: reduce) {
          .hr-float, .hr-bar, .hr-gear, .hr-point, .hr-type, .hr-line, .hr-caret, .hr-screen, .hr-tick { animation: none; }
        }
      `}</style>
    </svg>
  );
}

/** White chip with a colored icon disc; `children` draws the icon centred on (0,0). */
function FloatCard({ x, y, w, title, sub, color, children }: {
  x: number; y: number; w: number; title: string; sub: string; color: string; children: React.ReactNode;
}) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect width={w} height="48" rx="12" fill="#fff" stroke={LINE} filter="url(#hr-shadow)" />
      <circle cx="24" cy="24" r="14" fill={color} />
      <g transform="translate(24 24)">{children}</g>
      <text x="46" y="21" fontSize="12" fontWeight="700" fill={INK}>{title}</text>
      <text x="46" y="35" fontSize="10" fill="#6b7280">{sub}</text>
    </g>
  );
}
