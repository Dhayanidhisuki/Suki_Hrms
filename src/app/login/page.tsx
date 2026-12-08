/**
 * Login page — /login
 * Email-or-Emp-ID + password form (Emp ID sign-in added 2026-11-20). On success, redirects to home.
 *
 * Deep navy page with the PayrollCircuitField dot matrix as texture. On the
 * left, straight on the background (no container), three isometric scenes
 * slide through on their own — the office day, one payroll run and the module
 * campus (2026-12-08). On the right, the sign-in card is the only container:
 * logo, greeting with Pluto, the form; the Log In button carries a periodic shimmer.
 * Everything fits one viewport — no page scroll at 100% zoom.
 * "Remember me" (2026-11-30) only keeps the Email / Emp ID filled in on this
 * device (localStorage); it never keeps anyone signed in — a session still ends
 * when the browser closes or after 30 idle minutes (security audit 2026-11-07,
 * H1). `?expired=1` shows why the user landed back here.
 */

'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { SukiHrmsWordmark } from '@/components/ui/SukiHrmsWordmark';
import { useToast } from '@/components/ui';
import { clearCurrentUser } from '@/lib/currentUser';
import { clearRememberedFilters, markTabSignedIn } from '@/lib/sessionClient';
import { cuePlutoEntrance } from '@/components/assistant/usePlutoEntrance';
import AssistantRobot from '@/components/assistant/AssistantRobot';
import '@/components/assistant/pluto.css';
import PayrollCircuitField from '@/components/ui/PayrollCircuitField';
import HrmsPayrollScene from '@/components/ui/HrmsPayrollScene';
import HrmsModulesScene from '@/components/ui/HrmsModulesScene';
import HrmsOfficeScene from '@/components/ui/HrmsOfficeScene';
import { MODULES } from '@/components/ui/hrmsModuleWidgets';
import { useReducedMotion } from '@/components/ui/useReducedMotion';
import GhostType from '@/components/ui/GhostType';
import GlyphLottery from '@/components/ui/GlyphLottery';
import OnDutyLocationSender from '@/components/tracking/OnDutyLocationSender';

/** Pay month printed on the sample payslips, e.g. "DEC 2026". */
const PAY_MONTH = new Date().toLocaleString('en-IN', { month: 'short', year: 'numeric' }).toUpperCase();

// Dark glass card over the circuit field (2026-12-08): white text on frosted navy.
const INK = '#ffffff';
const MUTED = 'rgba(219,234,254,0.66)';
const FAINT = 'rgba(219,234,254,0.5)';
const LINK = '#e0efff';

/** First-render reveal: `i` is the element's place in the stagger. */
const rise = (i: number, s?: React.CSSProperties) => ({ ...s, '--i': i }) as React.CSSProperties;
// The login page is always blue, whatever theme the user last picked, so the
// logo's gradient is pinned to the blue theme's palette instead of following it.
const LOGIN_LOGO_GRADIENT = {
  // Brighter dark end than the theme's #071c58, so the mark's left half shows on the dark glass card.
  '--logo-grad-1': '#1650c0',
  '--logo-grad-2': '#208bf8',
  '--logo-grad-3': '#bfecff',
} as React.CSSProperties;

/** Where "Remember me" keeps the login ID on this device. Never the password. */
const REMEMBER_KEY = 'login:rememberedId';

