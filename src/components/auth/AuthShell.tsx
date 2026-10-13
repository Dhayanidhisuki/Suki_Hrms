/**
 * AuthShell — shared two-panel frame for the sign-in pages
 * (/login, /forgot-password, /reset-password).
 *
 * The moving strip of HRMS dashboard cards, rendered in a white theme, is the
 * full-page background. A
 * near-transparent glass container sits on top: the form on the left, and on the right an
 * inset dark window showing the same moving dashboards. Below 960px the
 * inset window is hidden and the white container holds just the form.
 */

'use client';

const SKY_500 = '#0ea5e9';

export function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <>
      <style>{`
        @keyframes suki-slide {
          0%   { transform: translateY(0); }
          100% { transform: translateY(-50%); }
        }
        @keyframes suki-orb {
          from { transform: translate(0,0) scale(1); }
          to   { transform: translate(38px,28px) scale(1.07); }
        }
        .suki-auth-field:focus-within {
          border-color: #38bdf8 !important;
          background: rgba(255,255,255,0.08) !important;
          box-shadow: 0 0 0 3px rgba(56,189,248,0.22);
        }
        .suki-auth-field input::placeholder { color: rgba(148,163,184,0.7); }
        @media (max-width: 960px) {
          .suki-page  { padding: 0 !important; }
          .suki-scene { grid-template-columns: 1fr !important; border-radius: 0 !important; min-height: 100vh !important; }
          .suki-right { display: none !important; }
        }
        @media (prefers-reduced-motion: reduce) {
          .suki-track { animation: none !important; }
          .suki-orb   { animation: none !important; }
        }
      `}</style>

      {/* page background */}
      <div className="suki-page" style={{
        minHeight:'100vh',
        padding:24,
        display:'flex',alignItems:'center',justifyContent:'center',
        position:'relative',overflow:'hidden',
        background:'linear-gradient(135deg,#0b1f3a 0%,#0369a1 38%,#38bdf8 72%,#bae6fd 100%)',
      }}>
        {/* ambient orbs on the page */}
        <div className="suki-orb" style={{
          position:'absolute',width:640,height:640,borderRadius:'50%',
          background:'radial-gradient(circle,rgba(255,255,255,.35) 0%,transparent 70%)',
          filter:'blur(70px)',top:-160,right:-120,pointerEvents:'none',
          animation:'suki-orb 13s ease-in-out infinite alternate',
        }}/>
        <div className="suki-orb" style={{
          position:'absolute',width:520,height:520,borderRadius:'50%',
          background:'radial-gradient(circle,rgba(3,105,161,.55) 0%,transparent 70%)',
          filter:'blur(70px)',bottom:-180,left:-100,pointerEvents:'none',
          animation:'suki-orb 17s ease-in-out infinite alternate-reverse',
        }}/>

        {/* ── single container holding both panels ── */}
        <div className="suki-scene" style={{
          position:'relative',zIndex:1,
          width:'100%',maxWidth:1280,
          minHeight:'min(760px, calc(100vh - 48px))',
          borderRadius:24,overflow:'hidden',
          background:'linear-gradient(135deg,#040d1a 0%,#061629 42%,#042040 100%)',
          boxShadow:'0 40px 100px -30px rgba(2,12,27,0.7), 0 0 0 1px rgba(255,255,255,0.18)',
          display:'grid',
          gridTemplateColumns:'1fr minmax(400px,42%)',
        }}>
          {/* ── left panel: moving dashboards ── */}
          <div className="suki-right" style={{ position:'relative',overflow:'hidden' }}>
            <DashboardTrack />
            <div style={{
              position:'absolute',inset:0,pointerEvents:'none',zIndex:1,
              background:`
                linear-gradient(to bottom, #040d1a 0%, transparent 18%, transparent 82%, #040d1a 100%),
                linear-gradient(to right, rgba(4,13,26,.55) 0%, transparent 18%, transparent 82%, rgba(4,13,26,.55) 100%)
              `,
            }}/>
            <div style={{ position:'absolute',left:36,bottom:32,zIndex:2,maxWidth:360 }}>
              <div style={{ fontSize:10,fontWeight:700,letterSpacing:'.12em',textTransform:'uppercase',color:SKY_500,marginBottom:6 }}>
                Suki HRMS
              </div>
              <div style={{ fontFamily:'var(--font-display,"Inter",sans-serif)',fontSize:20,fontWeight:700,color:'#f0f9ff',lineHeight:1.25 }}>
                Payroll, attendance, leave and self-service in one workspace.
              </div>
            </div>
          </div>

          {/* ── right panel: white form ── */}
          <div className="suki-left" style={{
            position:'relative',zIndex:10,
            background:'#ffffff',
            display:'flex',alignItems:'center',justifyContent:'center',
            padding:'40px 32px',
          }}>
            <div style={{ width:'100%',maxWidth:380 }}>
              {children}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

