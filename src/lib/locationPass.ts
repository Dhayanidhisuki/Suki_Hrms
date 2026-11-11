/**
 * Location pass — lets an on-duty, tracked employee's browser keep sending
 * positions after the 30-minute idle sign-out, WITHOUT keeping the session
 * alive (src/lib/session.ts is unchanged; background requests still never
 * renew a session).
 *
 * The pass is a second, much weaker credential:
 *   - it can do exactly one thing: add a location point for its own employee
 *     (POST /api/ess/location/pass). It opens no page and reads no data;
 *   - it is signed with a key DERIVED from JWT_SECRET, so it can never verify
 *     as a session token, and a session token can never verify as a pass;
 *   - it lives in its own httpOnly, SameSite=Strict cookie scoped to that one
 *     API path, so page scripts cannot read it and no other request carries it;
 *   - it is issued only while signed in, tracked, consenting and on duty, and
 *     every use is re-checked on the server: account still active, password
 *     unchanged, not signed out everywhere (sessionVersion), still tracked,
 *     still consenting, still punched in;
 *   - it never outlives the absolute session lifetime counted from the
 *     original sign-in (12 hours).
 *
 * Worst case if a pass leaks: someone can add false location points for that
 * one employee until punch-out.
 */

import { createHmac } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { ABSOLUTE_SESSION_SECONDS, type TokenPayload } from './jwt';

export const LOCATION_PASS_COOKIE = 'hrms-loc';
/** The only path the pass cookie is sent to. */
export const LOCATION_PASS_PATH = '/api/ess/location/pass';

const passKey = () => createHmac('sha256', process.env.JWT_SECRET as string).update('hrms-location-pass-v1').digest();

export interface LocationPassClaims {
  typ: 'loc';
  /** User, employee and company the pass belongs to. */
  uid: number;
  eid: number;
  cid: number;
  /** Password fingerprint and session version at issue — same meaning as in the session token. */
  pv: string;
  sv: number;
}

/** Unix seconds at which a pass issued under this session must stop working. */
export function passExpiry(session: Pick<TokenPayload, 'at'>): number | null {
  return typeof session.at === 'number' ? session.at + ABSOLUTE_SESSION_SECONDS : null;
}

/** Sign a pass for the signed-in user's own employee. Null when the session cannot carry one. */
export function signLocationPass(session: TokenPayload, employeeId: number, companyId: number, nowSeconds = Math.floor(Date.now() / 1000)): { token: string; maxAge: number } | null {
  const exp = passExpiry(session);
  if (exp === null || typeof session.pv !== 'string' || session.isSuperAdmin === true) return null;
  const maxAge = exp - nowSeconds;
  if (maxAge <= 0) return null;
  const claims: LocationPassClaims = { typ: 'loc', uid: Number(session.userId), eid: employeeId, cid: companyId, pv: session.pv, sv: session.sv ?? 0 };
  return { token: jwt.sign(claims, passKey(), { algorithm: 'HS256', expiresIn: maxAge }), maxAge };
}

export function verifyLocationPass(token: string | undefined | null): LocationPassClaims | null {
  if (!token) return null;
  try {
    const p = jwt.verify(token, passKey(), { algorithms: ['HS256'] }) as Partial<LocationPassClaims>;
    if (p.typ !== 'loc' || !Number.isInteger(p.uid) || !Number.isInteger(p.eid) || !Number.isInteger(p.cid) || typeof p.pv !== 'string') return null;
    return { typ: 'loc', uid: p.uid!, eid: p.eid!, cid: p.cid!, pv: p.pv, sv: Number(p.sv ?? 0) };
  } catch {
    return null;
  }
}

export interface PassAccountState {
  exists: boolean;
  isActive: boolean;
  deleted: boolean;
  isSuperAdmin: boolean;
  companyId: number | null;
  companyActive: boolean;
  pv: string;
  sv: number;
}

/**
 * Is the account behind a pass still good? Pure, so it is unit-tested without
 * a database. Mirrors decideSession: deactivation, a password change and
 * "sign out everywhere" end the pass exactly as they end a session.
 */
export function decideLocationPass(claims: LocationPassClaims, account: PassAccountState): { ok: true } | { ok: false; reason: string } {
  if (!account.exists || account.deleted || !account.isActive) return { ok: false, reason: 'user inactive or deleted' };
  if (account.isSuperAdmin) return { ok: false, reason: 'account type changed' };
  if (!account.companyActive || account.companyId !== claims.cid) return { ok: false, reason: 'company changed or deactivated' };
  if (claims.pv !== account.pv) return { ok: false, reason: 'password changed' };
  if (claims.sv !== account.sv) return { ok: false, reason: 'signed out' };
  return { ok: true };
}

/** Cookie options for the pass: unreadable by scripts, same-site only, sent to one path. */
export function locationPassCookieOptions(secure: boolean) {
  return { httpOnly: true, secure, sameSite: 'strict' as const, path: LOCATION_PASS_PATH };
}
