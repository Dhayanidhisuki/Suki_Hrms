// Early arrival covering an early exit (rule agreed 2026-11-12) — pure, no database.
// Applied only when the LOM is approved (approve / bulk-approve take it off the
// canonical LOM). Shift 09:30–18:30 (540 min), 10 min grace.
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));

import { computeLomMinutes, earlyArrivalMinutes, earlyInCreditMinutes } from '@/lib/attendanceCalc';
import { deriveStatusAndMinutes, type DailyShift } from '@/lib/biometricConversion';

const shift = { startTime: '09:30', endTime: '18:30', graceMinutes: 10 };
const daily: DailyShift = { shiftMasterId: 1, startMinutes: 570, endMinutes: 1110, standardMinutes: 540, graceMinutes: 10 };
// IST wall clock stored as UTC fields, like every attendance source.
const at = (hhmm: string) => new Date(Date.UTC(2026, 10, 12, Number(hhmm.slice(0, 2)), Number(hhmm.slice(3))));

/** LOM before approval, and what approving deducts. */
function day(inT: string, outT: string) {
  const d = deriveStatusAndMinutes(null, at(inT), at(outT), daily, 0, null, false);
  const lom = computeLomMinutes(d.lateMinutes, d.earlyOutMinutes, shift, null, 0, d.workingMinutes);
  const credit = earlyInCreditMinutes(at(inT), d.earlyOutMinutes, shift);
  return { early: d.earlyOutMinutes, lom, credit, onApproval: Math.max(0, lom - credit) };
}

describe('early arrival covers early exit on approval', () => {
  it('Ringijoylin: in 08:22, out 17:26 → LOM 64 until approved, 0 after', () => {
    expect(day('08:22', '17:26')).toEqual({ early: 64, lom: 64, credit: 64, onApproval: 0 });
  });
  it('partial: in 09:00, out 17:30 → 30 credited of 60, 30 deducted', () => {
    expect(day('09:00', '17:30')).toMatchObject({ early: 60, lom: 60, credit: 30, onApproval: 30 });
  });
  it('on time in, left early → nothing credited', () => {
    expect(day('09:30', '17:30')).toMatchObject({ early: 60, credit: 0, onApproval: 60 });
  });
  it('came early, left on time → no LOM and no credit (never creates OT or a negative)', () => {
    expect(day('08:30', '18:30')).toMatchObject({ early: 0, lom: 0, credit: 0, onApproval: 0 });
  });
  it('late arrival is never offset by this rule', () => {
    expect(earlyInCreditMinutes(at('10:00'), 30, shift)).toBe(0);
  });
});

describe('earlyArrivalMinutes', () => {
  it('counts minutes before the shift start', () => {
    expect(earlyArrivalMinutes(at('08:22'), shift)).toBe(68);
  });
  it('0 without a punch or shift, or for an arrival over 12 h early', () => {
    expect(earlyArrivalMinutes(null, shift)).toBe(0);
    expect(earlyArrivalMinutes(at('08:22'), null)).toBe(0);
    expect(earlyArrivalMinutes(new Date(Date.UTC(2026, 10, 12, 0, 5)), { startTime: '22:00', endTime: '06:00', graceMinutes: 0 })).toBe(0);
  });
  it('night shift: in 21:15 for 22:00 → 45', () => {
    expect(earlyArrivalMinutes(new Date(Date.UTC(2026, 10, 12, 21, 15)), { startTime: '22:00', endTime: '06:00', graceMinutes: 0 })).toBe(45);
  });
});