export default function LoginPage() {
  const router = useRouter();
  const toast = useToast();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [plutoHover, setPlutoHover] = useState(false);
  const [expired, setExpired] = useState(false);
  const [remember, setRemember] = useState(false);

  // Read the URL and the remembered ID after mount — reading them during render
  // would make the server-rendered markup differ from the first client render.
  useEffect(() => {
    // Syncing from browser-only sources after mount is the point here.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setExpired(new URLSearchParams(window.location.search).get('expired') === '1');
    try {
      const saved = localStorage.getItem(REMEMBER_KEY);
      if (saved) {
        setEmail(saved);
        setRemember(true);
      }
    } catch {
      /* storage blocked — the box just starts empty */
    }
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });

      if (!res.ok) {
        const raw = await res.text();
        let message = `Login failed (${res.status})`;
        try {
          const data = JSON.parse(raw) as { error?: string };
          if (data.error) message = data.error;
        } catch {
          if (raw.trim()) message = `${message}. Server response: ${raw.trim().slice(0, 160)}`;
        }
        throw new Error(message);
      }

      // Remember me: keep (or forget) the login ID on this device.
      try {
        if (remember) localStorage.setItem(REMEMBER_KEY, email.trim());
        else localStorage.removeItem(REMEMBER_KEY);
      } catch {
        /* storage blocked — nothing to remember */
      }
      clearCurrentUser();
      // A new session starts with every page's default filters.
      clearRememberedFilters();
      // This tab is now signed in (SessionGuard): reloads keep it, closing it ends it.
      markTabSignedIn();
      // Pluto drops in on the first page.
      cuePlutoEntrance();
      router.push('/');
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  };

  const field =
    'group/field flex h-[52px] w-full items-center gap-3 rounded-full border border-white/10 bg-white/[0.07] px-5 text-white/55 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] transition hover:border-white/20 hover:bg-white/[0.1] focus-within:border-white/45 focus-within:bg-white/[0.12] focus-within:text-white focus-within:ring-4 focus-within:ring-white/10';

  return (
    <div
      data-login-page
      className="relative flex h-[100dvh] items-center justify-center gap-8 overflow-hidden px-4 lg:justify-between lg:px-12 xl:gap-12 xl:px-16"
      style={{ background: 'linear-gradient(180deg, #020617 0%, #06244a 55%, #0b3a75 100%)' }}
    >
      <LoginBackdrop />
      {/* Still punched in after an idle sign-out: keep the on-duty route going (location pass only). */}
      <OnDutyLocationSender />

      {/* ── The scenes, straight on the page background (no container) ── */}
      <BrandStage busy={loading} />

      {/* ── Sign-in card: the only container on the page ───────────── */}
      <section data-circuit-avoid className="login-card-in login-card-ring relative z-10 flex max-h-[calc(100dvh-2rem)] w-full max-w-[440px] shrink-0 overflow-hidden rounded-[32px] shadow-[0_40px_100px_-24px_rgba(2,12,40,0.85),0_0_90px_-24px_rgba(59,130,246,0.5),inset_0_1px_0_rgba(255,255,255,0.14)]"
        style={{
          background: 'linear-gradient(160deg, rgba(125,170,255,0.2) 0%, rgba(52,96,190,0.14) 45%, rgba(14,34,84,0.3) 100%)',
          backdropFilter: 'blur(26px) saturate(150%)',
          WebkitBackdropFilter: 'blur(26px) saturate(150%)',
        }}
      >
        <div aria-hidden className="login-sweep pointer-events-none absolute inset-0 z-30" />

        <div className="flex min-h-0 w-full flex-col overflow-y-auto px-7 py-8 sm:px-10 sm:py-10">
        <div className="m-auto flex w-full max-w-[420px] flex-col">
        <SukiHrmsWordmark
          accent="#2090FF"
          gradient
          style={rise(0, LOGIN_LOGO_GRADIENT)}
          className="mb-6 h-11 w-auto self-start text-white login-rise"
        />
        {/* Greeting. On small screens Pluto (the assistant ball) sits beside it. */}
        <div className="flex items-end justify-between gap-3">
          <div className="min-w-0">
            <GhostType
              as="h1"
              text="Welcome"
              completion=" back"
              accentColor="#7dd3fc"
              className="login-rise min-h-[1.2em] text-[34px] font-medium leading-tight tracking-[-0.03em]"
              style={rise(1, { color: INK, '--ghost-caret': '#7dd3fc' } as React.CSSProperties)}
            />
            <p className="login-rise mt-2 text-sm" style={rise(3, { color: MUTED })}>
              Enter your work email or Emp ID and your password to continue.
            </p>
          </div>
          {/* Below 1024px the scenes are hidden, so Pluto sits here; from 1024px it stands in the scenes. */}
          <div
            className="login-pop h-[76px] w-[72px] shrink-0 lg:hidden"
            style={rise(4)}
            onMouseEnter={() => setPlutoHover(true)}
            onMouseLeave={() => setPlutoHover(false)}
          >
            <AssistantRobot stay excited={plutoHover || loading} className="assistant-launcher__robot" />
          </div>
        </div>
        {expired && (
          <p role="status" className="mt-4 rounded-2xl border border-amber-300/30 bg-amber-400/10 px-4 py-2.5 text-[13px] text-amber-100">
            Your session ended — you were inactive for 30 minutes or signed out elsewhere. Please sign in again.
          </p>
        )}

        <form onSubmit={handleSubmit} className="mt-7 space-y-3">
          <div className="login-rise" style={rise(4)}>
            <label htmlFor="login-email" className="sr-only">
              Email or Emp ID
            </label>
            <div className={field}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 transition-colors">
                <rect x="3" y="5" width="18" height="14" rx="2" />
                <path d="m3 7 9 6 9-6" />
              </svg>
              <input
                id="login-email"
                type="text"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Email or Emp ID"
                className="w-full bg-transparent text-sm outline-none placeholder:text-white/60"
                style={{ color: INK }}
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
              />
            </div>
          </div>

          <div className="login-rise" style={rise(5)}>
            <label htmlFor="login-password" className="sr-only">
              Password
            </label>
            <div className={field}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 transition-colors">
                <rect x="4" y="11" width="16" height="10" rx="2" />
                <path d="M8 11V7a4 4 0 0 1 8 0v4" />
              </svg>
              <input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Password"
                className="w-full bg-transparent text-sm outline-none placeholder:text-white/60"
                style={{ color: INK }}
                autoComplete="current-password"
              />
              <button
                type="button"
                onClick={() => setShowPassword((s) => !s)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="shrink-0 p-0.5 transition hover:opacity-70"
                style={{ color: MUTED }}
              >
                {showPassword ? (
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" />
                    <path d="M6.61 6.61A13.53 13.53 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61" />
                    <path d="m2 2 20 20" />
                  </svg>
                ) : (
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M2.06 12.35a1 1 0 0 1 0-.7 10.75 10.75 0 0 1 19.88 0 1 1 0 0 1 0 .7 10.75 10.75 0 0 1-19.88 0" />
                    <circle cx="12" cy="12" r="3" />
                  </svg>
                )}
              </button>
            </div>
          </div>

          <div className="login-rise flex items-center justify-between gap-3 px-2 pt-2" style={rise(6)}>
            <label className="flex cursor-pointer select-none items-center gap-2.5 text-[13px]" style={{ color: MUTED }}>
              <input
                type="checkbox"
                checked={remember}
                onChange={(e) => setRemember(e.target.checked)}
                className="peer sr-only"
              />
              {/* Round tick, like the reference's dot: white when on. */}
              <span className="flex h-4 w-4 items-center justify-center rounded-full border border-white/40 text-transparent transition peer-checked:border-white peer-checked:bg-white peer-checked:text-[#0b2a5c] peer-focus-visible:ring-4 peer-focus-visible:ring-white/20">
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="m5 12.5 4.5 4.5L19 7.5" />
                </svg>
              </span>
              Remember me
            </label>
            <Link
              href="/forgot-password"
              className="text-[13px] font-medium transition hover:underline"
              style={{ color: LINK }}
            >
              Forgot password
            </Link>
          </div>

          {/* White pill and a round glass arrow beside it — both submit. */}
          <div className="login-rise flex items-center gap-3 pt-4" style={rise(7)}>
            <button
              type="submit"
              disabled={loading}
              className="login-shine group relative flex h-[54px] min-w-0 flex-1 items-center justify-center gap-2 overflow-hidden rounded-full bg-white text-sm font-semibold text-[#0b1f44] shadow-[0_16px_36px_-14px_rgba(0,0,0,0.7)] transition hover:-translate-y-px hover:bg-[#f1f7ff] active:translate-y-0 disabled:pointer-events-none disabled:opacity-70"
            >
              {loading && (
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" className="animate-spin">
                  <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.3" strokeWidth="2.5" />
                  <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
                </svg>
              )}
              {loading ? 'Signing in…' : 'Log In'}
            </button>
            <button
              type="submit"
              disabled={loading}
              tabIndex={-1}
              aria-hidden
              className="group flex h-[54px] w-[54px] shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/[0.08] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] transition hover:bg-white/[0.16] disabled:pointer-events-none disabled:opacity-60"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5">
                <path d="M7 17 17 7" />
                <path d="M8 7h9v9" />
              </svg>
            </button>
          </div>
        </form>

        <p className="login-rise mt-6 border-t border-white/10 pt-5 text-center text-xs leading-5" style={rise(8, { color: FAINT })}>
        By signing in, you agree to your organisation&apos;s{' '}
        <button
          type="button"
          onClick={() => toast.info('Your organisation’s HR policy applies. Contact your administrator for the terms of use.')}
          className="font-medium underline underline-offset-2"
          style={{ color: LINK }}
        >
          Terms of Use
        </button>
        </p>
        </div>
        </div>
      </section>

      <style>{`
        @keyframes login-card-in { 0% { opacity: 0; transform: translateY(28px) scale(0.94); filter: blur(10px); } 60% { opacity: 1; filter: blur(0); } 100% { opacity: 1; transform: none; filter: none; } }
        .login-card-in { animation: login-card-in 900ms cubic-bezier(0.16, 1, 0.3, 1) 150ms backwards; }
        /* Contents rise in one after another once the card lands; fill-mode backwards releases them after, so hover transforms still work. */
        @keyframes login-rise { from { opacity: 0; transform: translateY(14px); filter: blur(3px); } to { opacity: 1; transform: none; filter: none; } }
        .login-rise { animation: login-rise 650ms cubic-bezier(0.2, 0.8, 0.2, 1) backwards; animation-delay: calc(500ms + var(--i, 0) * 70ms); }
        @keyframes login-pop { from { opacity: 0; transform: scale(0.9); } to { opacity: 1; transform: none; } }
        .login-pop { animation: login-pop 900ms cubic-bezier(0.16, 1, 0.3, 1) backwards; animation-delay: calc(500ms + var(--i, 0) * 70ms); }
        .login-sweep { border-radius: inherit; transform: translateX(-110%); background: linear-gradient(105deg, transparent 30%, rgba(147,197,253,0.1) 47%, rgba(255,255,255,0.2) 50%, rgba(147,197,253,0.1) 53%, transparent 70%); animation: login-sweep 1.3s cubic-bezier(0.4, 0, 0.2, 1) 850ms forwards; }
        @keyframes login-sweep { to { transform: translateX(110%); } }
        .login-card-ring::after { content: ''; position: absolute; inset: 0; border-radius: inherit; padding: 1px; pointer-events: none; z-index: 20;
          background: linear-gradient(140deg, rgba(255,255,255,0.5), rgba(147,197,253,0.18) 40%, rgba(255,255,255,0.04) 70%, rgba(103,232,249,0.28));
          -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0); -webkit-mask-composite: xor; mask-composite: exclude; }
        .login-shine::before { content: ''; position: absolute; inset: 0; transform: translateX(-120%);
          background: linear-gradient(105deg, transparent 35%, rgba(59,130,246,0.22) 50%, transparent 65%); }
        @keyframes login-shine { 0%, 70% { transform: translateX(-120%); } 100% { transform: translateX(120%); } }
        .login-shine::before { animation: login-shine 4s ease-in-out 1.2s infinite; }
        .login-shine:hover::before { animation-duration: 1.4s; }
        [data-login-page] input:-webkit-autofill { -webkit-text-fill-color: ${INK}; caret-color: ${INK}; transition: background-color 99999s ease-out 0s; }
        @keyframes login-unit-dot { 0%, 100% { opacity: 1; box-shadow: 0 0 0 0 rgba(34,211,238,0.6); } 50% { opacity: 0.45; box-shadow: 0 0 0 4px rgba(34,211,238,0); } }
        .login-unit-dot { animation: login-unit-dot 1.6s ease-in-out infinite; }
        /* Brand slides: the track glides sideways; each slide's contents come in from the travel side. */
        .login-track { transition: transform 900ms cubic-bezier(0.65, 0, 0.2, 1); }
        @keyframes login-slide-in { from { opacity: 0; transform: translateX(calc(var(--dir, 1) * 46px)); filter: blur(4px); } to { opacity: 1; transform: none; filter: none; } }
        .login-slide-in { animation: login-slide-in 750ms cubic-bezier(0.2, 0.8, 0.2, 1) backwards; animation-delay: calc(260ms + var(--i, 0) * 110ms); }
        @keyframes login-tag-in { from { opacity: 0; transform: translateY(-6px); } to { opacity: 1; transform: none; } }
        .login-tag-in { animation: login-tag-in 450ms ease-out backwards; }
        /* Pluto's speech bubble grows out of the corner nearest Pluto. */
        @keyframes login-say { 0% { opacity: 0; transform: translateX(8px) scale(0.7); } 60% { opacity: 1; transform: scale(1.04); } 100% { opacity: 1; transform: none; } }
        .login-say { transform-origin: 100% 100%; animation: login-say 520ms cubic-bezier(0.2, 0.9, 0.3, 1.2) 350ms backwards; }
        /* Scene headlines: the accepted second line keeps the accent colour. */
        .login-headline .ghost-type-done { color: #7dd3fc; }
        @keyframes login-bar { from { transform: scaleX(0); } to { transform: scaleX(1); } }
        .login-bar { transform-origin: left center; animation: login-bar linear forwards; }
        @media (prefers-reduced-motion: reduce) { .login-card-in { animation: none; } .login-shine::before { display: none; } .login-unit-dot { animation: none; } .login-rise, .login-pop, .login-slide-in, .login-tag-in, .login-say { animation: none; } .login-sweep { display: none; } .login-track { transition: none; } .login-bar { animation: none; } }
      `}</style>
    </div>
  );
}

