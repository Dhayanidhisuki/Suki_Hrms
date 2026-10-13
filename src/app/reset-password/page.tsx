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
import { AuthShell } from '@/components/auth/AuthShell';
import { AuthHeader, authField, authInput, authPrimary, AUTH_INK, AUTH_MUTED, AUTH_LINK, IconTile, LockIcon } from '@/components/auth/authStyles';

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

const INK = AUTH_INK;
const MUTED = AUTH_MUTED;
const LINK = AUTH_LINK;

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

    if (password.length < 8) {
      setError('Password must be at least 8 characters');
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

  const field = authField;

  return (
    <AuthShell>

        {tokenState === 'checking' ? (
          <p className="text-center text-sm" style={{ color: MUTED }}>Checking your link…</p>
        ) : tokenState === 'invalid' ? (
          <>
            <AuthHeader title="This link is invalid or expired" subtitle="Reset links are valid for 1 hour, and only once." />
            <p className="mt-5 text-center text-xs" style={{ color: MUTED }}>
              Request a new one and try again.
            </p>
            <Link
              href="/forgot-password"
              className={`mt-6 inline-flex items-center justify-center ${authPrimary.className}`}
              style={authPrimary.style}
            >
              Request a new link
            </Link>
          </>
        ) : done ? (
          <AuthHeader title="Password reset" subtitle="Your password has been updated. Taking you to login…" />
        ) : (
          <>
            <AuthHeader title="Set a new password" subtitle="Choose a new password for your account." />

            <form onSubmit={handleSubmit} className="mt-7 space-y-3.5">
              <div>
                <div className={field}>
                  <IconTile><LockIcon /></IconTile>
                  <input
                    id="new-password"
                    type={showNew ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="New password (at least 8 characters)"
                    aria-label="New password"
                    className={authInput}
                    style={{ color: INK }}
                    autoComplete="new-password"
                    autoFocus
                  />
                  <VisibilityToggle shown={showNew} onToggle={() => setShowNew((v) => !v)} label="password" />
                </div>
              </div>

              <div>
                <div className={field}>
                  <IconTile><LockIcon /></IconTile>
                  <input
                    id="confirm-password"
                    type={showConfirm ? 'text' : 'password'}
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Confirm new password"
                    aria-label="Confirm password"
                    className={authInput}
                    style={{ color: INK }}
                    autoComplete="new-password"
                  />
                  <VisibilityToggle shown={showConfirm} onToggle={() => setShowConfirm((v) => !v)} label="confirm password" />
                </div>
              </div>

              {error && <p className="text-center text-xs" style={{ color: '#dc2626' }}>{error}</p>}

              <button
                type="submit"
                disabled={loading}
                className={authPrimary.className}
                style={authPrimary.style}
              >
                {loading ? 'Saving…' : 'Reset password'}
              </button>
            </form>
          </>
        )}

        {!done && (
          <p className="mt-6 text-center text-xs" style={{ color: MUTED }}>
            <Link href="/login" className="font-semibold hover:underline" style={{ color: LINK }}>
              Back to login
            </Link>
          </p>
        )}
    </AuthShell>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<AuthShell><div /></AuthShell>}>
      <ResetPasswordForm />
    </Suspense>
  );
}
