import { describe, expect, it } from 'vitest';
import { OFF_BEFORE_SAME_MONTH, offDayWindow, offDayWindowError } from '@/lib/compOffRules';

// Suki rule (2026-12-04): Sunday 22 Nov worked → date off from 1 Nov (LOP / absent) up to 45 days after.
const suki = { offBeforeDays: OFF_BEFORE_SAME_MONTH, useWithinDays: 45, expiryMonths: 3 };

describe('comp-off date off from the 1st of the month worked', () => {
  it('opens on the 1st of the month and closes 45 days after the day worked', () => {
    expect(offDayWindow('2026-11-22', suki)).toEqual({ min: '2026-11-01', max: '2027-01-06' });
  });

  it('allows any day from the 1st up to the use-by date', () => {
    expect(offDayWindowError('2026-11-22', '2026-11-01', suki)).toBeNull();
    expect(offDayWindowError('2026-11-22', '2026-11-21', suki)).toBeNull();
    expect(offDayWindowError('2026-11-22', '2027-01-06', suki)).toBeNull();
  });

  it('refuses the previous month and after the use-by date', () => {
    expect(offDayWindowError('2026-11-22', '2026-10-31', suki)).toMatch(/1st of the month worked/);
    expect(offDayWindowError('2026-11-22', '2027-01-07', suki)).toMatch(/on or before 06 Jan 2027/);
  });

  it('a day worked on the 1st cannot go before it', () => {
    expect(offDayWindow('2026-12-01', suki).min).toBe('2026-12-01');
  });

  it('leaves the day-count and blank settings as they were', () => {
    expect(offDayWindow('2026-11-22', { ...suki, offBeforeDays: 10 }).min).toBe('2026-11-12');
    expect(offDayWindow('2026-11-22', { ...suki, offBeforeDays: 0 }).min).toBe('2026-11-22');
    expect(offDayWindow('2026-11-22', { ...suki, offBeforeDays: null }).min).toBeNull();
  });
});
