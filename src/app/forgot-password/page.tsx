/**
 * Forgot password — /forgot-password
 * Collects an email and asks the server to send a reset link. The response
 * is intentionally the same whether or not the email matches an account —
 * see POST /api/auth/forgot-password.
 */

'use client';

import { useState } from 'react';
import Link from 'next/link';
import { AuthShell } from '@/components/auth/AuthShell';
import { AuthHeader, authField, authInput, authPrimary, AUTH_INK, AUTH_MUTED, AUTH_LINK, IconTile, MailIcon } from '@/components/auth/authStyles';

const INK = AUTH_INK;
const MUTED = AUTH_MUTED;
const LINK = AUTH_LINK;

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

  const field = authField;

  return (
    <AuthShell>

        {sent ? (
          <>
            <AuthHeader title="Check your email" subtitle="We've sent a reset link if the account exists." />
            <p className="mt-5 text-center text-xs" style={{ color: MUTED }}>
              If an account exists for <span style={{ color: INK }}>{email}</span>, a password reset link
              has been sent. The link is valid for 1 hour.
            </p>
          </>
        ) : (
          <>
            <AuthHeader title="Forgot your password?" subtitle="Enter your email and we'll send you a reset link." />

            <form onSubmit={handleSubmit} className="mt-7 space-y-3.5">
              <div>
                <div className={field}>
                  <IconTile><MailIcon /></IconTile>
                  <input
                    id="forgot-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="Enter your email address"
                    aria-label="Email"
                    className={authInput}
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
                className={authPrimary.className}
                style={authPrimary.style}
              >
                {loading ? 'Sending…' : 'Send reset link'}
              </button>
            </form>
          </>
        )}

        <p className="mt-6 text-center text-xs" style={{ color: MUTED }}>
          <Link href="/login" className="font-semibold hover:underline" style={{ color: LINK }}>
            Back to login
          </Link>
        </p>
    </AuthShell>
  );
}
