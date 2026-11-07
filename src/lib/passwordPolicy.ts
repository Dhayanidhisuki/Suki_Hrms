/**
 * One password rule for every place a password is set — self-service change,
 * reset link, admin create/reset (security audit 2026-11-07, L1).
 */

export const MIN_PASSWORD_LENGTH = 10;
export const MAX_PASSWORD_LENGTH = 72; // bcrypt ignores bytes past 72

const COMMON = new Set([
  'password', 'password1', 'password123', 'passw0rd', '12345678', '123456789', '1234567890',
  'qwerty123', 'qwertyuiop', 'admin123', 'admin@123', 'welcome123', 'welcome@123', 'letmein123',
  'iloveyou', 'abc12345', 'abcd1234', 'suki@123', 'suki12345', 'hrms@123', 'hrms12345', 'india@123',
  'changeme', 'changeme123', 'p@ssw0rd', 'p@ssword1',
]);

/** null when acceptable, otherwise the message to show the user. */
export function passwordPolicyError(password: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) return `Password must be at least ${MIN_PASSWORD_LENGTH} characters`;
  if (password.length > MAX_PASSWORD_LENGTH) return `Password must be at most ${MAX_PASSWORD_LENGTH} characters`;
  if (COMMON.has(password.toLowerCase())) return 'That password is too common — choose another';
  if (/^(.)\1+$/.test(password)) return 'Password cannot be one repeated character';
  const classes = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter((r) => r.test(password)).length;
  if (classes < 2) return 'Use at least two of: lowercase, uppercase, numbers, symbols';
  return null;
}
