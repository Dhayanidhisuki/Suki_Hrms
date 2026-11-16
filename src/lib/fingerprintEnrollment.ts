/**
 * Fingerprint for punching from the mobile app — the same flow as face photos
 * (src/lib/faceEnrollment.ts), stored in FingerprintEnrollment.
 *
 * The fingerprint itself never leaves the phone. At setup the app creates a
 * key pair in the phone's secure keystore that can only be used after a
 * fingerprint check (Android KeyStore with setUserAuthenticationRequired /
 * iOS Secure Enclave with biometryCurrentSet) and sends the PUBLIC key here.
 * To punch, the app asks for a one-time challenge, the employee touches the
 * sensor, the phone signs the challenge with the private key, and the punch
 * carries { challenge, signature, deviceId }. The server checks the signature
 * with the stored public key — a copied API call or a tampered app can't fake it.
 *
 * Setup is in use at once; HR checks it afterwards (Workforce › Face
 * Enrollment › Fingerprint). After that the employee can't replace it on
 * their own: they ask, HR allows it once (UPDATE_ALLOW_DAYS days, closed when
 * the new setup is saved). A punch needs face OR fingerprint.
 */

import { createHmac, createPublicKey, randomBytes, timingSafeEqual, verify, type KeyObject } from 'node:crypto';
import { prisma } from './prisma';
import { selfUploadRule, UPDATE_ALLOW_DAYS } from './faceScoring';

/** How long a punch challenge stays valid. */
export const CHALLENGE_TTL_MS = 2 * 60_000;

const PLATFORMS = ['android', 'ios'] as const;
type Platform = (typeof PLATFORMS)[number];

// ── Public key + signature ───────────────────────────────────────────────

/** DER prefix that turns a raw uncompressed P-256 point (65 bytes, iOS SecKeyCopyExternalRepresentation) into SPKI. */
const P256_SPKI_PREFIX = Buffer.from('3059301306072a8648ce3d020106082a8648ce3d030107034200', 'hex');

function b64(input: string): Buffer | null {
  const s = input.trim().replace(/-/g, '+').replace(/_/g, '/').replace(/\s+/g, '');
  if (!s || !/^[A-Za-z0-9+/]+=*$/.test(s)) return null;
  return Buffer.from(s, 'base64');
}

/**
 * Accepts the public key as PEM, base64 SPKI DER (Android getEncoded()), or a
 * base64 raw 65-byte P-256 point (iOS). EC P-256 or RSA (2048+) only.
 */
export function parsePublicKey(input: unknown): KeyObject | null {
  if (typeof input !== 'string' || input.length > 4000) return null;
  try {
    let key: KeyObject;
    if (input.includes('-----BEGIN')) {
      key = createPublicKey(input);
    } else {
      const der = b64(input);
      if (!der) return null;
      const spki = der.length === 65 && der[0] === 0x04 ? Buffer.concat([P256_SPKI_PREFIX, der]) : der;
      key = createPublicKey({ key: spki, format: 'der', type: 'spki' });
    }
    if (key.asymmetricKeyType === 'ec') return key.asymmetricKeyDetails?.namedCurve === 'prime256v1' ? key : null;
    if (key.asymmetricKeyType === 'rsa') return (key.asymmetricKeyDetails?.modulusLength ?? 0) >= 2048 ? key : null;
    return null;
  } catch {
    return null;
  }
}

/** The key as PEM, the one form stored. */
export function publicKeyPem(key: KeyObject): string {
  return key.export({ format: 'pem', type: 'spki' }).toString();
}

/**
 * SHA-256 signature over the UTF-8 challenge string: SHA256withECDSA (DER, or
 * raw 64-byte r||s) or SHA256withRSA (PKCS#1 v1.5), base64.
 */
export function verifySignature(key: KeyObject, data: string, signatureB64: unknown): boolean {
  if (typeof signatureB64 !== 'string' || signatureB64.length > 2000) return false;
  const sig = b64(signatureB64);
  if (!sig) return false;
  const bytes = Buffer.from(data, 'utf8');
  try {
    if (key.asymmetricKeyType === 'ec') {
      return verify('sha256', bytes, { key, dsaEncoding: sig.length === 64 ? 'ieee-p1363' : 'der' }, sig);
    }
    return verify('sha256', bytes, key, sig);
  } catch {
    return false;
  }
}

