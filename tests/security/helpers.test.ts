import { describe, expect, it } from 'vitest';
import { passwordPolicyError } from '@/lib/passwordPolicy';
import { neutralizeFormula } from '@/lib/formulaGuard';
import { hit, isBlocked, reset } from '@/lib/rateLimit';
import { contentMatchesExtension } from '@/lib/file-storage';
import { safeErrorMessage } from '@/lib/safeError';

describe('password policy', () => {
  it('rejects short, common and single-class passwords', () => {
    expect(passwordPolicyError('short1A')).toMatch(/at least 10/);
    expect(passwordPolicyError('password123')).toMatch(/too common/);
    expect(passwordPolicyError('abcdefghijk')).toMatch(/two of/);
    expect(passwordPolicyError('aaaaaaaaaaaa')).toBeTruthy();
  });
  it('accepts a reasonable password', () => {
    expect(passwordPolicyError('Payroll-Nov-2026')).toBeNull();
    expect(passwordPolicyError('correct horse 42')).toBeNull();
  });
});

describe('formula injection guard', () => {
  it('neutralises formula-looking text', () => {
    expect(neutralizeFormula('=HYPERLINK("http://x")')).toBe(`'=HYPERLINK("http://x")`);
    expect(neutralizeFormula('@SUM(A1)')).toBe(`'@SUM(A1)`);
    expect(neutralizeFormula('+cmd')).toBe(`'+cmd`);
  });
  it('leaves numbers and ordinary text alone', () => {
    expect(neutralizeFormula('-1500.50')).toBe('-1500.50');
    expect(neutralizeFormula(-12)).toBe(-12);
    expect(neutralizeFormula('Ravi Kumar')).toBe('Ravi Kumar');
  });
});

describe('rate limiter', () => {
  it('blocks after the limit and resets', () => {
    const key = `t-${Math.random()}`;
    for (let i = 0; i < 5; i++) expect(hit(key, 5, 60_000).allowed).toBe(true);
    expect(hit(key, 5, 60_000).allowed).toBe(false);
    expect(isBlocked(key, 5).blocked).toBe(true);
    reset(key);
    expect(isBlocked(key, 5).blocked).toBe(false);
  });
});

describe('upload content check', () => {
  it('accepts real signatures and refuses renamed files', () => {
    expect(contentMatchesExtension(Buffer.from('%PDF-1.7\n...'), '.pdf')).toBe(true);
    expect(contentMatchesExtension(Buffer.from('<html><script>alert(1)</script>'), '.pdf')).toBe(false);
    expect(contentMatchesExtension(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]), '.png')).toBe(true);
    expect(contentMatchesExtension(Buffer.from('GIF89a'), '.png')).toBe(false);
    expect(contentMatchesExtension(Buffer.from('a,b\n1,2\n'), '.csv')).toBe(true);
    expect(contentMatchesExtension(Buffer.from([0x50, 0x4b, 0x03, 0x04]), '.xlsx')).toBe(true);
  });
});

describe('safe error message', () => {
  it('passes business errors and hides internal ones', () => {
    expect(safeErrorMessage(new Error('Request is already approved'), 'x')).toBe('Request is already approved');
    expect(safeErrorMessage(new Error('Invalid `prisma.user.findMany()` invocation'), 'Something went wrong')).toBe('Something went wrong');
    expect(safeErrorMessage(new Error('connect ECONNREFUSED 192.168.1.160:1433'), 'Something went wrong')).toBe('Something went wrong');
  });
});
