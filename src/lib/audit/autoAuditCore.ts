/**
 * Automatic audit trail — the pure part (no Next.js / database imports, so it
 * is unit-tested directly). The runtime glue is src/lib/audit/autoAudit.ts,
 * wired into the Prisma client in src/lib/prisma.ts.
 *
 * Every create / update / upsert / delete made through Prisma during a
 * signed-in request becomes one AuditLog row: who (user, company, IP), what
 * (model, record id + readable ref), which fields and their new values, and
 * for a delete the record as it was. Before-values of an update are not read:
 * a second query outside the caller's transaction could wait on that
 * transaction's own row lock (SQL Server) and stall it. The previous value of
 * a field is the "after" of the previous entry for the same record.
 */

import { ENCRYPTED_FIELDS } from '../fieldEncryption';

export type AuditRowData = {
  companyId: number | null;
  entityType: string;
  entityId: number | null;
  entityRef: string | null;
  action: string;
  actorUserId: number | null;
  actorEmpId: number | null;
  actorSource: string;
  onBehalfOfEmpId: number | null;
  beforeJson: string | null;
  afterJson: string | null;
  changedFields: string | null;
  remark: string | null;
  correlationId: string | null;
  ipAddress: string | null;
};

export type AuditContext = {
  requestId: string;
  userId: number;
  companyId: number | null;
  ipAddress: string | null;
};

/**
 * Models never audited automatically:
 *  - the audit / activity / history trails themselves (no audit of the audit);
 *  - high-volume or derived rows rebuilt by sync and calculation jobs
 *    (their business action — the run, the approval — is audited instead);
 *  - one-time tokens, counters, chat message bodies and biometric templates.
 */
export const SKIP_MODELS: ReadonlySet<string> = new Set([
  'AuditLog', 'EmployeeActivity', 'CandidateActivityLog', 'VisitorAuditLog', 'VisitorScanLog',
  'VisitorNotificationLog', 'DailyAttendanceHistory', 'CrossCompanyAccessLog', 'CommunicationLog',
  'RecruitmentReminderLog', 'NotificationEvent', 'NotificationDelivery', 'NotificationInApp',
  'AnnouncementRead', 'ShiftChangeNotification',
  'MonthlyAttendanceSummary', 'AttendanceSourceDay', 'AttendanceSyncRun', 'BiometricSyncRun',
  'BiometricAttendanceImport', 'LocationPing', 'PayrollLineComponent',
  'PasswordResetToken', 'CandidatePortalToken', 'EmployeeFaceTemplate', 'EmployeeFaceSample', 'ChatMessage',
  'EmployeeIdSequence', 'JobDescriptionSequence', 'LetterNumberSequence', 'RecruitmentApplicationSequence',
]);

const SINGLE_OPS: Record<string, string> = { create: 'CREATE', update: 'UPDATE', upsert: 'UPSERT', delete: 'DELETE' };
const BULK_OPS: Record<string, string> = {
  createMany: 'CREATE_MANY', createManyAndReturn: 'CREATE_MANY',
  updateMany: 'UPDATE_MANY', updateManyAndReturn: 'UPDATE_MANY',
  deleteMany: 'DELETE_MANY',
};

export function isAuditedWrite(model: string | undefined, operation: string): model is string {
  if (!model || SKIP_MODELS.has(model)) return false;
  return operation in SINGLE_OPS || operation in BULK_OPS;
}

/** Field names whose value is never stored — only that it changed. */
const REDACT = /(password|passwd|secret|token|otp|apikey|api_key|hash|salt|embedding|privatekey|signature$)/i;
/** Bookkeeping columns that change on every write and say nothing. */
const NOISE = new Set(['updatedAt', 'updatedByUserId', 'updatedById', 'version']);
const MAX_STRING = 300;
const MAX_JSON = 8000;

function isDecimal(v: unknown): boolean {
  return !!v && typeof v === 'object' && typeof (v as { toFixed?: unknown }).toFixed === 'function'
    && typeof (v as { isNaN?: unknown }).isNaN === 'function';
}