/**
 * Backdrop: the circuit field's dot matrix only (ambient) — the isometric
 * scenes in front of it carry the story (sample data only — this page is public).
 */
function LoginBackdrop() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0">
      <PayrollCircuitField ambient className="!absolute inset-0" colors={['#3b82f6', '#22d3ee']} />
      {/* "Salary credited" slot-reel tag in the top-right space, clear of the card. */}
      <div data-circuit-avoid-tag className="absolute right-6 top-5 hidden items-center gap-2.5 rounded-full border border-emerald-300/25 bg-emerald-400/[0.08] py-1.5 pl-2 pr-4 backdrop-blur-sm md:flex">
        <span className="grid h-6 w-6 place-items-center rounded-full bg-emerald-400/90 text-[13px] font-bold text-[#04263f]">₹</span>
        <GlyphLottery
          text="Salary credited"
          loop
          interval={6}
          delay={1.2}
          accentColor="#34d399"
          className="text-[17px] font-semibold tracking-[-0.01em] text-white/90"
        />
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#34d399" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg>
      </div>
    </div>
  );
}

/**
 * The three designs the brand panel slides through. Each one says what the
 * HRMS does in its own way; the visuals are sample data only.
 */
const SLIDES = [
  {
    key: 'office',
    tag: 'A DAY ON SUKI HRMS',
    ms: 13200,
    heads: [
      ['From punch to payslip,', 'in one run.'],
      ['Punch in with one tap,', 'from anywhere.'],
      ['Approvals that move,', 'in one inbox.'],
    ],
    says: ['Hi, I’m Pluto. Watch a day at work!', 'One tap and you’re punched in.', 'Approvals wait in one inbox.'],
    sub: 'People punch in, HR approves, payroll runs and the salary lands — on one platform.',
  },
  {
    key: 'payslip',
    tag: `PAYROLL RUN · ${PAY_MONTH}`,
    ms: 12600,
    heads: [
      ['Every payslip,', 'right the first time.'],
      ['Inputs to net pay,', 'no manual sums.'],
      ['PF, ESI and tax,', 'worked out by rule.'],
    ],
    says: ['Payroll day? Watch this run.', 'No manual sums, the rules do the maths.', 'PF, ESI and tax are already in.'],
    sub: 'Attendance, leave, overtime, loans and statutory flow straight into payroll.',
  },
  {
    key: 'units',
    tag: `${MODULES.length} MODULES · ONE LOGIN`,
    ms: 14600,
    heads: [
      ['Seamless, intuitive &', 'cloud-based HR.'],
      ['From hiring to payday,', 'on one platform.'],
      ['Fourteen modules,', 'one login.'],
    ],
    says: ['Everything HR lives right here.', 'From hiring to payday, I’m with you.', 'Sign in and ask me anything.'],
    sub: 'From hiring to payday — every module on one platform, for your whole team.',
  },
] as const;
/**
 * Which of a slide's `count` lines is showing; each gets `every` ms. The headline
 * and Pluto's speech both use it, so they change together.
 */
