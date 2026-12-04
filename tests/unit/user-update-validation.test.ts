import { describe, it, expect } from 'vitest';
import { firstIssueMessage, isEmailFormat, userUpdateSchema } from '@/lib/validations/user';

const base = { roleId: 3, isActive: true, password: '', loginChannel: 'BOTH' as const };

describe('userUpdateSchema — Emp-ID logins', () => {
  it('accepts an Emp ID as the email (format is checked by the route only when changed)', () => {
    expect(userUpdateSchema.safeParse({ ...base, email: 'NHB954' }).success).toBe(true);
  });

  it('still rejects an empty email', () => {
    const r = userUpdateSchema.safeParse({ ...base, email: '  ' });
    expect(r.success).toBe(false);
    if (!r.success) expect(firstIssueMessage(r.error)).toBe('email: Email is required');
  });

  it('isEmailFormat tells real emails from Emp IDs', () => {
    expect(isEmailFormat('a@b.com')).toBe(true);
    expect(isEmailFormat('NHB954')).toBe(false);
  });
});
