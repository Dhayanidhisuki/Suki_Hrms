import { describe, expect, it, vi, beforeAll } from 'vitest';
import { generateKeyPairSync, sign } from 'node:crypto';

// Pure functions only — no database.
vi.mock('./prisma', () => ({ prisma: {} }));

import { makeChallenge, parsePublicKey, publicKeyPem, readChallenge, verifySignature, CHALLENGE_TTL_MS } from './fingerprintEnrollment';

beforeAll(() => { process.env.JWT_SECRET = 'test-secret-for-fingerprint-challenge'; });

describe('parsePublicKey', () => {
  const ec = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });

  it('accepts base64 SPKI DER (Android getEncoded)', () => {
    const b64 = ec.publicKey.export({ format: 'der', type: 'spki' }).toString('base64');
    expect(parsePublicKey(b64)?.asymmetricKeyType).toBe('ec');
  });

  it('accepts a base64 raw 65-byte P-256 point (iOS SecKeyCopyExternalRepresentation)', () => {
    const jwk = ec.publicKey.export({ format: 'jwk' });
    const raw = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x!, 'base64url'), Buffer.from(jwk.y!, 'base64url')]);
    const key = parsePublicKey(raw.toString('base64'));
    expect(key).not.toBeNull();
    expect(publicKeyPem(key!)).toBe(publicKeyPem(ec.publicKey));
  });

  it('accepts PEM and RSA 2048', () => {
    const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 });
    expect(parsePublicKey(rsa.publicKey.export({ format: 'pem', type: 'spki' }).toString())?.asymmetricKeyType).toBe('rsa');
  });

  it('refuses other curves, short RSA keys and junk', () => {
    const p384 = generateKeyPairSync('ec', { namedCurve: 'secp384r1' });
    expect(parsePublicKey(p384.publicKey.export({ format: 'der', type: 'spki' }).toString('base64'))).toBeNull();
    const rsa1024 = generateKeyPairSync('rsa', { modulusLength: 1024 });
    expect(parsePublicKey(rsa1024.publicKey.export({ format: 'der', type: 'spki' }).toString('base64'))).toBeNull();
    expect(parsePublicKey('not a key')).toBeNull();
    expect(parsePublicKey(42)).toBeNull();
  });
});

describe('verifySignature', () => {
  const data = 'fp1.12.34.1700000000000.abc.def';

  it('EC: DER and raw r||s signatures over the UTF-8 string', () => {
    const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const der = sign('sha256', Buffer.from(data), privateKey).toString('base64');
    const p1363 = sign('sha256', Buffer.from(data), { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64');
    expect(verifySignature(publicKey, data, der)).toBe(true);
    expect(verifySignature(publicKey, data, p1363)).toBe(true);
    expect(verifySignature(publicKey, data + 'x', der)).toBe(false);
  });

  it("RSA PKCS#1 v1.5 (SHA256withRSA); another phone's key fails", () => {
    const a = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const b = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const sig = sign('sha256', Buffer.from(data), a.privateKey).toString('base64');
    expect(verifySignature(a.publicKey, data, sig)).toBe(true);
    expect(verifySignature(b.publicKey, data, sig)).toBe(false);
  });

  it('refuses missing or malformed signatures', () => {
    const { publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    expect(verifySignature(publicKey, data, undefined)).toBe(false);
    expect(verifySignature(publicKey, data, '!!!')).toBe(false);
  });
});

describe('challenge', () => {
  it('round-trips employee and setup ids', () => {
    const { challenge } = makeChallenge(12, 34, 1_000);
    expect(readChallenge(challenge, 1_000)).toEqual({ employeeId: 12, enrollmentId: 34 });
  });

  it('expires after the TTL', () => {
    const { challenge } = makeChallenge(12, 34, 1_000);
    expect(readChallenge(challenge, 1_000 + CHALLENGE_TTL_MS + 1)).toBe('expired');
  });

  it('refuses a challenge edited to another employee', () => {
    const { challenge } = makeChallenge(12, 34, 1_000);
    expect(readChallenge(challenge.replace('fp1.12.', 'fp1.13.'), 1_000)).toBe('invalid');
    expect(readChallenge('fp1.12.34.9999999999999.x.y', 1_000)).toBe('invalid');
    expect(readChallenge(null)).toBe('invalid');
  });
});
