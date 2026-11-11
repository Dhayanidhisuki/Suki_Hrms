// Location pass (src/lib/locationPass.ts) — pure, no database. The pass must
// never work as a session, and a session must never work as a pass.
import { describe, expect, it } from 'vitest';
import jwt from 'jsonwebtoken';
import { signTokenNode, verifyTokenNode, ABSOLUTE_SESSION_SECONDS, type TokenPayload } from '@/lib/jwt';
import { decideSession } from '@/lib/session';
import {
  decideLocationPass, locationPassCookieOptions, signLocationPass, verifyLocationPass, LOCATION_PASS_PATH, type PassAccountState,
} from '@/lib/locationPass';

const now = Math.floor(Date.now() / 1000);
const session: TokenPayload = { userId: 7, isSuperAdmin: false, roleId: 3, roleCode: 'EMP', companyId: 2, at: now - 600, pv: 'pv-abc', sv: 4 };
const account: PassAccountState = { exists: true, isActive: true, deleted: false, isSuperAdmin: false, companyId: 2, companyActive: true, pv: 'pv-abc', sv: 4 };

describe('location pass token', () => {
  it('round-trips for the employee it was issued to', () => {
    const pass = signLocationPass(session, 55, 2, now)!;
    expect(verifyLocationPass(pass.token)).toEqual({ typ: 'loc', uid: 7, eid: 55, cid: 2, pv: 'pv-abc', sv: 4 });
  });

  it('never outlives the absolute session lifetime counted from sign-in', () => {
    expect(signLocationPass(session, 55, 2, now)!.maxAge).toBe(ABSOLUTE_SESSION_SECONDS - 600);
    expect(signLocationPass({ ...session, at: now - ABSOLUTE_SESSION_SECONDS - 1 }, 55, 2, now)).toBeNull();
  });

  it('is not issued to a superadmin or to a token without session claims', () => {
    expect(signLocationPass({ ...session, isSuperAdmin: true }, 55, 2, now)).toBeNull();
    expect(signLocationPass({ userId: 7, isSuperAdmin: false }, 55, 2, now)).toBeNull();
  });

  it('a pass is not a session: the session verifier rejects it', () => {
    const pass = signLocationPass(session, 55, 2, now)!;
    expect(verifyTokenNode(pass.token)).toBeNull();
  });

  it('a session is not a pass: the pass verifier rejects a session token', () => {
    expect(verifyLocationPass(signTokenNode(session))).toBeNull();
    // Even a session-signed token that claims to be a pass.
    const forged = jwt.sign({ typ: 'loc', uid: 7, eid: 55, cid: 2, pv: 'pv-abc', sv: 4 }, process.env.JWT_SECRET as string, { algorithm: 'HS256', expiresIn: 600 });
    expect(verifyLocationPass(forged)).toBeNull();
  });

  it('even with the right signature, pass claims could not pass the session check', () => {
    const claims = verifyLocationPass(signLocationPass(session, 55, 2, now)!.token)!;
    const asSession = decideSession(claims as unknown as TokenPayload, { ...account, roleId: 3 }, now);
    expect(asSession.ok).toBe(false);
  });

  it('rejects garbage, empty and tampered tokens', () => {
    const pass = signLocationPass(session, 55, 2, now)!;
    expect(verifyLocationPass('')).toBeNull();
    expect(verifyLocationPass(undefined)).toBeNull();
    expect(verifyLocationPass('not.a.token')).toBeNull();
    expect(verifyLocationPass(pass.token.slice(0, -3) + 'abc')).toBeNull();
  });
});

describe('decideLocationPass', () => {
  const claims = { typ: 'loc' as const, uid: 7, eid: 55, cid: 2, pv: 'pv-abc', sv: 4 };
  it('accepts an unchanged, active account', () => {
    expect(decideLocationPass(claims, account)).toEqual({ ok: true });
  });
  it('ends with "sign out everywhere" (sessionVersion bump)', () => {
    expect(decideLocationPass(claims, { ...account, sv: 5 }).ok).toBe(false);
  });
  it('ends with a password change', () => {
    expect(decideLocationPass(claims, { ...account, pv: 'pv-new' }).ok).toBe(false);
  });
  it('ends when the user or company is deactivated, deleted or moved', () => {
    expect(decideLocationPass(claims, { ...account, isActive: false }).ok).toBe(false);
    expect(decideLocationPass(claims, { ...account, deleted: true }).ok).toBe(false);
    expect(decideLocationPass(claims, { ...account, exists: false }).ok).toBe(false);
    expect(decideLocationPass(claims, { ...account, companyActive: false }).ok).toBe(false);
    expect(decideLocationPass(claims, { ...account, companyId: 9 }).ok).toBe(false);
    expect(decideLocationPass(claims, { ...account, isSuperAdmin: true }).ok).toBe(false);
  });
});

describe('location pass cookie', () => {
  it('is unreadable by scripts, same-site only and sent to the pass route alone', () => {
    expect(locationPassCookieOptions(true)).toEqual({ httpOnly: true, secure: true, sameSite: 'strict', path: LOCATION_PASS_PATH });
    expect(LOCATION_PASS_PATH).toBe('/api/ess/location/pass');
  });
});
