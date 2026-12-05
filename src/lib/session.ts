/**
 * Server-side session checks (security audit 2026-11-07, finding H1).
 *
 * A JWT alone cannot be revoked, so proxy.ts re-checks every signed-in
 * request against the User row:
 *   - the user still exists, is active and not deleted;
 *   - for company users, the company is still active and the role/company in
 *     the token still match the user (a role change forces a fresh sign-in);
 *   - `pv` still matches the current password hash — changing or resetting a
 *     password ends every other session;
 *   - `sv` still matches User.sessionVersion — logout and "log out all
 *     devices" bump it, ending every session of that user everywhere;
 *   - the absolute lifetime since sign-in (`at`) has not passed.
 * Token expiry itself enforces the idle timeout (see IDLE_TIMEOUT_SECONDS).
 *
 * Lookups are cached per user for a few seconds so polling pages do not hit
 * the database on every request.
 */

import { createHash } from 'node:crypto';
import { prisma } from './prisma';
import { ABSOLUTE_SESSION_SECONDS, type TokenPayload } from './jwt';

export const SESSION_COOKIE = 'hrms-token';

/** Short, non-reversible fingerprint of a bcrypt hash — goes into the JWT as `pv`. */
export function passwordFingerprint(passwordHash: string): string {
  return createHash('sha256').update(passwordHash).digest('base64url').slice(0, 16);
}

/**
 * Cookie options for the session cookie. No maxAge/expires: a browser-session
 * cookie, so closing the browser signs the user out. Secure everywhere except
 * a plain-http localhost dev server.
 */
export function sessionCookieOptions(requestUrl?: string) {
  let secure = process.env.NODE_ENV === 'production';
  if (requestUrl) {
    try {
      const u = new URL(requestUrl);
      secure = u.protocol === 'https:' || (process.env.NODE_ENV === 'production' && !isLocalHost(u.hostname));
    } catch { /* keep the default */ }
  }
  return { httpOnly: true, secure, sameSite: 'lax' as const, path: '/' };
}

function isLocalHost(host: string) {
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host.endsWith('.localhost');
}

interface UserState {
  exists: boolean;
  isActive: boolean;
  deleted: boolean;
  isSuperAdmin: boolean;
  roleId: number | null;
  companyId: number | null;
  companyActive: boolean;
  pv: string;
  sv: number;
}

// 30 s (was 5 s, 2026-12-05): with 5 s nearly every user-paced click missed
// the cache and paid 2 sequential lookups. Logout, password change/reset and
// admin user edits/deletes clear a user's entry at once (invalidateSessionCache);
// anything else (e.g. a company switched off) applies within 30 s.
const CACHE_MS = 30_000;
const cache = new Map<number, { at: number; state: UserState }>();
// Bumped on every invalidation: a lookup that started before a logout must not
// put its (now stale) answer back into the cache afterwards.
const generation = new Map<number, number>();

/** Drop a user's cached state — call after logout, password change, deactivation. */
export function invalidateSessionCache(userId: number) {
  cache.delete(userId);
  generation.set(userId, (generation.get(userId) ?? 0) + 1);
}

/**
 * User.sessionVersion is read with raw SQL inside a try/catch so a server
 * whose database has not had migration 20261107120000_security_hardening
 * applied yet still works (every session then counts as version 0).
 */
export async function readSessionVersion(userId: number): Promise<number> {
  try {
    const rows = await prisma.$queryRaw<Array<{ sv: number | null }>>`SELECT [sessionVersion] AS sv FROM [User] WHERE [id] = ${userId}`;
    return Number(rows[0]?.sv ?? 0) || 0;
  } catch {
    return 0;
  }
}

/** Bump User.sessionVersion — every existing session of this user stops working. */
export async function revokeAllSessions(userId: number): Promise<void> {
  try {
    await prisma.$executeRaw`UPDATE [User] SET [sessionVersion] = ISNULL([sessionVersion], 0) + 1 WHERE [id] = ${userId}`;
  } catch (err) {
    console.error('[session] could not bump sessionVersion — has the 20261107120000_security_hardening migration been applied?', err);
  }
  invalidateSessionCache(userId);
}

