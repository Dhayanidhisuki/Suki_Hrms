/**
 * Transparent at-rest encryption for sensitive columns (security audit
 * 2026-11-07, M5). Wired into the shared Prisma client (src/lib/prisma.ts), so
 * every existing create / update / read keeps working unchanged:
 *   - writes: the plaintext value of a listed field is stored as
 *     "enc:v1:<AES-256-GCM ciphertext>" (same key and cipher as employee
 *     PAN/Aadhaar, src/lib/crypto.ts) — nested writes included;
 *   - reads: any string starting with "enc:v1:" anywhere in a query result is
 *     decrypted before the calling code sees it;
 *   - old plaintext rows (written before this change) are returned as they
 *     are, so nothing breaks before scripts/encrypt-sensitive-fields.mjs has
 *     converted them.
 * Candidate.aadhaar also gets a keyed hash (aadhaarHash) so the duplicate
 * check can still find an equal number without decrypting every row.
 */

import { createHmac } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { decryptField, encryptField, isMaskedValue, maskValue } from './crypto';

export const ENC_PREFIX = 'enc:v1:';

/** model name → encrypted scalar fields */
export const ENCRYPTED_FIELDS: Record<string, readonly string[]> = {
  EmployeeBankDetail: ['accountNumber'],
  Candidate: ['aadhaar'],
  EsiApplication: ['aadhaar', 'bankAccount'],
  PfNomination: ['aadhaar'],
  // Face embeddings are biometric data (punch photo check).
  EmployeeFaceTemplate: ['embedding'],
  EmployeeFaceSample: ['embedding', 'photo'],
};

let warnedNoKey = false;
let warnedBadKey = false;

function keyAvailable(): boolean {
  return !!process.env.ENCRYPTION_KEY;
}

export function encryptValue(value: string): string {
  if (!value || value.startsWith(ENC_PREFIX)) return value;
  if (!keyAvailable()) {
    if (!warnedNoKey) {
      console.error('[fieldEncryption] ENCRYPTION_KEY is not set — sensitive fields are being stored WITHOUT encryption.');
      warnedNoKey = true;
    }
    return value;
  }
  return ENC_PREFIX + encryptField(value);
}

export function decryptValue(value: string): string | null {
  if (!value.startsWith(ENC_PREFIX)) return value;
  try {
    return decryptField(value.slice(ENC_PREFIX.length));
  } catch {
    if (!warnedBadKey) {
      console.error('[fieldEncryption] could not decrypt a stored value — wrong ENCRYPTION_KEY for this database?');
      warnedBadKey = true;
    }
    return null;
  }
}

/** Keyed, deterministic hash of a normalised Aadhaar number — for equality lookups only. */
export function aadhaarHash(aadhaar: string | null | undefined): string | null {
  const digits = String(aadhaar ?? '').replace(/\D/g, '');
  if (!digits) return null;
  const key = process.env.ENCRYPTION_KEY || 'no-encryption-key';
  return createHmac('sha256', key).update(`aadhaar:${digits}`).digest('hex');
}

// ── write side ────────────────────────────────────────────────────────────

type DmmfField = { name: string; kind: string; type: string };
let relationMap: Map<string, Map<string, string>> | null = null;

/** model → (relation field → related model), from Prisma's runtime datamodel. */
function relations(): Map<string, Map<string, string>> {
  if (relationMap) return relationMap;
  relationMap = new Map();
  for (const m of Prisma.dmmf.datamodel.models) {
    const rel = new Map<string, string>();
    for (const f of m.fields as readonly DmmfField[]) if (f.kind === 'object') rel.set(f.name, f.type);
    relationMap.set(m.name, rel);
  }
  return relationMap;
}

const NESTED_WITH_DATA = ['create', 'update', 'upsert', 'connectOrCreate', 'createMany', 'updateMany'];