/* ── Animated dashboard background ── */
function DashboardTrack({ dim = false }: { dim?: boolean }) {
  if (dim) {
    // Page background: three columns across the width, each at its own pace.
    return (
      <div style={{
        position:'absolute',inset:0,display:'flex',justifyContent:'space-around',zIndex:0,pointerEvents:'none',
        // White-theme rendering of the same cards: invert lifts navy to white, hue-rotate restores the accents.
        filter:'invert(1) hue-rotate(180deg) saturate(0.9)',
        opacity:0.9,
      }}>
        <TrackColumn seconds={95} offset={-120}/>
        <TrackColumn seconds={80} offset={-420}/>
        <TrackColumn seconds={105} offset={-260}/>
      </div>
    );
  }
  return (
    <div style={{ position:'absolute',left:'50%',top:0,marginLeft:-250,width:500,zIndex:0 }}>
      <TrackColumn seconds={60} offset={-40}/>
    </div>
  );
}

function TrackColumn({ seconds, offset = 0 }: { seconds: number; offset?: number }) {
  const cards = [<EssCard key="ess1"/>, <PayrollCard key="pay1"/>, <BiCard key="bi1"/>, <AttendCard key="att1"/>];
  // duplicate for seamless loop
  const doubled = [...cards, <EssCard key="ess2"/>, <PayrollCard key="pay2"/>, <BiCard key="bi2"/>, <AttendCard key="att2"/>];
  return (
    <div className="suki-track" style={{
      width:500,flexShrink:0,
      display:'flex',flexDirection:'column',alignItems:'center',gap:24,padding:'24px 0',
      marginTop:offset,
      animation:`suki-slide ${seconds}s linear infinite`,
      willChange:'transform',pointerEvents:'none',
    }}>
      {doubled}
    </div>
  );
}

const cardBase: React.CSSProperties = {
  flexShrink:0,width:460,
  borderRadius:18,overflow:'hidden',
  border:'1px solid rgba(56,189,248,0.16)',
  boxShadow:'0 8px 48px rgba(0,0,0,0.50)',
  opacity:0.62,background:'#061629',
};
const miniLabel: React.CSSProperties = { fontSize:7,color:'rgba(186,230,253,0.50)',textTransform:'uppercase',letterSpacing:'.06em' };
const miniVal: React.CSSProperties = { fontSize:13,fontWeight:700,color:'#7dd3fc',fontVariantNumeric:'tabular-nums' };

function CardHeader({ title }: { title: string }) {
  return (
    <div style={{ padding:'11px 16px',background:'rgba(56,189,248,0.06)',borderBottom:'1px solid rgba(56,189,248,0.10)',display:'flex',alignItems:'center',gap:6 }}>
      {['#38bdf8','#4ade80','#fb923c'].map((c,i) => <span key={i} style={{ width:7,height:7,borderRadius:'50%',background:c,display:'inline-block' }}/>)}
      <span style={{ fontSize:9,fontWeight:700,color:'rgba(56,189,248,0.8)',letterSpacing:'.08em',marginLeft:6 }}>{title}</span>
    </div>
  );
}

