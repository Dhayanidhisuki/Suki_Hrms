import { describe, it, expect } from 'vitest';
import { deriveClaimStatus, parseTravelDate, sumApproved } from '@/lib/petrolClaims';

describe('deriveClaimStatus', () => {
  it('stays PENDING while any day is undecided', () => {
    expect(deriveClaimStatus(['APPROVED', 'PENDING', 'REJECTED'])).toBe('PENDING');
    expect(deriveClaimStatus(['PENDING'])).toBe('PENDING');
  });

  it('is APPROVED only when every day is approved', () => {
    expect(deriveClaimStatus(['APPROVED', 'APPROVED'])).toBe('APPROVED');
  });

  it('is REJECTED only when every day is rejected', () => {
    expect(deriveClaimStatus(['REJECTED', 'REJECTED'])).toBe('REJECTED');
  });

  it('is PARTIAL for a decided mix of approved and rejected days', () => {
    expect(deriveClaimStatus(['APPROVED', 'REJECTED'])).toBe('PARTIAL');
  });

  it('treats an empty list as PENDING rather than throwing', () => {
    expect(deriveClaimStatus([])).toBe('PENDING');
  });
});

describe('sumApproved', () => {
  it('adds approved days only and rounds to paise', () => {
    expect(
      sumApproved([
        { status: 'APPROVED', approvedAmount: 10.005 },
        { status: 'APPROVED', approvedAmount: 20 },
        { status: 'REJECTED', approvedAmount: 99 },
        { status: 'PENDING', approvedAmount: 5 },
      ])
    ).toBe(30.01);
  });
});

describe('parseTravelDate', () => {
  it('accepts a real calendar date as UTC midnight', () => {
    expect(parseTravelDate('2026-10-05')?.toISOString()).toBe('2026-10-05T00:00:00.000Z');
  });

  it('rejects malformed and impossible dates', () => {
    expect(parseTravelDate('05-10-2026')).toBeNull();
    expect(parseTravelDate('2026-02-30')).toBeNull();
    expect(parseTravelDate('')).toBeNull();
  });
});
