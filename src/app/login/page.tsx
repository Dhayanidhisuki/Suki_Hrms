/**
 * Login page — /login
 * Email + password form. On success, redirects to home.
 *
 * Rendered inside the shared AuthShell (moving dashboard strip + glass form
 * card), the same frame the forgot/reset password pages use.
 * "Remember for 30 days" extends both the JWT expiry and the cookie max-age.
 */

'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { AuthShell } from '@/components/auth/AuthShell';
import {
  AuthHeader, authField, authInput, authPrimary, authSecondary,
  AUTH_INK, AUTH_MUTED, AUTH_LINK, IconTile, MailIcon, LockIcon,
} from '@/components/auth/authStyles';
import { Checkbox, useToast } from '@/components/ui';
import { clearCurrentUser } from '@/lib/currentUser';

const INK = AUTH_INK;
const MUTED = AUTH_MUTED;
const LINK = AUTH_LINK;

export default function LoginPage() {
  const router = useRouter();
  const toast = useToast();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, remember }),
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

      clearCurrentUser();
      router.push('/');
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  };

  const field =
    'flex h-12 w-full items-center gap-3 rounded-lg border border-gray-200 bg-white px-3.5 transition focus-within:border-[#1d6fbf] focus-within:ring-2 focus-within:ring-[#1d6fbf]/15';

  return (
    <AuthShell>
      <AuthHeader title="Log in to your account" subtitle="Please enter your details" />

      <form onSubmit={handleSubmit} className="mt-7 space-y-3.5">
        <div className={authField}>
          <IconTile><MailIcon /></IconTile>
          <input
            id="login-email"
            type="text"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Enter your email"
            aria-label="Email"
            className={authInput}
            style={{ color: INK }}
            autoComplete="email"
          />
        </div>

        <div className={authField}>
          <IconTile><LockIcon /></IconTile>
          <input
            id="login-password"
            type={showPassword ? 'text' : 'password'}
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Enter your password"
            aria-label="Password"
            className={authInput}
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

        <div className="flex items-center justify-between gap-3">
          <label className="flex cursor-pointer select-none items-center gap-2.5 text-[13px]" style={{ color: MUTED }}>
            <Checkbox checked={remember} onChange={setRemember} />
            Remember for 30 days
          </label>
          <Link href="/forgot-password" className="text-[13px] font-semibold transition hover:underline" style={{ color: LINK }}>
            Forgot password
          </Link>
        </div>

        <button type="submit" disabled={loading} className={authPrimary.className} style={authPrimary.style}>
          {loading ? 'Signing in…' : 'Log In'}
        </button>
      </form>

      <div className="my-5 flex items-center gap-3">
        <span className="h-px flex-1 bg-gray-200" />
        <span className="text-[11px] font-semibold tracking-wide" style={{ color: '#9ca3af' }}>OR</span>
        <span className="h-px flex-1 bg-gray-200" />
      </div>

      <button
        type="button"
        onClick={() => toast.info('SmartCard sign-in is not enabled. Use your email and password.')}
        className={authSecondary}
        style={{ color: INK }}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="5" width="18" height="14" rx="2" />
          <path d="M3 10h18" />
          <path d="M7 15h4" />
        </svg>
        Log in with SmartCard
      </button>

      <p className="mt-6 text-center text-xs leading-5" style={{ color: '#9ca3af' }}>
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
    </AuthShell>
  );
}