function EssCard() {
  return (
    <div style={cardBase}>
      <CardHeader title="ESS DASHBOARD · SELF SERVICE"/>
      <div style={{ padding:'14px 16px' }}>
        <div style={{ fontFamily:'inherit',fontSize:16,fontWeight:700,color:'#f0f9ff' }}>Hello Mangalaraj!</div>
        <div style={{ fontSize:9,color:'#38bdf8',marginTop:2 }}>08 Oct 2026 · Suki Software Solutions</div>
        <div style={{ display:'flex',gap:10,marginTop:12,alignItems:'center' }}>
          <div style={{ width:50,height:50,borderRadius:'50%',background:'linear-gradient(135deg,#0ea5e9,#0369a1)',display:'flex',alignItems:'center',justifyContent:'center',fontWeight:700,fontSize:18,color:'#fff',border:'2px solid #38bdf8',flexShrink:0 }}>M</div>
          <div>
            <div style={{ fontSize:12,fontWeight:600,color:'#f0f9ff' }}>Mangalaraj S</div>
            <div style={{ fontSize:9,color:'#38bdf8' }}>Managing Director</div>
            <div style={{ display:'flex',gap:5,marginTop:4 }}>
              <span style={{ fontSize:7,padding:'2px 6px',borderRadius:99,background:'rgba(56,189,248,0.12)',color:'#7dd3fc',border:'1px solid rgba(56,189,248,0.25)' }}>Permanent</span>
              <span style={{ fontSize:7,padding:'2px 6px',borderRadius:99,background:'rgba(52,211,153,0.10)',color:'#34d399',border:'1px solid rgba(52,211,153,0.25)' }}>Confirmed</span>
            </div>
          </div>
        </div>
        <div style={{ display:'flex',gap:6,marginTop:12 }}>
          {[['Present','22'],['Worked hrs','210.5'],['Leave bal','8']].map(([l,v]) => (
            <div key={l} style={{ flex:1,background:'rgba(56,189,248,0.07)',border:'1px solid rgba(56,189,248,0.13)',borderRadius:9,padding:'7px 9px' }}>
              <div style={miniLabel}>{l}</div>
              <div style={{ fontSize:18,fontWeight:700,color:'#7dd3fc',marginTop:2,fontVariantNumeric:'tabular-nums' }}>{v}</div>
            </div>
          ))}
        </div>
        <div style={{ marginTop:12,background:'rgba(56,189,248,0.04)',border:'1px solid rgba(56,189,248,0.09)',borderRadius:9,padding:10 }}>
          <div style={{ fontSize:9,fontWeight:600,color:'#e0f2fe',marginBottom:5 }}>Attendance Flag Summary · Sep 2026</div>
          <svg viewBox="0 0 420 52" fill="none" style={{ width:'100%',height:52 }}>
            <line x1="0" y1="13" x2="420" y2="13" stroke="rgba(56,189,248,0.08)" strokeDasharray="3,3"/>
            <line x1="0" y1="27" x2="420" y2="27" stroke="rgba(56,189,248,0.08)" strokeDasharray="3,3"/>
            <polyline points="0,50 40,44 80,38 120,32 160,26 200,20 240,16 280,11 320,8 360,5 420,3" stroke="#38bdf8" strokeWidth="1.8" fill="none"/>
            <polyline points="0,51 80,50 160,49 240,48 320,47 420,47" stroke="#fbbf24" strokeWidth="1.2" fill="none" strokeDasharray="3,2"/>
            <circle cx="420" cy="3" r="3" fill="#38bdf8"/>
            <circle cx="8" cy="50" r="2.5" fill="#38bdf8"/>
            <text x="13" y="52" fill="rgba(186,230,253,0.6)" fontSize="7">Present</text>
            <circle cx="68" cy="50" r="2.5" fill="#fbbf24"/>
            <text x="73" y="52" fill="rgba(186,230,253,0.6)" fontSize="7">Half Day</text>
            <circle cx="130" cy="50" r="2.5" fill="#f87171"/>
            <text x="135" y="52" fill="rgba(186,230,253,0.6)" fontSize="7">Missing</text>
          </svg>
        </div>
      </div>
    </div>
  );
}

