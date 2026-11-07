/**
 * JWT utilities — dual library strategy:
 * - jose:   For Edge Runtime (Next.js middleware runs on Edge)
 * - jsonwebtoken: For Node.js Runtime (API routes, server actions)
 *
 * Both use the same JWT_SECRET and produce/verify compatible tokens.
 */

// ─── jose (Edge Runtime) ─────────────────────────────────────────────────────

import { SignJWT, jwtVerify, type JWTPayload } from 'jose';

if (!process.env.JWT_SECRET) {
  throw new Error(
    'JWT_SECRET is not set. Refusing to start — every install must set its own secret; there is no shared default.'
  );
}

const secret = new TextEncoder().encode(process.env.JWT_SECRET);

// Session policy (security audit 2026-11-07, finding H1). A token lives only
// as long as the idle timeout; the browser renews it through
// POST /api/auth/refresh while the user is actually active, and never past
// the absolute lifetime counted from the original sign-in (`at`).
export const IDLE_TIMEOUT_SECONDS = 30 * 60;
export const ABSOLUTE_SESSION_SECONDS = 12 * 60 * 60;
const expiresIn = IDLE_TIMEOUT_SECONDS;

// A superadmin token carries isSuperAdmin: true and omits roleId/roleCode/
// companyId (not tied to any company, no RBAC role). A company-scoped user's
// token carries isSuperAdmin: false plus roleId/roleCode/companyId.
//
// Session claims, checked against the User row on every request by proxy.ts
// (src/lib/session.ts): `at` = original sign-in time (unix seconds), `pv` =
// fingerprint of the password hash (a password change ends every session),
// `sv` = User.sessionVersion (logout / "log out all devices" bumps it).
export interface TokenPayload extends JWTPayload {
  userId: number;
  isSuperAdmin: boolean;
  roleId?: number;
  roleCode?: string;
  companyId?: number;
  at?: number;
  pv?: string;
  sv?: number;
}

/** Sign a JWT using jose (Edge-compatible). Use in middleware/server components. */
export async function signTokenJose(payload: Omit<TokenPayload, 'iat' | 'exp'>): Promise<string> {
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(secret);
}

/** Verify a JWT using jose (Edge-compatible). Use in middleware. */
export async function verifyTokenJose(token: string): Promise<TokenPayload | null> {
  try {
    const { payload } = await jwtVerify(token, secret, { algorithms: ['HS256'] });
    return payload as TokenPayload;
  } catch {
    return null;
  }
}

// ─── jsonwebtoken (Node.js Runtime) ──────────────────────────────────────────

import jwt from 'jsonwebtoken';

const nodeSecret = process.env.JWT_SECRET as string;

/** Sign a JWT using jsonwebtoken (Node-only). Use in API routes / server actions. */
export function signTokenNode(
  payload: Omit<TokenPayload, 'iat' | 'exp'>,
  expires: jwt.SignOptions['expiresIn'] = expiresIn,
): string {
  // Strip registered claims a caller may pass through from a decoded token —
  // jsonwebtoken refuses to sign a payload that already carries `exp`.
  const { iat: _iat, exp: _exp, nbf: _nbf, ...claims } = payload as TokenPayload;
  void _iat; void _exp; void _nbf;
  return jwt.sign(claims, nodeSecret, { expiresIn: expires, algorithm: 'HS256' });
}

/** Verify a JWT using jsonwebtoken (Node-only). Use in API routes. */
export function verifyTokenNode(token: string): TokenPayload | null {
  try {
    const payload = jwt.verify(token, nodeSecret, { algorithms: ['HS256'] }) as TokenPayload;
    return payload;
  } catch {
    return null;
  }
}