// ── One-time challenge (stateless: HMAC with the server secret) ──────────

function challengeKey(): Buffer {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error('JWT_SECRET is not set');
  return createHmac('sha256', secret).update('fingerprint-punch-challenge').digest();
}

const mac = (payload: string) => createHmac('sha256', challengeKey()).update(payload).digest('base64url');

/** fp1.<employeeId>.<enrollmentId>.<expiresAtMs>.<nonce>.<mac> — the phone signs this exact string. */
export function makeChallenge(employeeId: number, enrollmentId: number, now = Date.now()): { challenge: string; expiresAt: Date } {
  const expires = now + CHALLENGE_TTL_MS;
  const payload = `fp1.${employeeId}.${enrollmentId}.${expires}.${randomBytes(16).toString('base64url')}`;
  return { challenge: `${payload}.${mac(payload)}`, expiresAt: new Date(expires) };
}

export function readChallenge(challenge: unknown, now = Date.now()): { employeeId: number; enrollmentId: number } | 'invalid' | 'expired' {
  if (typeof challenge !== 'string' || challenge.length > 300) return 'invalid';
  const parts = challenge.split('.');
  if (parts.length !== 6 || parts[0] !== 'fp1') return 'invalid';
  const payload = parts.slice(0, 5).join('.');
  const given = Buffer.from(parts[5]);
  const expected = Buffer.from(mac(payload));
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return 'invalid';
  const [employeeId, enrollmentId, expires] = [Number(parts[1]), Number(parts[2]), Number(parts[3])];
  if (!employeeId || !enrollmentId || !expires) return 'invalid';
  if (expires < now) return 'expired';
  return { employeeId, enrollmentId };
}

// ── State ────────────────────────────────────────────────────────────────

export interface FingerprintState {
  consented: boolean;
  /** none: no fingerprint in use · active: in use */
  status: 'none' | 'active';
  active: { id: number; since: string; deviceId: string | null; deviceName: string | null; platform: string | null; origin: string; hrChecked: boolean } | null;
  /** first: may set up · allowed: HR allowed one change · locked: must ask HR */
  canSetup: 'first' | 'allowed' | 'locked';
  allowedUntil: string | null;
  request: { at: string; note: string | null } | null;
  /** HR rejected the last setup and nothing is in use — what to fix. */
  lastRejection: { at: string | null; note: string | null } | null;
}

const activeRow = (employeeId: number) =>
  prisma.fingerprintEnrollment.findFirst({ where: { employeeId, status: 'approved' }, orderBy: { submittedAt: 'desc' } });

export async function fingerprintState(employeeId: number): Promise<FingerprintState> {
  const rows = await prisma.fingerprintEnrollment.findMany({
    where: { employeeId, status: { in: ['approved', 'rejected'] } },
    orderBy: { submittedAt: 'desc' },
    take: 5,
  });
  const approved = rows.find((r) => r.status === 'approved') ?? null;
  const latest = rows[0] ?? null;
  const rule = selfUploadRule({ hasActive: !!approved, allowedUntil: approved?.updateAllowedUntil ?? null, now: new Date() });
  return {
    consented: !!approved?.consentAt,
    status: approved ? 'active' : 'none',
    active: approved ? {
      id: approved.id,
      since: approved.submittedAt.toISOString(),
      deviceId: approved.deviceId,
      deviceName: approved.deviceName,
      platform: approved.platform,
      origin: approved.origin,
      hrChecked: !!approved.hrCheckedAt,
    } : null,
    canSetup: rule,
    allowedUntil: rule === 'allowed' ? approved!.updateAllowedUntil!.toISOString() : null,
    request: approved?.updateRequestedAt ? { at: approved.updateRequestedAt.toISOString(), note: approved.updateRequestNote } : null,
    lastRejection: !approved && latest?.status === 'rejected' ? { at: latest.reviewedAt?.toISOString() ?? null, note: latest.reviewNote } : null,
  };
}

// ── Setup, change, HR actions ────────────────────────────────────────────

export type FpResult<T = object> = ({ ok: true } & T) | { ok: false; status: number; error: string };