async function loadUserState(userId: number): Promise<UserState> {
  const hit = cache.get(userId);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.state;
  const gen = generation.get(userId) ?? 0;

  // The user row and sessionVersion don't depend on each other — one round trip, not two.
  const [user, sv] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: {
        isActive: true,
        deletedAt: true,
        isSuperAdmin: true,
        roleId: true,
        companyId: true,
        passwordHash: true,
        company: { select: { isActive: true, deletedAt: true } },
      },
    }),
    readSessionVersion(userId),
  ]);
  const state: UserState = user
    ? {
        exists: true,
        isActive: user.isActive,
        deleted: user.deletedAt !== null,
        isSuperAdmin: user.isSuperAdmin,
        roleId: user.roleId,
        companyId: user.companyId,
        companyActive: !!user.company && user.company.isActive && !user.company.deletedAt,
        pv: passwordFingerprint(user.passwordHash),
        sv,
      }
    : { exists: false, isActive: false, deleted: true, isSuperAdmin: false, roleId: null, companyId: null, companyActive: false, pv: '', sv: 0 };
  if ((generation.get(userId) ?? 0) === gen) cache.set(userId, { at: Date.now(), state });
  return state;
}

/** The cached account state the session check uses — also re-checked on every location-pass use (locationPass.ts). */
export async function accountState(userId: number) {
  return loadUserState(userId);
}

export type SessionCheck = { ok: true } | { ok: false; reason: string };

/** Pure decision, separated out so it can be unit-tested without a database. */
export function decideSession(payload: TokenPayload, state: UserState, nowSeconds: number): SessionCheck {
  if (typeof payload.at !== 'number' || typeof payload.pv !== 'string') {
    return { ok: false, reason: 'token predates the session policy' };
  }
  if (nowSeconds - payload.at > ABSOLUTE_SESSION_SECONDS) return { ok: false, reason: 'absolute session lifetime reached' };
  if (!state.exists || state.deleted || !state.isActive) return { ok: false, reason: 'user inactive or deleted' };
  if (payload.pv !== state.pv) return { ok: false, reason: 'password changed' };
  if ((payload.sv ?? 0) !== state.sv) return { ok: false, reason: 'session revoked' };
  if (payload.isSuperAdmin === true) {
    if (!state.isSuperAdmin) return { ok: false, reason: 'superadmin flag removed' };
    return { ok: true };
  }
  if (state.isSuperAdmin) return { ok: false, reason: 'account type changed' };
  if (!state.companyActive) return { ok: false, reason: 'company deactivated' };
  if (Number(payload.roleId) !== state.roleId || Number(payload.companyId) !== state.companyId) {
    return { ok: false, reason: 'role or company changed' };
  }
  return { ok: true };
}

export async function checkSession(payload: TokenPayload): Promise<SessionCheck> {
  const userId = Number(payload.userId);
  if (!Number.isFinite(userId) || userId <= 0) return { ok: false, reason: 'no user' };
  const state = await loadUserState(userId);
  return decideSession(payload, state, Math.floor(Date.now() / 1000));
}

/** The claims for a fresh sign-in token for this user. */
export async function sessionClaimsFor(user: {
  id: number;
  isSuperAdmin: boolean;
  passwordHash: string;
  companyId: number | null;
  role: { id: number; code: string } | null;
}, signedInAt = Math.floor(Date.now() / 1000)): Promise<Omit<TokenPayload, 'iat' | 'exp'>> {
  const base = {
    userId: user.id,
    at: signedInAt,
    pv: passwordFingerprint(user.passwordHash),
    sv: await readSessionVersion(user.id),
  };
  return user.isSuperAdmin
    ? { ...base, isSuperAdmin: true }
    : { ...base, isSuperAdmin: false, roleId: user.role!.id, roleCode: user.role!.code, companyId: user.companyId! };
}