function isBinary(v: unknown): v is { length?: number; byteLength?: number } {
  return v instanceof Uint8Array || (typeof Buffer !== 'undefined' && Buffer.isBuffer(v));
}

function maskTail(v: string): string {
  const s = v.replace(/\s+/g, '');
  return s.length <= 4 ? '••••' : `••••${s.slice(-4)}`;
}

/** One scalar value as it may be stored in the trail. `undefined` = not a scalar (relation) — leave it out. */
export function auditValue(model: string, key: string, v: unknown): unknown {
  if (REDACT.test(key)) return v == null ? null : '[hidden]';
  if (v === null) return null;
  if (v instanceof Date) return v.toISOString();
  if (isBinary(v)) return `[file ${(v as Uint8Array).byteLength ?? 0} bytes]`;
  if (isDecimal(v)) return String(v);
  if (typeof v === 'bigint') return v.toString();
  if (typeof v === 'string') {
    if ((ENCRYPTED_FIELDS[model] ?? []).includes(key)) return maskTail(v);
    return v.length > MAX_STRING ? `${v.slice(0, MAX_STRING)}…` : v;
  }
  if (typeof v === 'number' || typeof v === 'boolean') return v;
  return undefined; // objects / arrays = relations or JSON blobs
}

/** Scalar columns of a record, sanitised. `only` limits it to those keys. */
export function snapshot(model: string, rec: unknown, only?: Iterable<string>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!rec || typeof rec !== 'object') return out;
  const r = rec as Record<string, unknown>;
  const keys = only ? [...only] : Object.keys(r);
  for (const k of keys) {
    if (!(k in r)) continue;
    const v = auditValue(model, k, r[k]);
    if (v !== undefined) out[k] = v;
  }
  return out;
}

/** The keys a write's `data` sets directly (relation operations such as connect are left out). */
export function writtenKeys(data: unknown): string[] {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return [];
  return Object.entries(data as Record<string, unknown>)
    .filter(([k, v]) => !NOISE.has(k) && !(v && typeof v === 'object' && !(v instanceof Date) && !isDecimal(v) && !isBinary(v)
      && !('set' in (v as object)) && !('increment' in (v as object)) && !('decrement' in (v as object))))
    .map(([k]) => k);
}

const REF_KEYS = ['employeeCode', 'applicationNo', 'offerNo', 'requestNo', 'code', 'statusCode', 'email', 'name', 'title', 'firstName'];

/** A readable label for the record (code, number, name) — what a person searches the trail by. */
export function entityRefOf(rec: unknown): string | null {
  if (!rec || typeof rec !== 'object') return null;
  const r = rec as Record<string, unknown>;
  for (const k of REF_KEYS) {
    const v = r[k];
    if (typeof v === 'string' && v.trim()) {
      const label = k === 'firstName' && typeof r.lastName === 'string' ? `${v} ${r.lastName}` : v;
      return label.trim().slice(0, 60);
    }
  }
  return null;
}

function json(v: unknown): string | null {
  if (v === undefined || v === null) return null;
  try {
    const s = JSON.stringify(v);
    if (s === '{}') return null;
    return s.length > MAX_JSON ? JSON.stringify({ truncated: true, preview: s.slice(0, MAX_JSON) }) : s;
  } catch {
    return null;
  }
}