function PayrollCard() {
  const rows = [
    ['Arun Kumar','E101','30/30','₹14,200','₹14,042','PAID','ok'],
    ['Divya S','E102','30/30','₹11,800','₹11,004','PAID','ok'],
    ['Harish P','E103','28/30','₹9,600','₹10,152','PAID','ok'],
    ['Naveen R','E105','30/30','₹26,400','₹26,566','PENDING','warn'],
    ['Pooja M','E106','29/30','₹12,900','₹12,479','PAID','ok'],
    ['Vignesh B','E109','30/30','₹38,500','₹36,492','PENDING','warn'],
    ['Lakshmi N','E110','27/30','₹13,300','₹13,002','HOLD','err'],
  ];
  const pillBg: Record<string,string> = { ok:'rgba(52,211,153,0.14)', warn:'rgba(251,146,60,0.14)', err:'rgba(248,113,113,0.14)' };
  const pillFg: Record<string,string> = { ok:'#34d399', warn:'#fb923c', err:'#f87171' };
  return (
    <div style={{ ...cardBase, width:500 }}>
      <CardHeader title="PAYROLL · PROCESSING STATUS"/>
      <div style={{ padding:'10px 14px 6px',display:'flex',gap:6 }}>
        {[['Total Gross','₹63.12 L'],['Deductions','₹8.58 L'],['Net Payable','₹56.24 L'],['Paid','438']].map(([l,v]) => (
          <div key={l} style={{ flex:1,background:'rgba(56,189,248,0.06)',border:'1px solid rgba(56,189,248,0.11)',borderRadius:8,padding:'6px 8px' }}>
            <div style={miniLabel}>{l}</div>
            <div style={miniVal}>{v}</div>
          </div>
        ))}
      </div>
      <div style={{ padding:'4px 12px 10px' }}>
        {rows.map(([name,id,days,gross,net,status,tone]) => (
          <div key={id} style={{ display:'flex',alignItems:'center',gap:6,padding:'5px 0',borderBottom:'1px solid rgba(56,189,248,0.06)' }}>
            <div style={{ flex:2,fontSize:8,color:'#e0f2fe',fontWeight:500 }}>
              {name} <span style={{ color:'#0ea5e9',fontWeight:400 }}>· {id}</span>
            </div>
            <div style={{ flex:1,fontSize:8,color:'#7dd3fc',textAlign:'right',fontVariantNumeric:'tabular-nums' }}>{days}</div>
            <div style={{ flex:1,fontSize:8,color:'#7dd3fc',textAlign:'right',fontVariantNumeric:'tabular-nums' }}>{gross}</div>
            <div style={{ flex:1,fontSize:8,color:'#7dd3fc',textAlign:'right',fontVariantNumeric:'tabular-nums' }}>{net}</div>
            <div style={{ flexShrink:0,width:44,textAlign:'center' }}>
              <span style={{ fontSize:7,fontWeight:700,padding:'2px 5px',borderRadius:99,background:pillBg[tone],color:pillFg[tone] }}>{status}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function BiCard() {
  return (
    <div style={{ ...cardBase, width:480 }}>
      <CardHeader title="DASHBOARD · SALARY BI"/>
      <div style={{ padding:'10px 14px 0',display:'grid',gridTemplateColumns:'repeat(5,1fr)',gap:5 }}>
        {[['Total Gross','₹5.32 Cr'],['Highest Dept','₹1.55 Cr'],['Lowest Dept','₹16.9 L'],['Overtime','₹12.1 L'],['Canteen','₹2.86 L']].map(([l,v]) => (
          <div key={l} style={{ background:'rgba(56,189,248,0.06)',border:'1px solid rgba(56,189,248,0.10)',borderRadius:8,padding:'5px 7px' }}>
            <div style={{ ...miniLabel,fontSize:6 }}>{l}</div>
            <div style={{ fontSize:10,fontWeight:700,color:'#7dd3fc',marginTop:2,fontVariantNumeric:'tabular-nums' }}>{v}</div>
          </div>
        ))}
      </div>
      <div style={{ padding:'10px 14px' }}>
        <div style={{ display:'flex',gap:8 }}>
          <div style={{ flex:1.3,background:'rgba(56,189,248,0.04)',border:'1px solid rgba(56,189,248,0.09)',borderRadius:8,padding:8 }}>
            <div style={{ fontSize:8,fontWeight:600,color:'#e0f2fe' }}>Payroll Trend (Last 6 Months)</div>
            <div style={{ fontSize:7,color:'#0ea5e9' }}>Total gross · all departments</div>
            <svg viewBox="0 0 200 65" fill="none" style={{ width:'100%',height:65,marginTop:4 }}>
              <defs>
                <linearGradient id="bg1" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#38bdf8" stopOpacity=".16"/>
                  <stop offset="100%" stopColor="#38bdf8" stopOpacity="0"/>
                </linearGradient>
              </defs>
              <polyline points="0,48 40,43 80,38 120,32 160,26 200,20" stroke="#38bdf8" strokeWidth="1.8" fill="none"/>
              <polygon points="0,48 40,43 80,38 120,32 160,26 200,20 200,60 0,60" fill="url(#bg1)"/>
              <polyline points="0,55 40,52 80,49 120,46 160,43 200,40" stroke="#4ade80" strokeWidth="1.3" strokeDasharray="4,3" fill="none"/>
              {['Apr','May','Jun','Jul','Aug','Sep'].map((m,i) => (
                <text key={m} x={i*40+1} y="64" fill="rgba(186,230,253,0.45)" fontSize="7">{m}</text>
              ))}
            </svg>
          </div>
          <div style={{ flex:1,background:'rgba(56,189,248,0.04)',border:'1px solid rgba(56,189,248,0.09)',borderRadius:8,padding:8 }}>
            <div style={{ fontSize:8,fontWeight:600,color:'#e0f2fe' }}>Salary Breakdown</div>
            <svg viewBox="0 0 90 75" style={{ width:'100%',height:75,marginTop:4 }}>
              <circle cx="45" cy="40" r="24" fill="none" stroke="rgba(56,189,248,0.08)" strokeWidth="9"/>
              <circle cx="45" cy="40" r="24" fill="none" stroke="#4ade80" strokeWidth="9" strokeDasharray="95 57" strokeDashoffset="0" transform="rotate(-90 45 40)"/>
              <circle cx="45" cy="40" r="24" fill="none" stroke="#818cf8" strokeWidth="9" strokeDasharray="9 143" strokeDashoffset="-95" transform="rotate(-90 45 40)"/>
              <circle cx="45" cy="40" r="24" fill="none" stroke="#38bdf8" strokeWidth="9" strokeDasharray="7 145" strokeDashoffset="-104" transform="rotate(-90 45 40)"/>
              <circle cx="45" cy="40" r="24" fill="none" stroke="#fb923c" strokeWidth="9" strokeDasharray="5 147" strokeDashoffset="-111" transform="rotate(-90 45 40)"/>
              <text x="45" y="38" textAnchor="middle" fill="#f0f9ff" fontSize="8" fontWeight="700">₹63.12 L</text>
              <text x="45" y="47" textAnchor="middle" fill="rgba(186,230,253,0.45)" fontSize="6">GROSS</text>
            </svg>
          </div>
        </div>
        <div style={{ marginTop:8 }}>
          {[['Production','#38bdf8','38%','₹4.6 L'],['Logistics','#818cf8','24%','₹2.9 L'],['Quality','#4ade80','14%','₹1.7 L']].map(([dept,clr,pct,amt]) => (
            <div key={dept} style={{ display:'flex',alignItems:'center',gap:6,marginBottom:5 }}>
              <div style={{ fontSize:7,color:'#7dd3fc',width:56 }}>{dept}</div>
              <div style={{ flex:1,height:4,background:'rgba(56,189,248,0.09)',borderRadius:99,overflow:'hidden' }}>
                <div style={{ width:pct,height:'100%',background:clr,borderRadius:99 }}/>
              </div>
              <div style={{ fontSize:7,color:'#7dd3fc',width:28,textAlign:'right',fontVariantNumeric:'tabular-nums' }}>{amt}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function AttendCard() {
  return (
    <div style={cardBase}>
      <CardHeader title="ATTENDANCE DASHBOARD"/>
      <div style={{ padding:'12px 14px' }}>
        <div style={{ display:'grid',gridTemplateColumns:'1fr 1fr',gap:6,marginBottom:12 }}>
          {[['On Time','418','#4ade80'],['Late','31','#fbbf24'],['Absent','18','#f87171'],['WFH','15','#a78bfa']].map(([l,v,c]) => (
            <div key={l} style={{ background:'rgba(56,189,248,0.07)',border:'1px solid rgba(56,189,248,0.12)',borderRadius:9,padding:'8px 10px' }}>
              <div style={miniLabel}>{l}</div>
              <div style={{ fontSize:20,fontWeight:700,color:c,marginTop:2,fontVariantNumeric:'tabular-nums' }}>{v}</div>
            </div>
          ))}
        </div>
        <div style={{ background:'rgba(56,189,248,0.04)',border:'1px solid rgba(56,189,248,0.09)',borderRadius:9,padding:10 }}>
          <div style={{ fontSize:9,fontWeight:600,color:'#e0f2fe',marginBottom:6 }}>Daily Worked Hours · September</div>
          <svg viewBox="0 0 420 50" fill="none" style={{ width:'100%',height:50 }}>
            <defs>
              <linearGradient id="barG" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#38bdf8" stopOpacity=".65"/>
                <stop offset="100%" stopColor="#0369a1" stopOpacity=".25"/>
              </linearGradient>
            </defs>
            {Array.from({length:28},(_,i) => {
              // Rounded to whole units so server and client serialise identically (hydration).
              const h = Math.round(16 + Math.sin(i * 0.8 + 1) * 12 + Math.cos(i * 0.4) * 8);
              const y = 48 - h;
              return <rect key={i} x={i*15} y={y} width="11" height={h} rx="2" fill="url(#barG)"/>;
            })}
          </svg>
        </div>
      </div>
    </div>
  );
}
