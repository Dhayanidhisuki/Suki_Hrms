/**
 * Login page — /login
 * Email-or-Emp-ID + password form (Emp ID sign-in added 2026-11-20). On success, redirects to home.
 *
 * Animated PayrollCircuitField backdrop (dot-matrix field with sample ₹ pay
 * and HR-input labels flowing into PAYROLL RUN, 2026-12-08) on deep navy with a wide
 * two-column card: brand panel (three auto-sliding designs — the isometric
 * office scene, the payslip printer and the module units deck) on the left,
 * sign-in form on the right; the Log In button carries a periodic shimmer.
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
import PayrollCircuitField from '@/components/ui/PayrollCircuitField';
import PayslipPrinter from '@/components/ui/PayslipPrinter';
import HrmsOfficeScene from '@/components/ui/HrmsOfficeScene';
import HrmsModuleDeck from '@/components/ui/HrmsModuleDeck';
import { MODULES } from '@/components/ui/hrmsModuleWidgets';
import { useReducedMotion } from '@/components/ui/useReducedMotion';
import { HrIllustration } from './HrIllustration';
import GhostType from '@/components/ui/GhostType';
import GlyphLottery from '@/components/ui/GlyphLottery';
import OnDutyLocationSender from '@/components/tracking/OnDutyLocationSender';

/** Pay month printed on the sample payslips, e.g. "DEC 2026". */
const PAY_MONTH = new Date().toLocaleString('en-IN', { month: 'short', year: 'numeric' }).toUpperCase();

const BLUE = '#1d6fbf';
// White card over the dark circuit field (2026-12-08).
const INK = '#1f2a37';
const MUTED = '#6b7280';
const FAINT = '#9ca3af';
const LINK = BLUE;

