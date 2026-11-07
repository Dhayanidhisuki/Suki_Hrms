import { describe, expect, it } from 'vitest';
import { decideSession, passwordFingerprint } from '@/lib/session';
import { ABSOLUTE_SESSION_SECONDS, signTokenNode, verifyTokenNode, IDLE_TIMEOUT_SECONDS } from '@/lib/jwt';

const now = 1_800_000_000;
const pv = passwordFingerprint('$2b$12$hash-one');

const companyUser = {
  exists: true, isActive: true, deleted: false, isSuperAdmin: false,
  roleId: 7, companyId: 3, companyActive: true, pv, sv: 2,
};
const token = { userId: 11, isSuperAdmin: false, roleId: 7, roleCode: 'hr', companyId: 3, at: now - 60, pv, sv: 2 };

describe('decideSession', () => {
  it('accepts a current session', () => {
    expect(decideSession(token, companyUser, now)).toEqual({ ok: true });
  });
  it('rejects tokens issued before the session policy (no at / pv)', () => {
    expect(decideSession({ userId: 11, isSuperAdmin: false, roleId: 7, companyId: 3 }, companyUser, now).ok).toBe(false);
  });
  it('rejects after the 12-hour absolute limit', () => {
    expect(decideSession({ ...token, at: now - ABSOLUTE_SESSION_SECONDS - 1 }, companyUser, now).ok).toBe(false);
  });
  it('rejects a deactivated or deleted user', () => {
    expect(decideSession(token, { ...companyUser, isActive: false }, now).ok).toBe(false);
    expect(decideSession(token, { ...companyUser, deleted: true }, now).ok).toBe(false);
    expect(decideSession(token, { ...companyUser, exists: false }, now).ok).toBe(false);
  });
  it('rejects after a password change', () => {
    expect(decideSession(token, { ...companyUser, pv: passwordFingerprint('$2b$12$hash-two') }, now).ok).toBe(false);
  });
  it('rejects after logout everywhere (session version bumped)', () => {
    expect(decideSession(token, { ...companyUser, sv: 3 }, now).ok).toBe(false);
  });
  it('rejects after a role or company change', () => {
    expect(decideSession(token, { ...companyUser, roleId: 8 }, now).ok).toBe(false);
    expect(decideSession(token, { ...companyUser, companyId: 4 }, now).ok).toBe(false);
  });
  it('rejects when the company is deactivated', () => {
    expect(decideSession(token, { ...companyUser, companyActive: false }, now).ok).toBe(false);
  });
  it('rejects a forged superadmin claim', () => {
    expect(decideSession({ ...token, isSuperAdmin: true }, companyUser, now).ok).toBe(false);
  });
  it('accepts a real superadmin', () => {
    const sa = { ...companyUser, isSuperAdmin: true, roleId: null, companyId: null, companyActive: false };
    expect(decideSession({ userId: 1, isSuperAdmin: true, at: now - 5, pv, sv: 2 }, sa, now).ok).toBe(true);
  });
});

describe('session token', () => {
  it('expires after the 30-minute idle timeout', () => {
    expect(IDLE_TIMEOUT_SECONDS).toBe(30 * 60);
    const t = signTokenNode({ userId: 1, isSuperAdmin: false, at: now, pv, sv: 0 });
    const p = verifyTokenNode(t)!;
    expect(p.exp! - p.iat!).toBe(IDLE_TIMEOUT_SECONDS);
  });
  it('re-signing a decoded token keeps the sign-in time (refresh)', () => {
    const p = verifyTokenNode(signTokenNode({ userId: 1, isSuperAdmin: false, at: 1234, pv, sv: 0 }))!;
    const again = verifyTokenNode(signTokenNode(p))!;
    expect(again.at).toBe(1234);
  });
  it('refuses a token signed with another secret or alg none', () => {
    const forged = 'eyJhbGciOiJub25lIn0.' + Buffer.from(JSON.stringify({ userId: 1, isSuperAdmin: true })).toString('base64url') + '.';
    expect(verifyTokenNode(forged)).toBeNull();
  });
});
