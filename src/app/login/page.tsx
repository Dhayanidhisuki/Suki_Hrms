/**
 * Login page — /login
 * Email-or-Emp-ID + password form (Emp ID sign-in added 2026-11-20). On success, redirects to home.
 *
 * Animated GradientWaves backdrop (React Bits) on deep navy with a wide
 * two-column card: brand panel (headline, animated HR scene from
 * ./HrIllustration, module chips) on the left, sign-in form on the right; the
 * Log In button carries a periodic shimmer.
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
import GradientWaves from '@/components/ui/GradientWaves';
import { HrIllustration } from './HrIllustration';
import AssistantRobot from '@/components/assistant/AssistantRobot';
import OnDutyLocationSender from '@/components/tracking/OnDutyLocationSender';

const BLUE = '#1d6fbf';
const INK = '#1f2a37';
const MUTED = '#6b7280';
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
      router.push('/');
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  };

  const field =
    'group/field flex h-12 w-full items-center gap-3 rounded-xl border border-gray-200 bg-gray-50/70 px-3.5 text-gray-400 transition hover:border-gray-300 focus-within:border-[#1d6fbf] focus-within:bg-white focus-within:text-[#1d6fbf] focus-within:ring-4 focus-within:ring-[#1d6fbf]/10';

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
      <section className="login-card-in login-card-ring relative z-10 grid max-h-[calc(100dvh-2rem)] w-full max-w-[520px] overflow-hidden rounded-[28px] bg-white shadow-[0_40px_100px_-24px_rgba(2,12,40,0.75),0_0_0_1px_rgba(255,255,255,0.08)] md:h-[min(calc(100dvh-4rem),820px)] md:max-w-[1360px] md:grid-cols-[1.05fr_1fr] lg:w-[71vw]">
        <BrandPanel />

        <div className="flex min-h-0 flex-col overflow-y-auto bg-white px-8 py-8 sm:px-12 sm:py-10 lg:px-16">
        <div className="m-auto flex w-full max-w-[420px] flex-col">
        <SukiHrmsWordmark
          accent="#2090FF"
          gradient="light"
          style={LOGIN_LOGO_GRADIENT}
          className="mb-6 h-14 w-auto self-start text-[#2090FF] md:hidden"
        />
        <span className="mb-3 inline-flex items-center gap-1.5 self-start rounded-full border border-[#1d6fbf]/15 bg-[#1d6fbf]/[0.06] px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.08em]" style={{ color: BLUE }}>
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 shadow-[0_0_0_3px_rgba(16,185,129,0.18)]" />
          Welcome back
        </span>
        <h1 className="text-[30px] font-bold leading-tight tracking-[-0.02em]" style={{ color: INK }}>
          Log in to your account
        </h1>
        <p className="mt-2 text-sm" style={{ color: MUTED }}>
          Enter your work email or Emp ID and your password to continue.
        </p>
        {expired && (
          <p role="status" className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[13px] text-amber-800">
            Your session ended — you were inactive for 30 minutes or signed out elsewhere. Please sign in again.
          </p>
        )}

        <form onSubmit={handleSubmit} className="mt-7 space-y-5">
          <div>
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

          <div>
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

          <div className="flex items-center justify-between gap-3">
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
              style={{ color: BLUE }}
            >
              Forgot password
            </Link>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="login-shine group relative flex h-12 w-full items-center justify-center gap-2 overflow-hidden rounded-xl text-sm font-semibold text-white shadow-[0_12px_28px_-12px_rgba(12,78,163,0.95),inset_0_1px_0_rgba(255,255,255,0.25)] transition hover:-translate-y-px hover:brightness-110 active:translate-y-0 disabled:pointer-events-none disabled:opacity-70"
            style={{ background: `linear-gradient(135deg, #3b92f0, ${BLUE} 60%, #155a9e)` }}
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

        <p className="mt-8 border-t border-gray-100 pt-6 text-center text-xs leading-5" style={{ color: '#9ca3af' }}>
        By signing in, you agree to your organisation&apos;s{' '}
        <button
          type="button"
          onClick={() => toast.info('Your organisation’s HR policy applies. Contact your administrator for the terms of use.')}
          className="font-medium underline underline-offset-2"
          style={{ color: BLUE }}
        >
          Terms of Use
        </button>
        </p>
        </div>
        </div>
      </section>

      <style>{`
        @keyframes login-card-in { from { opacity: 0; transform: translateY(16px) scale(0.98); } to { opacity: 1; transform: none; } }
        .login-card-in { animation: login-card-in 600ms cubic-bezier(0.2, 0.8, 0.2, 1) both; }
        .login-card-ring::after { content: ''; position: absolute; inset: 0; border-radius: inherit; padding: 1px; pointer-events: none; z-index: 20;
          background: linear-gradient(140deg, rgba(255,255,255,0.9), rgba(147,197,253,0.35) 40%, rgba(255,255,255,0.05) 70%, rgba(103,232,249,0.4));
          -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0); -webkit-mask-composite: xor; mask-composite: exclude; }
        .login-shine::before { content: ''; position: absolute; inset: 0; transform: translateX(-120%);
          background: linear-gradient(105deg, transparent 35%, rgba(255,255,255,0.35) 50%, transparent 65%); }
        @keyframes login-shine { 0%, 70% { transform: translateX(-120%); } 100% { transform: translateX(120%); } }
        .login-shine::before { animation: login-shine 4s ease-in-out 1.2s infinite; }
        .login-shine:hover::before { animation-duration: 1.4s; }
        .login-tile { transition: transform 200ms ease, box-shadow 200ms ease, border-color 200ms ease; }
        .login-tile:hover { transform: translateY(-2px); box-shadow: 0 14px 28px -16px rgba(12,78,163,0.45); border-color: rgba(29,111,191,0.18); }
        @media (prefers-reduced-motion: reduce) { .login-card-in { animation: none; } .login-shine::before { display: none; } .login-tile:hover { transform: none; } }
      `}</style>
    </div>
  );
}

/**
 * Backdrop: animated gradient waves only.
 */
