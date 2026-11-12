/**
 * deriveStatusAndMinutes — early-out on the real timeline. A check-out after
 * midnight from a day / evening shift is AFTER the shift end, not hours
 * "early" (ACE, 3 Nov 2026: Shift 2 14:00–22:00, out 02:28 → 1172 early).
 */

import { describe, it, expect, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));

import { deriveStatusAndMinutes, type DailyShift } from '@/lib/biometricConversion';

const shift = (start: string, end: string): DailyShift => {
  const m = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
  const s = m(start), e = m(end);
  return { shiftMasterId: 1, startMinutes: s, endMinutes: e, standardMinutes: e > s ? e - s : e + 1440 - s, graceMinutes: 0 };
};
// Times are IST wall clock stored as UTC fields, like every attendance source.
const at = (day: number, hhmm: string) => new Date(Date.UTC(2026, 10, day, Number(hhmm.slice(0, 2)), Number(hhmm.slice(3))));
const early = (sh: DailyShift, inT: Date, outT: Date) => deriveStatusAndMinutes(null, inT, outT, sh, 0, null, true).earlyOutMinutes;

describe('early-out minutes', () => {
  it('evening shift, check-out after midnight: not early (the ACE case)', () => {
    const r = deriveStatusAndMinutes(null, at(2, '16:36'), at(3, '02:28'), shift('14:00', '22:00'), 0, null, true);
    expect(r.earlyOutMinutes).toBe(0);
    expect(r.workingMinutes).toBe(592);
    expect(r.lateMinutes).toBe(156);
  });

  it('day shift, left before the end: early', () => {
    expect(early(shift('09:00', '17:30'), at(3, '09:00'), at(3, '17:00'))).toBe(30);
  });

  it('day shift, left on or after the end: not early', () => {
    expect(early(shift('09:00', '17:30'), at(3, '09:00'), at(3, '17:30'))).toBe(0);
    expect(early(shift('09:00', '17:30'), at(3, '09:00'), at(3, '19:00'))).toBe(0);
  });

  it('night shift 22:00–06:00, out next morning before 06:00: early', () => {
    expect(early(shift('22:00', '06:00'), at(2, '22:00'), at(3, '05:00'))).toBe(60);
  });

  it('night shift 22:00–06:00, out after 06:00: not early', () => {
    expect(early(shift('22:00', '06:00'), at(2, '21:33'), at(3, '06:30'))).toBe(0);
  });

  it('night shift 22:00–06:00, out before midnight: early until 06:00', () => {
    expect(early(shift('22:00', '06:00'), at(2, '22:00'), at(2, '23:00'))).toBe(420);
  });
});

describe('night shift 22:00–06:00 — late / early / OT on the shift that started the evening before', () => {
  const night = shift('22:00', '06:00');

  it('in 23:30, out 08:00 next morning: 90 late, 0 early, 30 OT, 510 worked', () => {
    const r = deriveStatusAndMinutes(null, at(2, '23:30'), at(3, '08:00'), night, 0, null, true);
    // Stayed 120 past 06:00 against 90 late: the late arrival is made up (lateMadeUp,
    // 2026-11-11), so OT is time worked beyond the 480-min shift, 510 − 480 = 30.
    expect(r).toMatchObject({ lateMinutes: 90, earlyOutMinutes: 0, otMinutes: 30, workingMinutes: 510, status: 'Present' });
  });

  it('in 00:30 (after midnight), out 06:30: 150 late, 0 early, 360 worked; the 30 after shift covers lateness, so no OT', () => {
    const r = deriveStatusAndMinutes(null, at(3, '00:30'), at(3, '06:30'), night, 0, null, true);
    expect(r).toMatchObject({ lateMinutes: 150, earlyOutMinutes: 0, otMinutes: 0, workingMinutes: 360 });
  });

  it('in 00:30, out 05:00: 150 late and 60 early', () => {
    const r = deriveStatusAndMinutes(null, at(3, '00:30'), at(3, '05:00'), night, 0, null, true);
    expect(r).toMatchObject({ lateMinutes: 150, earlyOutMinutes: 60, otMinutes: 0 });
  });

  it('OT below the OT plan threshold is not counted', () => {
    expect(deriveStatusAndMinutes(null, at(3, '00:30'), at(3, '06:30'), night, 60, null, true).otMinutes).toBe(0);
  });
});

describe('day shift late is unchanged', () => {
  it('09:00–17:30, in 09:10: 10 late; in 08:00 (early): 0 late', () => {
    expect(deriveStatusAndMinutes(null, at(3, '09:10'), at(3, '17:30'), shift('09:00', '17:30'), 0, null, true).lateMinutes).toBe(10);
    expect(deriveStatusAndMinutes(null, at(3, '08:00'), at(3, '17:30'), shift('09:00', '17:30'), 0, null, true).lateMinutes).toBe(0);
  });
});