function numberOrNull(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/** Build the AuditLog row for one Prisma write. Null when there is nothing worth recording. */
export function buildAuditRow(
  model: string,
  operation: string,
  args: unknown,
  result: unknown,
  ctx: AuditContext,
): AuditRowData | null {
  const a = (args ?? {}) as { data?: unknown; where?: unknown; create?: unknown; update?: unknown };
  const base = {
    actorUserId: ctx.userId,
    actorEmpId: null,
    actorSource: 'user',
    onBehalfOfEmpId: null,
    correlationId: ctx.requestId,
    ipAddress: ctx.ipAddress,
  };

  if (operation in BULK_OPS) {
    const count = Array.isArray(result) ? result.length : numberOrNull((result as { count?: unknown })?.count) ?? 0;
    if (count === 0) return null;
    const sampleData = Array.isArray(a.data) ? a.data[0] : a.data;
    const keys = writtenKeys(sampleData);
    return {
      ...base,
      companyId: ctx.companyId,
      entityType: model,
      entityId: null,
      entityRef: `${count} record${count === 1 ? '' : 's'}`,
      action: BULK_OPS[operation]!,
      beforeJson: null,
      afterJson: json({ count, ...(operation.startsWith('create') ? {} : { set: snapshot(model, sampleData, keys) }) }),
      changedFields: keys.join(',').slice(0, 1000) || null,
      remark: null,
    };
  }

  const rec = (result ?? {}) as Record<string, unknown>;
  const companyId = ctx.companyId ?? numberOrNull(rec.companyId);
  const entityId = numberOrNull(rec.id);
  const entityRef = entityRefOf(rec);
  let action = SINGLE_OPS[operation]!;
  let remark: string | null = null;

  if (operation === 'delete') {
    return { ...base, companyId, entityType: model, entityId, entityRef, action, beforeJson: json(snapshot(model, rec)), afterJson: null, changedFields: null, remark };
  }

  if (operation === 'create') {
    const after = snapshot(model, rec);
    for (const k of NOISE) delete after[k];
    return { ...base, companyId, entityType: model, entityId, entityRef, action, beforeJson: null, afterJson: json(after), changedFields: null, remark };
  }

  // update / upsert
  const data = operation === 'upsert' ? undefined : a.data;
  if (operation === 'upsert') {
    const created = rec.createdAt instanceof Date && rec.updatedAt instanceof Date
      && Math.abs(rec.createdAt.getTime() - rec.updatedAt.getTime()) < 1000;
    action = created ? 'CREATE' : 'UPDATE';
  }
  const keys = operation === 'upsert'
    ? writtenKeys(action === 'CREATE' ? a.create : a.update)
    : writtenKeys(data);
  const d = (data ?? {}) as Record<string, unknown>;
  if ('deletedAt' in d) {
    if (d.deletedAt) { action = 'DELETE'; remark = 'Soft delete'; }
    else { action = 'RESTORE'; }
  }
  if (keys.length === 0 && action === 'UPDATE') return null; // nothing but bookkeeping
  const after = snapshot(model, rec, keys);
  return {
    ...base, companyId, entityType: model, entityId, entityRef, action,
    beforeJson: null,
    afterJson: json(after),
    changedFields: keys.join(',').slice(0, 1000) || null,
    remark,
  };
}

/** Above this many rows of the same model + action in one request, they are written as one summary row. */
export const COLLAPSE_OVER = 20;

/**
 * Collapse big batches (payroll calculation, bulk upload, month finalize) into
 * one summary row per model + action so one click never writes thousands of
 * audit rows, and drop automatic rows for a record the route already audited
 * by hand in the same request (`explicit` = "entityType#entityId" keys).
 */
export function finaliseRows(rows: AuditRowData[], explicit: ReadonlySet<string> = new Set()): AuditRowData[] {
  const kept = rows.filter((r) => r.entityId == null || !explicit.has(`${r.entityType}#${r.entityId}`));
  const groups = new Map<string, AuditRowData[]>();
  for (const r of kept) {
    const k = `${r.entityType}|${r.action}`;
    const g = groups.get(k);
    if (g) g.push(r); else groups.set(k, [r]);
  }
  const out: AuditRowData[] = [];
  for (const g of groups.values()) {
    if (g.length <= COLLAPSE_OVER) { out.push(...g); continue; }
    const first = g[0]!;
    const ids = g.map((r) => r.entityId).filter((v): v is number => v != null);
    const fields = [...new Set(g.flatMap((r) => (r.changedFields ?? '').split(',').filter(Boolean)))];
    out.push({
      ...first,
      entityId: null,
      entityRef: `${g.length} records`,
      action: first.action.endsWith('_MANY') ? first.action : `${first.action}_MANY`,
      beforeJson: null,
      afterJson: json({ count: g.length, ids: ids.slice(0, 200), ...(ids.length > 200 ? { moreIds: ids.length - 200 } : {}) }),
      changedFields: fields.join(',').slice(0, 1000) || null,
      remark: 'Bulk change in one request',
    });
  }
  return out;
}