function isPlainObject(v: unknown): v is Record<string, unknown> {
  if (v === null || typeof v !== 'object') return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

/** Encrypt listed fields inside one model's `data` object (or array), recursing into nested relation writes. */
export function encryptWriteData(model: string, data: unknown): void {
  if (Array.isArray(data)) {
    for (const d of data) encryptWriteData(model, d);
    return;
  }
  if (!isPlainObject(data)) return;
  const fields = ENCRYPTED_FIELDS[model];
  if (fields) {
    for (const f of fields) {
      const v = data[f];
      // A form posting back the masked value it was shown ("XXXXXXXX1234")
      // means "unchanged": keep the stored number.
      if (typeof v === 'string' && isMaskedValue(v)) { delete data[f]; continue; }
      if (isPlainObject(v) && typeof v.set === 'string' && isMaskedValue(v.set)) { delete data[f]; continue; }
      // `{ set: 'x' }` update form, or a plain string
      if (typeof v === 'string' && v) {
        if (model === 'Candidate' && f === 'aadhaar' && !v.startsWith(ENC_PREFIX)) data.aadhaarHash = aadhaarHash(v);
        data[f] = encryptValue(v);
      } else if (isPlainObject(v) && typeof v.set === 'string' && v.set) {
        if (model === 'Candidate' && f === 'aadhaar' && !v.set.startsWith(ENC_PREFIX)) data.aadhaarHash = aadhaarHash(v.set);
        v.set = encryptValue(v.set);
      } else if (model === 'Candidate' && f === 'aadhaar' && (v === null || (isPlainObject(v) && v.set === null))) {
        data.aadhaarHash = null;
      }
    }
  }
  const rel = relations().get(model);
  if (!rel) return;
  for (const [key, value] of Object.entries(data)) {
    const target = rel.get(key);
    if (!target || !isPlainObject(value)) continue;
    for (const op of NESTED_WITH_DATA) {
      const nested = value[op];
      if (nested === undefined) continue;
      encryptNestedOp(target, op, nested);
    }
  }
}

function encryptNestedOp(model: string, op: string, nested: unknown) {
  const items = Array.isArray(nested) ? nested : [nested];
  for (const item of items) {
    if (!isPlainObject(item)) continue;
    switch (op) {
      case 'create':
        encryptWriteData(model, item);
        break;
      case 'createMany':
        encryptWriteData(model, item.data);
        break;
      case 'update':
      case 'updateMany':
        // to-one: { field: value } or { data, where }; to-many: { where, data }
        if ('data' in item && isPlainObject(item.data)) encryptWriteData(model, item.data);
        else encryptWriteData(model, item);
        break;
      case 'upsert':
        encryptWriteData(model, item.create);
        encryptWriteData(model, item.update);
        break;
      case 'connectOrCreate':
        encryptWriteData(model, item.create);
        break;
    }
  }
}

/** Apply to a top-level operation's args. */
export function encryptArgs(model: string | undefined, operation: string, args: unknown): void {
  if (!model || !isPlainObject(args)) return;
  switch (operation) {
    case 'create':
    case 'update':
    case 'updateMany':
    case 'createMany':
    case 'createManyAndReturn':
    case 'updateManyAndReturn':
      encryptWriteData(model, args.data);
      break;
    case 'upsert':
      encryptWriteData(model, args.create);
      encryptWriteData(model, args.update);
      break;
  }
}

// ── read side ─────────────────────────────────────────────────────────────

/** Decrypt every "enc:v1:" string anywhere in a result tree (nested includes and raw queries included). */
export function decryptResult<T>(value: T): T {
  if (typeof value === 'string') return (value.startsWith(ENC_PREFIX) ? decryptValue(value) : value) as T;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) value[i] = decryptResult(value[i]);
    return value;
  }
  if (isPlainObject(value)) {
    const obj = value as Record<string, unknown>;
    for (const k of Object.keys(obj)) {
      const v = obj[k];
      if (typeof v === 'string') {
        if (v.startsWith(ENC_PREFIX)) obj[k] = decryptValue(v);
      } else if (v !== null && typeof v === 'object') {
        obj[k] = decryptResult(v);
      }
    }
  }
  return value;
}

// ── responses ─────────────────────────────────────────────────────────────

/** Response keys whose values are shown masked (last 4 digits) unless revealed through an audited action. */
const MASKED_RESPONSE_KEYS = new Set(['aadhaar', 'bankAccount', 'accountNumber']);

/**
 * Mask Aadhaar / bank-account values anywhere in an API response body
 * (security audit 2026-11-07, M5 follow-up). A form that posts the masked
 * value back leaves the stored number unchanged — see encryptWriteData.
 */
export function maskSensitiveFields<T>(value: T): T {
  if (Array.isArray(value)) return value.map((v) => maskSensitiveFields(v)) as T;
  if (!isPlainObject(value)) return value;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    if (MASKED_RESPONSE_KEYS.has(k) && typeof v === 'string' && v) out[k] = maskValue(v);
    else if (v !== null && typeof v === 'object') out[k] = maskSensitiveFields(v);
    else out[k] = v;
  }
  return out as T;
}