/** The employee sets up (or, once HR allowed it, changes) fingerprint from the mobile app. In use at once. */
export async function submitFingerprint(input: {
  companyId: number;
  employeeId: number;
  userId: number | null;
  deviceId: unknown;
  deviceName: unknown;
  platform: unknown;
  publicKey: unknown;
}): Promise<FpResult<{ enrollmentId: number }>> {
  const current = await activeRow(input.employeeId);
  if (selfUploadRule({ hasActive: !!current, allowedUntil: current?.updateAllowedUntil ?? null, now: new Date() }) === 'locked') {
    return { ok: false, status: 409, error: 'Your fingerprint is already set up. Ask HR to allow a change.' };
  }
  const deviceId = typeof input.deviceId === 'string' ? input.deviceId.trim() : '';
  if (!deviceId || deviceId.length > 200) return { ok: false, status: 400, error: 'deviceId is required (up to 200 characters).' };
  const platform = typeof input.platform === 'string' ? input.platform.trim().toLowerCase() : '';
  if (!PLATFORMS.includes(platform as Platform)) return { ok: false, status: 400, error: 'platform must be android or ios.' };
  const key = parsePublicKey(input.publicKey);
  if (!key) return { ok: false, status: 400, error: 'publicKey must be an EC P-256 or RSA 2048+ public key (base64 SPKI, raw P-256 point, or PEM).' };
  const deviceName = typeof input.deviceName === 'string' && input.deviceName.trim() ? input.deviceName.trim().slice(0, 200) : null;

  const now = new Date();
  const enrollmentId = await prisma.$transaction(async (tx) => {
    const created = await tx.fingerprintEnrollment.create({
      data: {
        companyId: input.companyId,
        employeeId: input.employeeId,
        status: 'approved',
        origin: 'self',
        consentAt: now,
        deviceId,
        deviceName,
        platform,
        publicKey: publicKeyPem(key),
        submittedById: input.userId,
        reviewedAt: now,
      },
      select: { id: true },
    });
    // Every other setup stops being in use (the HR "allow once" and any request were on it, so they close too).
    const old = await tx.fingerprintEnrollment.findMany({
      where: { employeeId: input.employeeId, status: { in: ['approved', 'pending'] }, id: { not: created.id } },
      select: { id: true, status: true },
    });
    const replaced = old.filter((o) => o.status === 'approved').map((o) => o.id);
    const withdrawn = old.filter((o) => o.status === 'pending').map((o) => o.id);
    if (replaced.length) await tx.fingerprintEnrollment.updateMany({ where: { id: { in: replaced } }, data: { status: 'replaced' } });
    if (withdrawn.length) await tx.fingerprintEnrollment.updateMany({ where: { id: { in: withdrawn } }, data: { status: 'withdrawn' } });
    return created.id;
  });
  return { ok: true, enrollmentId };
}

/** The employee asks HR to let them change the fingerprint in use (new phone…). */
export async function requestFingerprintChange(employeeId: number, note: string | null): Promise<FpResult> {
  const row = await activeRow(employeeId);
  if (!row) return { ok: false, status: 409, error: 'No fingerprint is set up — set it up directly, no request needed.' };
  await prisma.fingerprintEnrollment.update({ where: { id: row.id }, data: { updateRequestedAt: new Date(), updateRequestNote: note } });
  return { ok: true };
}

/** HR/admin allows one change (open UPDATE_ALLOW_DAYS days), or declines the request / takes it back. */
export async function setFingerprintChangeAllowed(employeeId: number, allow: boolean, userId: number | null): Promise<FpResult<{ allowedUntil: Date | null }>> {
  const row = await activeRow(employeeId);
  if (!row) return { ok: false, status: 409, error: 'No fingerprint is set up for this employee.' };
  const until = allow ? new Date(Date.now() + UPDATE_ALLOW_DAYS * 86_400_000) : null;
  await prisma.fingerprintEnrollment.update({
    where: { id: row.id },
    data: { updateAllowedUntil: until, updateAllowedById: allow ? userId : null, updateRequestedAt: null, updateRequestNote: null },
  });
  return { ok: true, allowedUntil: until };
}

