/**
 * ESS self-edit — pure field rules (no DB / Next imports, so they unit-test
 * and can be shared with the client form). The server helper that resolves
 * the caller and checks the company switch lives in essSelfEdit.ts.
 */

/**
 * Fields that stay HR-controlled. A self-service request carrying any of
 * these is rejected outright (400) rather than silently dropped, so a
 * tampered client is told why.
 */
export const HR_CONTROLLED_FIELDS: readonly string[] = [
  // identity / Emp ID
  'employeeCode', 'oldEmployeeCode',
  // org placement
  'companyId', 'unitId', 'departmentId', 'subDepartmentId', 'designationId', 'gradeId', 'levelId',
  'categoryId', 'employeeTypeId', 'reportingManagerId', 'secondReportingManagerId',
  // employment
  'joinDate', 'status', 'lifecycleState', 'isActive', 'confirmationDate', 'probationPeriodMonths',
  // pay
  'salary', 'ctc', 'basic', 'hra', 'monthlyCtc', 'annualCtc', 'wageType', 'paymentMode',
  // shift
  'shiftMasterId', 'shiftAssignmentType', 'shiftRotationPlanId',
  // account links / office identity
  'userId', 'employeeId', 'officeEmail', 'officialEmail',
  // HR-only flags on the personal record
  'issuedMobileNumber', 'mobileDeductionApplicable', 'canteenAllowanceApplicable',
  'loanInstalmentMonth', 'ndaDocument', 'fitnessCertificate',
  // verification is HR's call
  'verificationStatus', 'verifiedByUserId', 'verifiedDate',
] as const;

/** Keys the client may echo back that are simply ignored (never an error). */
const IGNORED_FIELDS = new Set(['id', 'createdAt', 'updatedAt']);

const BLOCKED = new Set(HR_CONTROLLED_FIELDS);

/** The HR-controlled keys present in a request body (empty = clean). */
export function findBlockedFields(body: unknown): string[] {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return [];
  return Object.keys(body as Record<string, unknown>).filter((k) => BLOCKED.has(k));
}

/** Copy of `data` keeping only the keys that were actually sent in `body`. */
export function onlyPresent<T extends Record<string, unknown>>(data: T, body: unknown): Partial<T> {
  if (!body || typeof body !== 'object') return {};
  const sent = body as Record<string, unknown>;
  const out: Partial<T> = {};
  for (const k of Object.keys(data) as (keyof T & string)[]) {
    if (!IGNORED_FIELDS.has(k) && k in sent) out[k] = data[k];
  }
  return out;
}

/** Same shape as src/lib/crypto.ts maskValue: keep the last 4 characters. */
export function maskSensitive(value: unknown, visibleTail = 4): string | null {
  if (value === null || value === undefined) return null;
  const s = String(value);
  if (!s) return null;
  if (s.length <= visibleTail) return '*'.repeat(s.length);
  return '*'.repeat(s.length - visibleTail) + s.slice(-visibleTail);
}

function same(a: unknown, b: unknown): boolean {
  const norm = (v: unknown) => (v instanceof Date ? v.toISOString() : v === '' || v === undefined ? null : v);
  return JSON.stringify(norm(a)) === JSON.stringify(norm(b));
}

/**
 * Old -> new for the fields that really changed. Keys in `sensitive` are
 * masked on both sides, so the activity log never holds a full PAN/Aadhaar/
 * account number.
 */
export function diffForLog(
  before: Record<string, unknown> | null | undefined,
  after: Record<string, unknown>,
  sensitive: readonly string[] = [],
): { oldValue: Record<string, unknown>; newValue: Record<string, unknown>; changed: string[] } {
  const oldValue: Record<string, unknown> = {};
  const newValue: Record<string, unknown> = {};
  const changed: string[] = [];
  for (const k of Object.keys(after)) {
    const prev = before?.[k];
    if (same(prev, after[k])) continue;
    changed.push(k);
    const isSensitive = sensitive.includes(k);
    oldValue[k] = isSensitive ? maskSensitive(prev) : prev ?? null;
    newValue[k] = isSensitive ? maskSensitive(after[k]) : after[k] ?? null;
  }
  return { oldValue, newValue, changed };
}

/** Activity-log names HR can filter on (EmployeeActivity.activityType). */
export const ESS_ACTIVITY = {
  personal: 'ess_personal_updated',
  bank: 'ess_bank_updated',
  kyc: 'ess_kyc_updated',
  passport: 'ess_passport_updated',
  record: (kind: string, op: 'added' | 'updated' | 'deleted') => `ess_${kind}_${op}`,
} as const;

/** Sections whose changes HR should look at (no schema flag for bank). */
export const ESS_NEEDS_HR_REVIEW = 'Needs HR review';

export const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
export const AADHAAR_RE = /^[0-9]{12}$/;
export const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/;
