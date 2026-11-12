// Late arrival made up by staying late (rule agreed 2026-11-11) — pure, no database.
// Shift 09:30–18:30 (540 min), 10 min grace; examples are the ones agreed with HR.
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));

import { computeAttendanceMetrics, computeLomMinutes, computeOtPayableMinutes, lateMadeUp } from '@/lib/attendanceCalc';
import { deriveStatusAndMinutes, type DailyShift } from '@/lib/biometricConversion';

const shift = { startTime: '09:30', endTime: '18:30', graceMinutes: 10 };
const daily: DailyShift = { shiftMasterId: 1, startMinutes: 570, endMinutes: 1110, standardMinutes: 540, graceMinutes: 10 };
const otPlan = { applicableAfterMinutes: 30, roundingSlabMinutes: 30 };
// IST wall clock stored as UTC fields, like every attendance source.
const at = (hhmm: string) => new Date(Date.UTC(2026, 10, 11, Number(hhmm.slice(0, 2)), Number(hhmm.slice(3))));

/** One day the way the attendance screens show it. */
function day(inT: string, outT: string, overtimeAllowed: boolean) {
  const d = deriveStatusAndMinutes(null, at(inT), at(outT), daily, 0, null, overtimeAllowed);
  const lom = computeLomMinutes(d.lateMinutes, d.earlyOutMinutes, shift, null, 0, d.workingMinutes);
  const otPay = overtimeAllowed ? computeOtPayableMinutes(d.otMinutes, otPlan, 18 * 60 + 30) : null;
  return { late: d.lateMinutes, lom, otRaw: overtimeAllowed ? d.otMinutes : null, otPay };
}

describe('employee not eligible for OT (Madubalan)', () => {
  it('within grace: no LOM', () => {
    expect(day('09:38', '18:30', false)).toMatchObject({ late: 8, lom: 0 });
  });
  it('late 65, stayed 58 ≥ 55 needed: LOM 0', () => {
    expect(day('10:35', '19:28', false)).toMatchObject({ late: 65, lom: 0, otRaw: null });
  });
  it('late 65, stayed only 30: partial make-up, LOM 25 (55 after grace − 30 stayed back)', () => {
    expect(day('10:35', '19:00', false)).toMatchObject({ late: 65, lom: 25 });
  });
});

describe('employee eligible for OT (Madhu), OT minimum 30, round-off 30', () => {
  it('on time, out 19:40: unchanged — OT raw 70, payable 60', () => {
    expect(day('09:30', '19:40', true)).toEqual({ late: 0, lom: 0, otRaw: 70, otPay: 60 });
  });
  it('late 60, out 19:40: LOM 0, OT raw 10 (550 − 540), payable 0 (below minimum)', () => {
    expect(day('10:30', '19:40', true)).toEqual({ late: 60, lom: 0, otRaw: 10, otPay: 0 });
  });
  it('late 60, out 20:10: LOM 0, OT raw 40, payable 30', () => {
    expect(day('10:30', '20:10', true)).toEqual({ late: 60, lom: 0, otRaw: 40, otPay: 30 });
  });
  it('late 60, out 19:00 (partly made up): LOM 20 (50 − 30 stayed back), the 30 after shift covers lateness so no OT', () => {
    expect(day('10:30', '19:00', true)).toEqual({ late: 60, lom: 20, otRaw: 0, otPay: 0 });
  });
});

describe('lateMadeUp edges', () => {
  const base = { lateMinutes: 60, earlyOutMinutes: 0, workedMinutes: 530, shiftMinutes: 540, graceMinutes: 10 };
  it('exactly the needed minutes counts as made up', () => {
    expect(lateMadeUp(base)).toBe(true);
    expect(lateMadeUp({ ...base, workedMinutes: 529 })).toBe(false);
  });
  it('never with an early-out, or when lateness is within grace', () => {
    expect(lateMadeUp({ ...base, earlyOutMinutes: 5, workedMinutes: 600 })).toBe(false);
    expect(lateMadeUp({ ...base, lateMinutes: 10, workedMinutes: 600 })).toBe(false);
  });
  it('early-out is still charged in full', () => {
    expect(computeLomMinutes(60, 20, shift, null, 0, 600)).toBe(70);
  });
  it('without worked minutes, LOM is exactly as before', () => {
    expect(computeLomMinutes(65, 0, shift, null, 0)).toBe(55);
  });
  it('manual entry (computeAttendanceMetrics) follows the same OT rule', () => {
    expect(computeAttendanceMetrics(at('10:30'), at('19:40'), shift)).toEqual({ lateMinutes: 60, earlyOutMinutes: 0, workingMinutes: 550, otMinutesCalculated: 10 });
    expect(computeAttendanceMetrics(at('10:30'), at('19:00'), shift)).toEqual({ lateMinutes: 60, earlyOutMinutes: 0, workingMinutes: 510, otMinutesCalculated: 0 });
  });
});
