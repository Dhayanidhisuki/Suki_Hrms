/**
 * Comp-Off "Date Off" for a past day (src/lib/compOffOffDay.ts): only a LOP or
 * Absent day may be settled; the IST date decides what "past" is. Pure parts only.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));

import { pastOffDayAllowed, todayIstYmd } from '@/lib/compOffOffDay';

describe('pastOffDayAllowed', () => {
  it('allows LOP and Absent days', () => {
    expect(pastOffDayAllowed('LOP')).toBe(true);
    expect(pastOffDayAllowed('Absent')).toBe(true);
  });

  it('refuses worked, paid and blank days', () => {
    for (const s of ['Present', 'HalfDay', 'WeeklyOff', 'Holiday', 'Leave', 'MissingPunch', 'OnDuty', '', null, undefined]) {
      expect(pastOffDayAllowed(s)).toBe(false);
    }
  });
});

describe('todayIstYmd', () => {
  it('uses the Indian date, not UTC', () => {
    // 20:00 UTC on 1 Dec = 01:30 IST on 2 Dec
    expect(todayIstYmd(new Date('2026-12-01T20:00:00Z'))).toBe('2026-12-02');
    // 18:00 UTC on 1 Dec = 23:30 IST on 1 Dec
    expect(todayIstYmd(new Date('2026-12-01T18:00:00Z'))).toBe('2026-12-01');
  });
});
