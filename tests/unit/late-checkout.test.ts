/**
 * Web late check-out rules (src/lib/lateCheckout.ts): what a Check Out for an open
 * day records, by OT eligibility and the employee's reason. Pure — no database.
 * Example from the SOP: shift 6:00 AM–2:00 PM, IN 6:00 AM, Check Out 6:00 AM next day.
 */
import { describe, expect, it } from 'vitest';
import { isLateCheckout, resolveCheckoutOut, type OpenDay } from '@/lib/lateCheckout';

const wall = (iso: string) => new Date(`${iso}Z`); // IST wall clock: UTC fields read as IST digits

const day = (otEligible: boolean, todayIn: Date | null = null): OpenDay => ({
  date: wall('2026-11-26T00:00:00'),
  inTime: wall('2026-11-26T06:00:00'),
  inSource: 'hrms',
  shiftEnd: wall('2026-11-26T14:00:00'),
  otEligible,
  todayIn,
});

const nextMorning = wall('2026-11-27T06:00:00');

describe('late check-out', () => {
  it('not OT-eligible: closes at shift end, tagged', () => {
    expect(resolveCheckoutOut(day(false), nextMorning, null)).toEqual({
      outTime: wall('2026-11-26T14:00:00'),
      ref: 'late-checkout:shift_end',
    });
  });

  it('OT-eligible, worked late: closes at the click time so OT is calculated and queued', () => {
    expect(resolveCheckoutOut(day(true), nextMorning, 'worked')).toEqual({ outTime: nextMorning, ref: 'late-checkout:worked' });
  });

  it('OT-eligible, forgot: closes at shift end, no OT', () => {
    expect(resolveCheckoutOut(day(true), nextMorning, 'forgot')).toEqual({
      outTime: wall('2026-11-26T14:00:00'),
      ref: 'late-checkout:forgot',
    });
  });

  it('OT-eligible with no reason is refused', () => {
    expect(resolveCheckoutOut(day(true), nextMorning, null)).toHaveProperty('error');
  });

  it('within 2 h of shift end it is an ordinary punch-out at the click time (e.g. a night shift next morning)', () => {
    const click = wall('2026-11-26T15:30:00');
    expect(isLateCheckout(day(true), click)).toBe(false);
    expect(resolveCheckoutOut(day(true), click, null)).toEqual({ outTime: click, ref: null });
    expect(resolveCheckoutOut(day(false), click, null)).toEqual({ outTime: click, ref: null });
  });

  it('more than 2 h after shift end is late', () => {
    expect(isLateCheckout(day(false), wall('2026-11-26T16:01:00'))).toBe(true);
  });
});

describe('check-out for an open day after a check-in today (biometric device took today\'s punch)', () => {
  const deviceIn = wall('2026-11-27T05:55:00');
  const click = wall('2026-11-27T09:30:00');

  it('closes at shift end with no OT, even for an OT-eligible employee, and asks no reason', () => {
    const closed = { outTime: wall('2026-11-26T14:00:00'), ref: 'late-checkout:shift_end' };
    expect(resolveCheckoutOut(day(true, deviceIn), click, null)).toEqual(closed);
    expect(resolveCheckoutOut(day(false, deviceIn), click, null)).toEqual(closed);
  });

  it('"worked late" is not honoured: the click is not when they left', () => {
    expect(resolveCheckoutOut(day(true, deviceIn), click, 'worked')).toEqual({
      outTime: wall('2026-11-26T14:00:00'),
      ref: 'late-checkout:shift_end',
    });
  });

  it('never records an out past shift end, even inside the 2 h ordinary window', () => {
    // Overnight-style case: shift ends on "today", today's check-in is already there, click 1 h after shift end.
    const open: OpenDay = { ...day(true, wall('2026-11-27T05:58:00')), shiftEnd: wall('2026-11-27T06:00:00') };
    expect(resolveCheckoutOut(open, wall('2026-11-27T07:00:00'), null)).toEqual({
      outTime: wall('2026-11-27T06:00:00'),
      ref: 'late-checkout:shift_end',
    });
  });

  it('a click before shift end is still an ordinary punch-out at the click time', () => {
    const open: OpenDay = { ...day(true, wall('2026-11-27T05:00:00')), shiftEnd: wall('2026-11-27T06:00:00') };
    const early = wall('2026-11-27T05:30:00');
    expect(resolveCheckoutOut(open, early, null)).toEqual({ outTime: early, ref: null });
  });
});

describe('OT engine on a next-day check-out', () => {
  it('worked late from 2:00 PM to 6:00 AM next day = 16 h OT for an eligible employee, 0 otherwise', async () => {
    const { deriveStatusAndMinutes } = await import('@/lib/biometricConversion');
    const shift = { shiftMasterId: 1, startMinutes: 360, endMinutes: 840, standardMinutes: 480, graceMinutes: 0 };
    const eligible = deriveStatusAndMinutes(null, wall('2026-11-26T06:00:00'), nextMorning, shift, 0, null, true);
    expect(eligible.otMinutes).toBe(16 * 60);
    expect(eligible.status).toBe('Present');
    const atShiftEnd = deriveStatusAndMinutes(null, wall('2026-11-26T06:00:00'), wall('2026-11-26T14:00:00'), shift, 0, null, true);
    expect(atShiftEnd.otMinutes).toBe(0);
    expect(atShiftEnd.workingMinutes).toBe(480);
  });
});
