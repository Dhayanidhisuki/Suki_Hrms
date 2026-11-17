/**
 * Field-level save errors for FormModal.
 *
 * API routes answer a failed Zod check with
 *   { error: 'Validation failed', details: { fieldErrors: { validityMonths: ['…'] }, formErrors: [] } }
 * A page that only threw `new Error(body.error)` showed the bare "Validation
 * failed". Throw `saveError(body, 'Save failed')` instead: FormModal then puts
 * each message under its own field and names the fields in the summary.
 */

export class FormSubmitError extends Error {
  /** field name → readable message */
  readonly fieldErrors: Record<string, string>;
  constructor(message: string, fieldErrors: Record<string, string>) {
    super(message);
    this.name = 'FormSubmitError';
    this.fieldErrors = fieldErrors;
  }
}

/** Zod's wording → plain words a user can act on. */
export function friendlyFieldMessage(raw: string): string {
  const m = raw.trim();
  if (/expected number, received NaN|expected number/i.test(m) && /received (NaN|string)/i.test(m)) return 'must be a number';
  const gt = m.match(/expected (?:number|integer) to be >(=?)\s*(-?[\d.]+)/i);
  if (gt) return gt[1] ? `must be ${gt[2]} or more` : `must be more than ${gt[2]}`;
  const lt = m.match(/expected (?:number|integer) to be <(=?)\s*(-?[\d.]+)/i);
  if (lt) return lt[1] ? `must be ${lt[2]} or less` : `must be less than ${lt[2]}`;
  const tooLong = m.match(/expected string to have <=\s*(\d+) characters/i);
  if (tooLong) return `can be at most ${tooLong[1]} characters`;
  const tooShort = m.match(/expected string to have >=\s*(\d+) characters/i);
  if (tooShort) return tooShort[1] === '1' ? 'is required' : `needs at least ${tooShort[1]} characters`;
  if (/expected int, received number|expected integer/i.test(m)) return 'must be a whole number';
  if (/invalid email/i.test(m)) return 'must be a valid email address';
  if (/received undefined|required/i.test(m)) return 'is required';
  if (/invalid option|expected one of/i.test(m)) return 'is not one of the allowed choices';
  if (/invalid date|expected date/i.test(m)) return 'must be a valid date';
  return m.replace(/^Invalid input:\s*/i, '');
}

/** Build the error to throw from a failed save response body. */
export function saveError(body: unknown, fallback: string): Error {
  const b = (body ?? {}) as { error?: unknown; details?: { fieldErrors?: Record<string, unknown>; formErrors?: unknown } };
  const message = typeof b.error === 'string' && b.error ? b.error : fallback;
  const raw = b.details?.fieldErrors ?? {};
  const fieldErrors: Record<string, string> = {};
  for (const [name, msgs] of Object.entries(raw)) {
    const first = Array.isArray(msgs) ? msgs.find((x) => typeof x === 'string') : typeof msgs === 'string' ? msgs : null;
    if (first) fieldErrors[name] = friendlyFieldMessage(first);
  }
  if (Object.keys(fieldErrors).length) return new FormSubmitError(message, fieldErrors);
  // A whole-form rule (no single field) still says what it is, not just "Validation failed".
  const formErrors = Array.isArray(b.details?.formErrors) ? b.details.formErrors.filter((x): x is string => typeof x === 'string' && x.trim() !== '') : [];
  return new Error(formErrors.length ? `${message}: ${formErrors.join('; ')}` : message);
}
