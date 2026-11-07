/**
 * Reset password — /reset-password?token=...
 * Validates the token on load (GET /api/auth/reset-password), then lets the
 * user set a new password (POST). Wrapped in Suspense because
 * useSearchParams forces client rendering up to the nearest boundary — same
 * pattern as the ESS announcements page's deep-link handling.
 */

'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Eye, EyeOff } from 'lucide-react';
import { SukiHrmsWordmark } from '@/components/ui/SukiHrmsWordmark';

function VisibilityToggle({ shown, onToggle, label }: { shown: boolean; onToggle: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={shown ? `Hide ${label}` : `Show ${label}`}
      className="shrink-0 p-0.5 transition hover:opacity-70"
      style={{ color: MUTED }}
    >
      {shown ? <EyeOff size={16} /> : <Eye size={16} />}
    </button>
  );
}

const BLUE = '#1d6fbf';
const INK = '#1f2a37';
const MUTED = '#6b7280';
const LOGIN_LOGO_GRADIENT = {
  '--logo-grad-1': '#071c58',
  '--logo-grad-2': '#208bf8',
  '--logo-grad-3': '#bfecff',
} as React.CSSProperties;

type TokenState = 'checking' | 'valid' | 'invalid';

function ResetPasswordForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get('token') ?? '';

  const [tokenState, setTokenState] = useState<TokenState>('checking');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!token) {
      // A link with no token is invalid outright — nothing to verify.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setTokenState('invalid');
      return;
    }
    fetch(`/api/auth/reset-password?token=${encodeURIComponent(token)}`)
      .then((res) => res.json())
      .then((data) => setTokenState(data.valid ? 'valid' : 'invalid'))
      .catch(() => setTokenState('invalid'));
  }, [token]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (password.length < 10) {
      setError('Password must be at least 10 characters');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error ?? 'Could not reset your password. Please try again.');
      }
      setDone(true);
      setTimeout(() => router.push('/login'), 2500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  };

  const field =
    'flex h-12 w-full items-center gap-3 rounded-lg border border-gray-200 bg-white px-3.5 transition focus-within:border-[#1d6fbf] focus-within:ring-2 focus-within:ring-[#1d6fbf]/15';

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#e8edf2] p-4">
      <div className="w-full max-w-[420px] rounded-[28px] bg-white p-8 shadow-[0_20px_60px_-30px_rgba(15,23,42,0.35)] sm:p-10">
        <SukiHrmsWordmark
          accent="#2090FF"
          gradient="light"
          style={LOGIN_LOGO_GRADIENT}
          className="mb-8 h-14 w-auto self-start text-[#2090FF]"
        />

        {tokenState === 'checking' ? (
          <p className="text-sm" style={{ color: MUTED }}>Checking your link…</p>
        ) : tokenState === 'invalid' ? (
          <>
            <h1 className="text-[22px] font-bold tracking-tight" style={{ color: INK }}>
              This link is invalid or expired
            </h1>
            <p className="mt-2 text-sm" style={{ color: MUTED }}>
              Reset links are only valid for 1 hour, and only once. Request a new one and try again.
            </p>
            <Link
              href="/forgot-password"
              className="mt-6 inline-flex h-12 w-full items-center justify-center rounded-lg text-sm font-semibold text-white transition hover:brightness-105"
              style={{ background: BLUE }}
            >
              Request a new link
            </Link>
          </>
        ) : done ? (
          <>
            <h1 className="text-[22px] font-bold tracking-tight" style={{ color: INK }}>
              Password reset
            </h1>
            <p className="mt-2 text-sm" style={{ color: MUTED }}>
              Your password has been updated. Taking you to login…
            </p>
          </>
        ) : (
          <>
            <h1 className="text-[22px] font-bold tracking-tight" style={{ color: INK }}>
              Set a new password
            </h1>
            <p className="mt-1.5 text-sm" style={{ color: MUTED }}>
              Choose a new password for your account.
            </p>

            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              <div>
                <label htmlFor="new-password" className="mb-1.5 block text-[13px] font-semibold" style={{ color: INK }}>
                  New password
                </label>
                <div className={field}>
                  <input
                    id="new-password"
                    type={showNew ? 'text' : 'password'}
                    required
                    minLength={10}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="At least 8 characters"
                    className="w-full bg-transparent text-sm outline-none placeholder:text-gray-400"
                    style={{ color: INK }}
                    autoComplete="new-password"
                    autoFocus
                  />
                  <VisibilityToggle shown={showNew} onToggle={() => setShowNew((v) => !v)} label="password" />
                </div>
              </div>

              <div>
                <label htmlFor="confirm-password" className="mb-1.5 block text-[13px] font-semibold" style={{ color: INK }}>
                  Confirm password
                </label>
                <div className={field}>
                  <input
                    id="confirm-password"
                    type={showConfirm ? 'text' : 'password'}
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter your new password"
                    className="w-full bg-transparent text-sm outline-none placeholder:text-gray-400"
                    style={{ color: INK }}
                    autoComplete="new-password"
                  />
                  <VisibilityToggle shown={showConfirm} onToggle={() => setShowConfirm((v) => !v)} label="confirm password" />
                </div>
              </div>

              {error && <p className="text-[13px]" style={{ color: '#dc2626' }}>{error}</p>}

              <button
                type="submit"
                disabled={loading}
                className="h-12 w-full rounded-lg text-sm font-semibold text-white transition hover:brightness-105 disabled:opacity-60"
                style={{ background: BLUE }}
              >
                {loading ? 'Saving…' : 'Reset password'}
              </button>
            </form>
          </>
        )}

        {!done && (
          <p className="mt-8 text-center text-[13px]" style={{ color: MUTED }}>
            <Link href="/login" className="font-semibold hover:underline" style={{ color: BLUE }}>
              Back to login
            </Link>
          </p>
        )}
      </div>
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<div className="flex min-h-screen items-center justify-center bg-[#e8edf2]" />}>
      <ResetPasswordForm />
    </Suspense>
  );
}
