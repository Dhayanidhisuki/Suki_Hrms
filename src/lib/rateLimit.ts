/**
 * In-memory rate limiting and login lockout (security audit 2026-11-07, M2).
 *
 * Each install runs one Node process per server, so a process-local map is
 * enough to stop online password guessing and reset-email bombing. Counters
 * reset when the server restarts, which is acceptable for this purpose.
 */

import type { NextRequest } from 'next/server';

interface Bucket { count: number; resetAt: number }
const buckets = new Map<string, Bucket>();

function sweep(now: number) {
  if (buckets.size < 5000) return;
  for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k);
}

/**
 * Count one hit against `key`. Returns { allowed: false, retryAfterSeconds }
 * once more than `limit` hits land inside `windowMs`.
 */
export function hit(key: string, limit: number, windowMs: number): { allowed: boolean; retryAfterSeconds: number } {
  const now = Date.now();
  sweep(now);
  const b = buckets.get(key);
  if (!b || b.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSeconds: 0 };
  }
  b.count += 1;
  if (b.count > limit) return { allowed: false, retryAfterSeconds: Math.ceil((b.resetAt - now) / 1000) };
  return { allowed: true, retryAfterSeconds: 0 };
}

/** Read without counting — is `key` currently over `limit`? */
export function isBlocked(key: string, limit: number): { blocked: boolean; retryAfterSeconds: number } {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || b.resetAt <= now || b.count < limit) return { blocked: false, retryAfterSeconds: 0 };
  return { blocked: true, retryAfterSeconds: Math.ceil((b.resetAt - now) / 1000) };
}

export function reset(key: string) {
  buckets.delete(key);
}

/** Best-effort client IP: the first X-Forwarded-For hop set by the reverse proxy. */
export function clientIp(request: NextRequest): string {
  const xff = request.headers.get('x-forwarded-for');
  if (xff) return xff.split(',')[0]!.trim();
  return request.headers.get('x-real-ip') ?? 'unknown';
}

/** Login policy: 5 wrong passwords per account → 15-minute lock; 30 attempts per IP per 15 minutes. */
export const LOGIN_ACCOUNT_LIMIT = 5;
export const LOGIN_IP_LIMIT = 30;
export const LOGIN_WINDOW_MS = 15 * 60 * 1000;

/** Admin › Users › Unlock: clear the wrong-password lock for this login. */
export function unlockLogin(email: string) {
  reset(`login-acct:${email.trim().toLowerCase()}`);
}

/** Is this login currently locked? (for the Admin › Users screen) */
export function loginLocked(email: string): boolean {
  return isBlocked(`login-acct:${email.trim().toLowerCase()}`, LOGIN_ACCOUNT_LIMIT).blocked;
}
