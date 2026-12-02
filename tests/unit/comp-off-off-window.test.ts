/**
 * Comp-Off master date-off window (src/lib/compOffRules.ts): how far before /
 * after the day worked the date off may fall.
 */
import { describe, expect, it } from 'vitest';
import { offDayWindow, offDayWindowError } from '@/lib/compOffRules';

const open = { offBeforeDays: null, useWithinDays: null, expiryMonths: 0 };

describe('offDayWindow', () => {
  it('is open on both sides when nothing is set', () => {
    expect(offDayWindow('2026-12-10', open)).toEqual({ min: null, max: null });
  });

  it('blank before-limit = no limit; 0 = not before the day worked', () => {
    expect(offDayWindow('2026-12-10', { ...open, offBeforeDays: null }).min).toBeNull();
    expect(offDayWindow('2026-12-10', { ...open, offBeforeDays: 0 }).min).toBe('2026-12-10');
    expect(offDayWindow('2026-12-10', { ...open, offBeforeDays: 15 }).min).toBe('2026-11-25');
  });

  it('after-limit uses Use within days, else expiry months', () => {
    expect(offDayWindow('2026-12-10', { ...open, useWithinDays: 30, expiryMonths: 3 }).max).toBe('2027-01-09');
    expect(offDayWindow('2026-12-10', { ...open, expiryMonths: 3 }).max).toBe('2027-03-10');
  });
});

describe('offDayWindowError', () => {
  const p = { offBeforeDays: 7, useWithinDays: 30, expiryMonths: 3 };

  it('accepts days inside the window, both ends included', () => {
    expect(offDayWindowError('2026-12-10', '2026-12-03', p)).toBeNull();
    expect(offDayWindowError('2026-12-10', '2027-01-09', p)).toBeNull();
  });

  it('refuses a day too early or too late', () => {
    expect(offDayWindowError('2026-12-10', '2026-12-02', p)).toMatch(/at most 7 days before/);
    expect(offDayWindowError('2026-12-10', '2027-01-10', p)).toMatch(/on or before/);
  });

  it('says "cannot be before" when the before-limit is 0', () => {
    expect(offDayWindowError('2026-12-10', '2026-12-09', { ...p, offBeforeDays: 0 })).toMatch(/cannot be before/);
  });

  it('never refuses with no limits set', () => {
    expect(offDayWindowError('2026-12-10', '2020-01-01', open)).toBeNull();
    expect(offDayWindowError('2026-12-10', '2030-01-01', open)).toBeNull();
  });
});