function useTurns(count: number, every: number) {
  const reduced = useReducedMotion();
  const [n, setN] = useState(0);
  useEffect(() => {
    if (reduced) return;
    // The last line waits a little longer: by then the slide has moved on, so the
    // first line never starts again on a slide that is sliding out. It only loops
    // round when the slider is paused on this slide.
    const last = n === count - 1;
    const id = window.setTimeout(() => setN((n + 1) % count), last ? every + 1600 : every);
    return () => window.clearTimeout(id);
  }, [n, reduced, every, count]);
  return n;
}

/** Pluto's speech bubble: one short line per headline, popping out from Pluto's side. */
function PlutoSays({ lines, every }: { lines: readonly string[]; every: number }) {
  const n = useTurns(lines.length, every);
  return (
    <p
      key={n}
      className="login-say relative mb-2 max-w-[168px] rounded-2xl rounded-br-[4px] border border-white/20 bg-white/[0.12] px-3 py-2 text-[12px] font-medium leading-[1.35] text-white shadow-[0_10px_30px_-12px_rgba(0,0,0,0.7)] backdrop-blur-md 2xl:max-w-[210px] 2xl:text-[13px]"
    >
      {lines[n]}
    </p>
  );
}

/**
 * A slide's headline: three lines in turn, each typed the way "Welcome back"
 * is (GhostType) — the first line types, the second is offered as ghost text
 * and accepted with a sweep. They share the slide's time equally.
 */