/** HR confirms a fingerprint setup in use belongs to the employee. */
export async function confirmFingerprint(input: { id: number; companyId: number; userId: number | null }): Promise<FpResult<{ employeeId: number }>> {
  const row = await prisma.fingerprintEnrollment.findFirst({ where: { id: input.id, companyId: input.companyId }, select: { id: true, status: true, employeeId: true, hrCheckedAt: true } });
  if (!row) return { ok: false, status: 404, error: 'Fingerprint setup not found' };
  if (row.status !== 'approved') return { ok: false, status: 409, error: 'This fingerprint setup is no longer in use.' };
  if (!row.hrCheckedAt) await prisma.fingerprintEnrollment.update({ where: { id: row.id }, data: { hrCheckedAt: new Date(), hrCheckedById: input.userId } });
  return { ok: true, employeeId: row.employeeId };
}

/** HR rejects a setup (wrong phone, not the employee's): it stops working and the employee sets it up again. */
export async function rejectFingerprint(input: { id: number; companyId: number; userId: number | null; note: string }): Promise<FpResult<{ employeeId: number }>> {
  const row = await prisma.fingerprintEnrollment.findFirst({ where: { id: input.id, companyId: input.companyId }, select: { id: true, status: true, employeeId: true } });
  if (!row) return { ok: false, status: 404, error: 'Fingerprint setup not found' };
  if (row.status !== 'approved' && row.status !== 'pending') return { ok: false, status: 409, error: 'This fingerprint setup is no longer in use.' };
  const now = new Date();
  await prisma.fingerprintEnrollment.update({
    where: { id: row.id },
    data: { status: 'rejected', reviewedById: input.userId, reviewedAt: now, reviewNote: input.note, hrCheckedAt: now, hrCheckedById: input.userId, publicKey: null },
  });
  return { ok: true, employeeId: row.employeeId };
}

/** Stop using the employee's fingerprint (HR, or the employee withdrawing). Rows stay as the record; the key is dropped. */
export async function removeFingerprint(employeeId: number, userId: number | null, note: string | null): Promise<number> {
  const res = await prisma.fingerprintEnrollment.updateMany({
    where: { employeeId, status: { in: ['approved', 'pending'] } },
    data: { status: 'removed', reviewedById: userId, reviewedAt: new Date(), reviewNote: note, publicKey: null },
  });
  return res.count;
}

// ── Punch ────────────────────────────────────────────────────────────────

/** A one-time challenge for the employee's fingerprint in use, or why there is none. */
export async function issuePunchChallenge(employeeId: number): Promise<FpResult<{ challenge: string; expiresAt: string; deviceId: string | null }>> {
  const row = await activeRow(employeeId);
  if (!row?.publicKey) return { ok: false, status: 409, error: 'Fingerprint is not set up. Set it up first, or punch with your face.' };
  const { challenge, expiresAt } = makeChallenge(employeeId, row.id);
  return { ok: true, challenge, expiresAt: expiresAt.toISOString(), deviceId: row.deviceId };
}

/**
 * The fingerprint part of a punch body: { challenge, signature, deviceId }.
 * OK only for a fresh challenge issued to this employee for the setup still
 * in use, from the phone it was set up on, signed with that phone's key.
 */
export async function verifyFingerprintPunch(employeeId: number, proof: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  const p = proof as { challenge?: unknown; signature?: unknown; deviceId?: unknown } | null;
  if (!p || typeof p !== 'object') return { ok: false, error: 'fingerprint must be { challenge, signature, deviceId }.' };
  const c = readChallenge(p.challenge);
  if (c === 'expired') return { ok: false, error: 'The fingerprint check took too long. Try again.' };
  if (c === 'invalid' || c.employeeId !== employeeId) return { ok: false, error: 'Fingerprint check failed. Try again.' };
  const row = await activeRow(employeeId);
  if (!row?.publicKey || row.id !== c.enrollmentId) return { ok: false, error: 'Your fingerprint setup has changed. Try again.' };
  if (typeof p.deviceId !== 'string' || p.deviceId.trim() !== row.deviceId) {
    return { ok: false, error: 'Fingerprint punches work only from the phone it was set up on. Punch with your face, or ask HR to allow a change.' };
  }
  const key = parsePublicKey(row.publicKey);
  if (!key || !verifySignature(key, p.challenge as string, p.signature)) return { ok: false, error: 'Fingerprint check failed. Try again.' };
  return { ok: true };
}