function LoginBackdrop() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0">
      <GradientWaves
        className="!absolute inset-0"
        horizonColor="#06b6d4"
        waveColor="#3b82f6"
        crestColor="#ffffff"
        speed={0.25}
        amplitude={2.2}
        relief={1}
        lightAngle={130}
        mouseInteraction
        swellOnClick
        waveScale={0.5}
        swell={30}
        turbulence={16}
      />
    </div>
  );
}

/** Left half of the card: logo, pitch, animated HR scene and the four core modules. */
function BrandPanel() {
  const modules = [
    { icon: 'users', name: 'Employees', hint: 'Profiles, documents & lifecycle', tint: 'linear-gradient(135deg, #3b92f0, #1d6fbf)' },
    { icon: 'clock', name: 'Workforce', hint: 'Attendance, shifts & leave', tint: 'linear-gradient(135deg, #22d3ee, #0891b2)' },
    { icon: 'wallet', name: 'Payroll', hint: 'Salary runs & statutory', tint: 'linear-gradient(135deg, #818cf8, #4f46e5)' },
    { icon: 'check', name: 'Approvals', hint: 'One inbox for every request', tint: 'linear-gradient(135deg, #34d399, #059669)' },
  ] as const;

  return (
    <aside
      className="relative hidden min-h-0 flex-col gap-5 overflow-hidden border-r border-[#dbe7f6] p-10 md:flex lg:p-12"
      style={{ background: 'linear-gradient(160deg, #f3f8ff 0%, #e3eefc 100%)' }}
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

      <SukiHrmsWordmark
        accent="#2090FF"
        gradient="light"
        style={LOGIN_LOGO_GRADIENT}
        className="relative h-14 w-auto shrink-0 self-start text-[#2090FF]"
      />

      <div className="relative shrink-0">
        <h2 className="text-[28px] font-bold leading-[1.12] tracking-[-0.025em] lg:text-[34px]" style={{ color: INK }}>
          Seamless, intuitive &amp;{' '}
          <span className="whitespace-nowrap bg-clip-text text-transparent" style={{ backgroundImage: 'linear-gradient(90deg, #1d6fbf, #0891b2)' }}>
            cloud-based HR.
          </span>
        </h2>
        <p className="mt-2 max-w-[440px] text-sm leading-6" style={{ color: MUTED }}>
          Attendance, leave, payroll and approvals — one workspace for your whole team.
        </p>
      </div>

      <div className="relative flex min-h-0 flex-1 items-center justify-center">
        <HrIllustration className="h-full max-h-[400px] w-full" />
        {/* Pluto, the in-app assistant, says hello */}
        <AssistantRobot forceMood="wave" className="pointer-events-none absolute bottom-0 right-0 h-32 w-32 lg:h-36 lg:w-36" />
      </div>

      <div className="relative grid shrink-0 grid-cols-2 gap-2">
        {modules.map((m) => (
          <div key={m.name} title={m.hint} className="login-tile flex items-center gap-2 rounded-xl border border-white bg-white/80 px-2.5 py-2 shadow-[0_6px_18px_-12px_rgba(12,78,163,0.35)] backdrop-blur-sm">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.3)]" style={{ background: m.tint }}>
              <ModuleIcon name={m.icon} />
            </span>
            <span className="min-w-0 leading-tight">
              <span className="block truncate text-[12px] font-semibold" style={{ color: INK }}>{m.name}</span>
              <span className="block truncate text-[10.5px]" style={{ color: MUTED }}>{m.hint}</span>
            </span>
          </div>
        ))}
      </div>

      <p className="relative shrink-0 flex items-center gap-1.5 text-[11px]" style={{ color: '#9ca3af' }}>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z" />
          <path d="m9 12 2 2 4-4" />
        </svg>
        © {new Date().getFullYear()} Suki HRMS · Secure sign-in
      </p>
    </aside>
  );
}

function ModuleIcon({ name }: { name: 'clock' | 'wallet' | 'check' | 'users' }) {
  const common = { width: 15, height: 15, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  if (name === 'clock') return <svg {...common}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>;
  if (name === 'wallet') return <svg {...common}><rect x="3" y="6" width="18" height="13" rx="2" /><path d="M16 12h2" /><path d="M3 10h18" /></svg>;
  if (name === 'check') return <svg {...common}><circle cx="12" cy="12" r="9" /><path d="m8 12 3 3 5-6" /></svg>;
  return <svg {...common}><circle cx="9" cy="8" r="3" /><path d="M3 20a6 6 0 0 1 12 0" /><path d="M16 5a3 3 0 0 1 0 6" /><path d="M18 20a6 6 0 0 0-3-5.2" /></svg>;
}