function SlideHeading({ heads, every }: { heads: readonly (readonly [string, string])[]; every: number }) {
  const n = useTurns(heads.length, every);
  const [text, accent] = heads[n];
  return (
    <GhostType
      key={n}
      as="h2"
      text={text}
      completion={`\n${accent}`}
      accentColor="#7dd3fc"
      typeSpeed={36}
      thinkDelay={280}
      acceptDelay={750}
      caretHideAfter={900}
      className="login-headline min-h-[2.2em] text-[28px] font-bold leading-[1.1] tracking-[-0.025em] text-white xl:text-[36px] 2xl:text-[40px]"
      style={{ '--ghost-caret': '#7dd3fc' } as React.CSSProperties}
    />
  );
}

/** How long the track takes to glide; the slide that left stays mounted this long. */
const SLIDE_MS = 900;
/** Height of a scene's stepper + caption (IsoStage, roomy), plus a little air. */
const STAGE_FOOT = 66;

/**
 * The page's left side: three isometric scenes that slide sideways on their own,
 * drawn straight on the background — no card around them. Shown from 1024px wide;
 * below that the sign-in card stands alone.
 */
function BrandStage({ busy }: { busy: boolean }) {
  const reduced = useReducedMotion();
  const [plutoHover, setPlutoHover] = useState(false);
  const [index, setIndex] = useState(0);
  const [leaving, setLeaving] = useState<number | null>(null);
  const [dir, setDir] = useState(1);
  const [moved, setMoved] = useState(false);
  const [paused, setPaused] = useState(false);
  const [run, setRun] = useState(0);

  const go = (next: number, d = 1) => {
    if (next === index) return;
    setLeaving(index);
    setDir(d);
    setMoved(true);
    setIndex(next);
    setRun((r) => r + 1);
  };

  // Auto-advance; the first slide waits for the card's entrance too.
  const wait = SLIDES[index].ms + (moved ? 0 : 1600);
  useEffect(() => {
    if (reduced || paused) return;
    const id = window.setTimeout(() => {
      setLeaving(index);
      setDir(1);
      setMoved(true);
      setIndex((index + 1) % SLIDES.length);
    }, wait);
    return () => window.clearTimeout(id);
  }, [index, paused, reduced, wait, run]);

  // Unmount the slide that left once it is off-screen, so only one scene animates.
  useEffect(() => {
    if (leaving === null) return;
    const id = window.setTimeout(() => setLeaving(null), reduced ? 0 : SLIDE_MS + 60);
    return () => window.clearTimeout(id);
  }, [leaving, reduced]);

  // First paint follows the card's entrance; later slides come in with the glide.
  const enter = moved ? 'login-slide-in' : 'login-rise';
  const pop = moved ? 'login-slide-in' : 'login-pop';
  const sceneDelay = moved ? 0.7 : 1.6;
  const vars = (i: number) => ({ '--i': i, '--dir': dir }) as React.CSSProperties;

  return (
    <aside
      className="relative z-10 hidden h-full min-w-0 max-w-[980px] flex-1 flex-col gap-4 py-10 lg:flex xl:py-12"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => {
        setPaused(false);
        setRun((r) => r + 1);
      }}
    >
      {/* A soft dark pool behind the scenes, so the dot matrix stays quiet under them. */}
      <div
        aria-hidden
        className="pointer-events-none absolute -inset-x-16 inset-y-0 -z-10"
        style={{ background: 'radial-gradient(62% 58% at 48% 56%, rgba(3,12,38,0.9) 0%, rgba(3,12,38,0.6) 55%, rgba(3,12,38,0) 100%)' }}
      />

      <span className="login-rise flex shrink-0 items-center gap-1.5 self-start rounded-full border border-white/25 bg-white/10 px-3 py-1 font-mono text-[11px] font-semibold tracking-[0.08em] text-white backdrop-blur-sm" style={rise(0)}>
        <span className="login-unit-dot h-1.5 w-1.5 shrink-0 rounded-full bg-[#22d3ee]" />
        <span key={index} className={`truncate ${moved ? 'login-tag-in' : ''}`}>{SLIDES[index].tag}</span>
      </span>

      {/* The slides. The edges fade, so a slide dissolves as it leaves instead of being cut. */}
      <div
        className="relative min-h-0 flex-1 overflow-hidden"
        style={{
          maskImage: 'linear-gradient(90deg, transparent 0, #000 5%, #000 95%, transparent 100%)',
          WebkitMaskImage: 'linear-gradient(90deg, transparent 0, #000 5%, #000 95%, transparent 100%)',
        }}
      >
        <div className="login-track flex h-full" style={{ transform: `translateX(-${index * 100}%)` }}>
          {SLIDES.map((slide, i) => {
            const shown = i === index || i === leaving;
            return (
              <div key={slide.key} aria-hidden={i !== index} className="flex h-full w-full shrink-0 flex-col gap-3 px-[5%]">
                {shown && (
                  <>
                    <div className={`${enter} shrink-0`} style={moved ? vars(0) : rise(1)}>
                      <SlideHeading heads={slide.heads} every={slide.ms / slide.heads.length} />
                      <p className="mt-2 max-w-[560px] text-[14px] leading-6 text-white/80 xl:text-[15px]">{slide.sub}</p>
                    </div>

                    <div className={`${pop} flex min-h-0 flex-1`} style={vars(1)}>
                      {/* People using the HRMS: punch in, HR approves, payroll prints, salary credited. */}
                      {slide.key === 'office' && <HrmsOfficeScene bare roomy className="min-h-0 flex-1" month={PAY_MONTH} delay={sceneDelay} />}
                      {/* One payslip, start to finish: inputs in, deductions out, slip printed, net pay credited. */}
                      {slide.key === 'payslip' && <HrmsPayrollScene bare roomy className="min-h-0 flex-1" month={PAY_MONTH} delay={sceneDelay} />}
                      {/* The HRMS core in the cloud, and a tour of the module stations around it. */}
                      {slide.key === 'units' && <HrmsModulesScene bare roomy className="min-h-0 flex-1" total={MODULES.length} delay={sceneDelay} />}
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>

        {/*
          Pluto, the assistant ball, stands at the scene's front-right corner (always empty:
          it is outside the room) and says a line for each headline. It stays put while the
          scenes slide; it jumps when hovered and while signing in. STAGE_FOOT lifts it clear
          of the scene's stepper and caption.
        */}
        <div className="login-pop absolute right-[5%] flex items-end gap-1.5" style={rise(6, { bottom: STAGE_FOOT })}>
          <PlutoSays key={index} lines={SLIDES[index].says} every={SLIDES[index].ms / SLIDES[index].says.length} />
          <div
            className="h-[76px] w-[72px] shrink-0"
            onMouseEnter={() => setPlutoHover(true)}
            onMouseLeave={() => setPlutoHover(false)}
          >
            <AssistantRobot stay excited={plutoHover || busy} className="assistant-launcher__robot" />
          </div>
        </div>
      </div>

      <div className="login-rise relative flex shrink-0 items-center justify-between gap-3 px-[5%]" style={rise(7)}>
        <p className="flex items-center gap-1.5 text-[11px] text-white/75">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z" />
            <path d="m9 12 2 2 4-4" />
          </svg>
          © {new Date().getFullYear()} Suki HRMS · Secure sign-in
        </p>
        {/* Slide picker: the current one is a bar that fills until the next slide. */}
        <div className="flex items-center gap-1.5">
          {SLIDES.map((slide, i) => (
            <button
              key={slide.key}
              type="button"
              aria-label={`Show slide ${i + 1} of ${SLIDES.length}`}
              aria-current={i === index}
              onClick={() => go(i, i > index ? 1 : -1)}
              className="group grid h-5 cursor-pointer place-items-center"
            >
              <span className={`relative block h-1.5 overflow-hidden rounded-full transition-all duration-500 ${i === index ? 'w-10 bg-white/25' : 'w-1.5 bg-white/45 group-hover:bg-white/80'}`}>
                {i === index && (
                  <span
                    key={`${index}-${run}`}
                    className={`absolute inset-0 rounded-full bg-white ${reduced ? '' : 'login-bar'}`}
                    style={{ animationDuration: `${wait}ms`, animationPlayState: paused ? 'paused' : 'running' }}
                  />
                )}
              </span>
            </button>
          ))}
        </div>
      </div>
    </aside>
  );
}