/** First-render reveal: `i` is the element's place in the stagger. */
const rise = (i: number, s?: React.CSSProperties) => ({ ...s, '--i': i }) as React.CSSProperties;
// The login page is always blue, whatever theme the user last picked, so the
// logo's gradient is pinned to the blue theme's palette instead of following it.
const LOGIN_LOGO_GRADIENT = {
  '--logo-grad-1': '#071c58',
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
    'group/field flex h-12 w-full items-center gap-3 rounded-xl border border-[#cfe0f5] bg-white/75 px-3.5 text-gray-400 transition hover:border-[#b5cdec] focus-within:border-[#1d6fbf] focus-within:bg-white focus-within:text-[#1d6fbf] focus-within:ring-4 focus-within:ring-[#1d6fbf]/10';

  return (
    <div
      data-login-page
      className="relative flex h-[100dvh] items-center justify-center overflow-hidden px-4"
      style={{ background: 'linear-gradient(180deg, #020617 0%, #06244a 55%, #0b3a75 100%)' }}
    >
      <LoginBackdrop />
      {/* Still punched in after an idle sign-out: keep the on-duty route going (location pass only). */}
      <OnDutyLocationSender />

      {/* ── Sign-in card ─────────────────────────────────────────── */}
      <section data-circuit-avoid className="login-card-in login-card-ring relative z-10 grid max-h-[calc(100dvh-2rem)] w-full max-w-[440px] overflow-hidden rounded-[24px] shadow-[0_40px_100px_-24px_rgba(2,12,40,0.8),0_0_0_1px_rgba(255,255,255,0.1),0_0_90px_-20px_rgba(59,130,246,0.55)] md:h-[min(calc(100dvh-6rem),640px)] md:[@media(min-height:1000px)]:h-[720px] md:max-w-[1080px] md:grid-cols-[1.05fr_1fr] lg:w-[62vw]"
        style={{ background: 'linear-gradient(135deg, #f7fbff 0%, #e8f2ff 45%, #d3e6ff 100%)' }}
      >
        <div aria-hidden className="login-sweep pointer-events-none absolute inset-0 z-30" />
        <BrandPanel />

        <div className="flex min-h-0 flex-col overflow-y-auto px-7 py-7 sm:px-10 sm:py-8 lg:px-12">
        <div className="m-auto flex w-full max-w-[420px] flex-col">
        <SukiHrmsWordmark
          accent="#2090FF"
          gradient="light"
          style={rise(0, LOGIN_LOGO_GRADIENT)}
          className="mb-5 h-11 w-auto self-start text-[#2090FF] md:hidden login-rise"
        />
        <GhostType
          as="h1"
          text="Welcome"
          completion=" back"
          accentColor="#2090FF"
          className="login-rise min-h-[1.2em] text-[30px] font-bold leading-tight tracking-[-0.02em]"
          style={rise(1, { color: INK })}
        />
        <p className="login-rise mt-2 text-sm" style={rise(3, { color: MUTED })}>
          Enter your work email or Emp ID and your password to continue.
        </p>
        {expired && (
          <p role="status" className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[13px] text-amber-800">
            Your session ended — you were inactive for 30 minutes or signed out elsewhere. Please sign in again.
          </p>
        )}

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div className="login-rise" style={rise(4)}>
            <label htmlFor="login-email" className="mb-1.5 block text-[13px] font-semibold" style={{ color: INK }}>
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
                placeholder="name@company.com or E002"
                className="w-full bg-transparent text-sm outline-none placeholder:text-gray-400"
                style={{ color: INK }}
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
              />
            </div>
          </div>

          <div className="login-rise" style={rise(5)}>
            <label htmlFor="login-password" className="mb-1.5 block text-[13px] font-semibold" style={{ color: INK }}>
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
                placeholder="Enter your password"
                className="w-full bg-transparent text-sm outline-none placeholder:text-gray-400"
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

          <div className="login-rise flex items-center justify-between gap-3" style={rise(6)}>
            <label className="flex cursor-pointer select-none items-center gap-2 text-[13px] font-medium" style={{ color: INK }}>
              <input
                type="checkbox"
                checked={remember}
                onChange={(e) => setRemember(e.target.checked)}
                className="h-4 w-4 cursor-pointer rounded border-gray-300"
                style={{ accentColor: BLUE }}
              />
              Remember me
            </label>
            <Link
              href="/forgot-password"
              className="text-[13px] font-semibold transition hover:underline"
              style={{ color: LINK }}
            >
              Forgot password
            </Link>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="login-rise login-shine group relative flex h-12 w-full items-center justify-center gap-2 overflow-hidden rounded-xl text-sm font-semibold text-white shadow-[0_12px_28px_-12px_rgba(12,78,163,0.95),inset_0_1px_0_rgba(255,255,255,0.25)] transition hover:-translate-y-px hover:brightness-110 active:translate-y-0 disabled:pointer-events-none disabled:opacity-70"
            style={rise(7, { background: `linear-gradient(135deg, #3b92f0, ${BLUE} 60%, #155a9e)` })}
          >
            {loading && (
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" className="animate-spin">
                <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.3" strokeWidth="2.5" />
                <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
              </svg>
            )}
            {loading ? 'Signing in…' : 'Log In'}
            {!loading && (
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="transition group-hover:translate-x-0.5">
                <path d="M5 12h14" />
                <path d="m13 6 6 6-6 6" />
              </svg>
            )}
          </button>
        </form>

        <p className="login-rise mt-6 border-t border-[#d6e4f5] pt-5 text-center text-xs leading-5" style={rise(8, { color: FAINT })}>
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
        .login-sweep { border-radius: inherit; transform: translateX(-110%); background: linear-gradient(105deg, transparent 30%, rgba(147,197,253,0.28) 47%, rgba(255,255,255,0.55) 50%, rgba(147,197,253,0.28) 53%, transparent 70%); animation: login-sweep 1.3s cubic-bezier(0.4, 0, 0.2, 1) 850ms forwards; }
        @keyframes login-sweep { to { transform: translateX(110%); } }
        .login-card-ring::after { content: ''; position: absolute; inset: 0; border-radius: inherit; padding: 1px; pointer-events: none; z-index: 20;
          background: linear-gradient(140deg, rgba(255,255,255,0.9), rgba(147,197,253,0.35) 40%, rgba(255,255,255,0.05) 70%, rgba(103,232,249,0.4));
          -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0); -webkit-mask-composite: xor; mask-composite: exclude; }
        .login-shine::before { content: ''; position: absolute; inset: 0; transform: translateX(-120%);
          background: linear-gradient(105deg, transparent 35%, rgba(255,255,255,0.35) 50%, transparent 65%); }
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
        @keyframes login-bar { from { transform: scaleX(0); } to { transform: scaleX(1); } }
        .login-bar { transform-origin: left center; animation: login-bar linear forwards; }
        @media (prefers-reduced-motion: reduce) { .login-card-in { animation: none; } .login-shine::before { display: none; } .login-unit-dot { animation: none; } .login-rise, .login-pop, .login-slide-in, .login-tag-in { animation: none; } .login-sweep { display: none; } .login-track { transition: none; } .login-bar { animation: none; } }
      `}</style>
    </div>
  );
}

/**
 * Backdrop: the circuit field with module tags and SUKI HRMS lit in the
 * cells (sample data only — this page is public).
 */
function LoginBackdrop() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0">
      <PayrollCircuitField className="!absolute inset-0" colors={['#3b82f6', '#22d3ee']} />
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
    dark: true,
    tag: 'A DAY ON SUKI HRMS',
    ms: 13200,
    title: 'From punch to payslip,',
    accent: 'in one run.',
    sub: 'People punch in, HR approves, payroll runs and the salary lands — on one platform.',
  },
  {
    key: 'payslip',
    dark: false,
    tag: `PAYROLL RUN · ${PAY_MONTH}`,
    ms: 10500,
    title: 'Every payslip,',
    accent: 'right the first time.',
    sub: 'Attendance, leave, overtime, loans and statutory flow straight into payroll.',
  },
  {
    key: 'units',
    dark: false,
    tag: `${MODULES.length} MODULES · ONE LOGIN`,
    ms: 10500,
    title: 'Seamless, intuitive &',
    accent: 'cloud-based HR.',
    sub: 'Attendance, leave, payroll, learning and approvals — one workspace for your whole team.',
  },
] as const;
/** How long the track takes to glide; the slide that left stays mounted this long. */
const SLIDE_MS = 900;

/** Left half of the card: logo, then three designs that slide sideways on their own. */
function BrandPanel() {
  const reduced = useReducedMotion();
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
  // The office slide paints the whole panel dark, so the logo, tag, footer and picker turn white on it.
  const dark = SLIDES[index].dark;

  return (
    <aside
      className="relative hidden min-h-0 flex-col gap-4 overflow-hidden border-r border-[#c9dcf3] p-8 md:flex lg:p-9"
      style={{ background: 'linear-gradient(160deg, rgba(255,255,255,0.6) 0%, rgba(255,255,255,0.08) 100%)' }}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => {
        setPaused(false);
        setRun((r) => r + 1);
      }}
    >
      <div aria-hidden className="absolute -right-24 -top-24 h-72 w-72 rounded-full bg-[#2090ff]/10 blur-2xl" />
      <div aria-hidden className="absolute -bottom-28 -left-20 h-80 w-80 rounded-full bg-[#06b6d4]/10 blur-2xl" />
      <div
        aria-hidden
        className="absolute inset-0 opacity-60"
        style={{
          backgroundImage: 'radial-gradient(rgba(29,111,191,0.16) 1px, transparent 1px)',
          backgroundSize: '18px 18px',
          maskImage: 'radial-gradient(ellipse 80% 60% at 70% 20%, #000 10%, transparent 70%)',
          WebkitMaskImage: 'radial-gradient(ellipse 80% 60% at 70% 20%, #000 10%, transparent 70%)',
        }}
      />

      {/* The office slide's stage: the whole panel, dark. It rides with the track, so it leaves with its slide. */}
      {SLIDES.map(
        (slide, i) =>
          slide.dark && (
            <div
              key={slide.key}
              aria-hidden
              className="login-track absolute inset-0"
              style={{
                transform: `translateX(${(i - index) * 100}%)`,
                background: 'radial-gradient(120% 75% at 50% 0%, #0d3684 0%, #071d4d 48%, #030c26 100%)',
              }}
            >
              <div
                className="absolute inset-0 opacity-70"
                style={{
                  backgroundImage: 'radial-gradient(rgba(125,211,252,0.22) 1px, transparent 1px)',
                  backgroundSize: '18px 18px',
                  maskImage: 'radial-gradient(ellipse 85% 55% at 60% 12%, #000 10%, transparent 72%)',
                  WebkitMaskImage: 'radial-gradient(ellipse 85% 55% at 60% 12%, #000 10%, transparent 72%)',
                }}
              />
              <div className="absolute -bottom-24 left-1/2 h-56 w-[120%] -translate-x-1/2 rounded-full bg-[#22d3ee]/10 blur-3xl" />
            </div>
          ),
      )}

      <div className="relative flex shrink-0 items-center justify-between gap-3">
        {/* Two wordmarks, cross-faded: the light-surface one and the dark-surface one. */}
        <div className="login-rise relative h-11 shrink-0" style={rise(0)}>
          <SukiHrmsWordmark
            accent="#2090FF"
            gradient="light"
            style={{ ...LOGIN_LOGO_GRADIENT, opacity: dark ? 0 : 1 }}
            className="h-11 w-auto text-[#2090FF] transition-opacity duration-700"
          />
          <SukiHrmsWordmark
            accent="#2090FF"
            gradient
            title=""
            style={{ ...LOGIN_LOGO_GRADIENT, '--logo-grad-1': '#3b9bff', opacity: dark ? 1 : 0 } as React.CSSProperties}
            className="absolute inset-0 h-11 w-auto text-white transition-opacity duration-700"
          />
        </div>
        <span
          className={`login-rise flex min-w-0 items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[10px] font-semibold tracking-[0.08em] transition-colors duration-700 ${dark ? 'border-white/25 bg-white/10 text-white' : 'border-[#c9dcf3] bg-white/70 text-[#1d6fbf]'}`}
          style={rise(1)}
        >
          <span className="login-unit-dot h-1.5 w-1.5 shrink-0 rounded-full bg-[#22d3ee]" />
          <span key={index} className={`truncate ${moved ? 'login-tag-in' : ''}`}>{SLIDES[index].tag}</span>
        </span>
      </div>

      {/* The slides. The viewport runs edge to edge so a slide leaves at the panel's edge, not at its padding. */}
      <div className="relative -mx-8 min-h-0 flex-1 overflow-hidden lg:-mx-9">
        <div className="login-track flex h-full" style={{ transform: `translateX(-${index * 100}%)` }}>
          {SLIDES.map((slide, i) => {
            const shown = i === index || i === leaving;
            return (
              <div key={slide.key} aria-hidden={i !== index} className="flex h-full w-full shrink-0 flex-col gap-4 px-8 pb-3 lg:px-9">
                {shown && (
                  <>
                    <div className={`${enter} shrink-0`} style={moved ? vars(0) : rise(1)}>
                      <h2 className="text-[24px] font-bold leading-[1.12] tracking-[-0.025em] lg:text-[28px]" style={{ color: slide.dark ? '#ffffff' : INK }}>
                        {slide.title}{' '}
                        <span className="whitespace-nowrap bg-clip-text text-transparent" style={{ backgroundImage: slide.dark ? 'linear-gradient(90deg, #ffffff, #a5f3fc)' : 'linear-gradient(90deg, #1d6fbf, #0891b2)' }}>
                          {slide.accent}
                        </span>
                      </h2>
                      {/* The units slide gives the line's room to the picture unless the card is tall. */}
                      <p className={`mt-2 max-w-[440px] text-[13px] leading-5 ${slide.key === 'units' ? 'hidden [@media(min-height:1000px)]:block' : ''}`} style={{ color: slide.dark ? 'rgba(255,255,255,0.82)' : MUTED }}>
                        {slide.sub}
                      </p>
                    </div>

                    {slide.key === 'office' && (
                      /* People using the HRMS: punch in, HR approves, payroll prints, salary credited. */
                      <div className={`${pop} flex min-h-0 flex-1`} style={vars(1)}>
                        <HrmsOfficeScene bare className="min-h-0 flex-1" month={PAY_MONTH} delay={sceneDelay} />
                      </div>
                    )}

                    {slide.key === 'payslip' && (
                      /* HRMS inputs feed the printer, which prints sample payslips one by one. */
                      <div className={`${pop} flex min-h-0 flex-1`} style={vars(1)}>
                        <PayslipPrinter className="min-h-0 flex-1" month={PAY_MONTH} delay={sceneDelay} hold={3600} />
                      </div>
                    )}

                    {slide.key === 'units' && (
                      <>
                        {/* The picture takes the panel's full width; -mb pulls the units box up under its floor shadow. */}
                        <div className={`${pop} -mb-1 flex min-h-0 flex-1 items-center justify-center`} style={vars(1)}>
                          <HrIllustration className="h-full w-full" />
                        </div>
                        {/* Our HRMS, unit by unit: every module as a live widget, rotating. */}
                        <div
                          className={`${enter} shrink-0 overflow-hidden rounded-2xl border border-[#0b2a5c] p-2 shadow-[0_14px_28px_-20px_rgba(2,12,40,0.85),inset_0_1px_0_rgba(255,255,255,0.06)]`}
                          style={{ ...vars(2), background: 'linear-gradient(160deg, #04102e 0%, #061b45 100%)' }}
                        >
                          <div className="mb-1 flex items-center justify-between px-1 font-mono text-[10px] leading-4 tracking-[0.08em]">
                            <span className="flex items-center gap-1.5 font-bold text-[#a5f3fc]">
                              <span className="login-unit-dot h-1.5 w-1.5 rounded-full bg-[#22d3ee]" />
                              SUKI HRMS · UNITS AT WORK
                            </span>
                            <span className="text-[#93b4e0]">{MODULES.length} MODULES</span>
                          </div>
                          <div className="h-[84px] w-full cursor-pointer">
                            <HrmsModuleDeck colors={['#3b82f6', '#22d3ee']} delay={sceneDelay} />
                          </div>
                        </div>
                      </>
                    )}
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div className="login-rise relative flex shrink-0 items-center justify-between gap-3" style={rise(7)}>
        <p className="flex items-center gap-1.5 text-[11px] transition-colors duration-700" style={{ color: dark ? 'rgba(255,255,255,0.78)' : FAINT }}>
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
              <span
                className={`relative block h-1.5 overflow-hidden rounded-full transition-all duration-500 ${
                  i === index ? `w-8 ${dark ? 'bg-white/25' : 'bg-[#1d6fbf]/20'}` : `w-1.5 ${dark ? 'bg-white/45 group-hover:bg-white/80' : 'bg-[#1d6fbf]/30 group-hover:bg-[#1d6fbf]/60'}`
                }`}
              >
                {i === index && (
                  <span
                    key={`${index}-${run}`}
                    className={`absolute inset-0 rounded-full ${dark ? 'bg-white' : 'bg-[#1d6fbf]'} ${reduced ? '' : 'login-bar'}`}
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
