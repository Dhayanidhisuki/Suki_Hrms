/**
 * Forgot password — /forgot-password
 * Collects an email and asks the server to send a reset link. The response
 * is intentionally the same whether or not the email matches an account —
 * see POST /api/auth/forgot-password.
 */

'use client';

import { useState } from 'react';
import Link from 'next/link';
import { SukiHrmsWordmark } from '@/components/ui/SukiHrmsWordmark';

const BLUE = '#1d6fbf';
const INK = '#1f2a37';
const MUTED = '#6b7280';
const LOGIN_LOGO_GRADIENT = {
  '--logo-grad-1': '#071c58',
  '--logo-grad-2': '#208bf8',
  '--logo-grad-3': '#bfecff',
} as React.CSSProperties;

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error ?? 'Something went wrong. Please try again.');
      }
      setSent(true);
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

        {sent ? (
          <>
            <h1 className="text-[22px] font-bold tracking-tight" style={{ color: INK }}>
              Check your email
            </h1>
            <p className="mt-2 text-sm" style={{ color: MUTED }}>
              If an account exists for <span style={{ color: INK }}>{email}</span>, a password reset link
              has been sent. The link is valid for 1 hour.
            </p>
          </>
        ) : (
          <>
            <h1 className="text-[22px] font-bold tracking-tight" style={{ color: INK }}>
              Forgot your password?
            </h1>
            <p className="mt-1.5 text-sm" style={{ color: MUTED }}>
              Enter your email and we&apos;ll send you a link to reset it.
            </p>

            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              <div>
                <label htmlFor="forgot-email" className="mb-1.5 block text-[13px] font-semibold" style={{ color: INK }}>
                  Email
                </label>
                <div className={field}>
                  <input
                    id="forgot-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="Enter your email"
                    className="w-full bg-transparent text-sm outline-none placeholder:text-gray-400"
                    style={{ color: INK }}
                    autoComplete="email"
                    autoFocus
                  />
                </div>
              </div>

              {error && <p className="text-[13px]" style={{ color: '#dc2626' }}>{error}</p>}

              <button
                type="submit"
                disabled={loading}
                className="h-12 w-full rounded-lg text-sm font-semibold text-white transition hover:brightness-105 disabled:opacity-60"
                style={{ background: BLUE }}
              >
                {loading ? 'Sending…' : 'Send reset link'}
              </button>
            </form>
          </>
        )}

        <p className="mt-8 text-center text-[13px]" style={{ color: MUTED }}>
          <Link href="/login" className="font-semibold hover:underline" style={{ color: BLUE }}>
            Back to login
          </Link>
        </p>
      </div>
    </div>
  );
}
