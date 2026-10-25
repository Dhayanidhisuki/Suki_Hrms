import { describe, expect, it } from 'vitest';
import { regroupEmployeeDays, type MatchShift } from './shiftPunchMatching';
import type { ParsedDeviceDay } from './biometricApi';

const SHIFTS: MatchShift[] = [
  { id: 1, startMinutes: 6 * 60, standardMinutes: 8 * 60, toleranceMinutes: 180 },
  { id: 2, startMinutes: 14 * 60, standardMinutes: 9 * 60, toleranceMinutes: 180 },
  { id: 3, startMinutes: 22 * 60, standardMinutes: 9 * 60, toleranceMinutes: 180 },
  { id: 4, startMinutes: 9 * 60, standardMinutes: 9 * 60, toleranceMinutes: 180 },
];

const at = (d: string, hm: string) => new Date(`${d}T${hm}:00.000Z`);
const day = (d: string, inHm: string | null, outHm: string | null = null): ParsedDeviceDay => {
  const date = new Date(`${d}T00:00:00.000Z`);
  return {
    userid: '1',
    username: 'x',
    date,
    firstIn: inHm ? { date, at: at(d, inHm) } : null,
    lastOut: outHm ? { date, at: at(d, outHm) } : null,
    eventCount: 2,
  };
};
const rostered = () => 2; // Evening

describe('regroupEmployeeDays', () => {
  it('22:20 on an Evening roster matches Night; the 07:05 exit closes it', () => {
    const r = regroupEmployeeDays([day('2026-10-01', '22:20'), day('2026-10-02', '07:05')], SHIFTS, rostered);
    expect(r.unmatched).toHaveLength(0);
    expect(r.days).toHaveLength(1);
    expect(r.days[0].matchedShiftId).toBe(3);
    expect(r.days[0].date.toISOString().slice(0, 10)).toBe('2026-10-01');
    expect(r.days[0].lastOut?.at.toISOString()).toBe('2026-10-02T07:05:00.000Z');
  });

  it('an exit hours past the shift end is still the check-out, and the next night starts a new day', () => {
    const r = regroupEmployeeDays(
      [day('2026-10-01', '21:58'), day('2026-10-02', '10:00', '21:55'), day('2026-10-03', '07:00')],
      SHIFTS,
      rostered
    );
    expect(r.days.map((d) => d.date.toISOString().slice(0, 10))).toEqual(['2026-10-01', '2026-10-02']);
    expect(r.days[0].lastOut?.at.toISOString()).toBe('2026-10-02T10:00:00.000Z');
    expect(r.days[1].firstIn?.at.toISOString()).toBe('2026-10-02T21:55:00.000Z');
    expect(r.days[1].lastOut?.at.toISOString()).toBe('2026-10-03T07:00:00.000Z');
  });

  it('a punch far from every shift start is reported, not guessed', () => {
    const shifts = SHIFTS.map((s) => ({ ...s, toleranceMinutes: 60 }));
    const r = regroupEmployeeDays([day('2026-10-01', '18:00')], shifts, rostered);
    expect(r.unmatched).toHaveLength(1);
    expect(r.days[0].matchedShiftId).toBeUndefined();
    expect(r.days[0].lastOut).toBeNull();
  });

  it('a double shift ending at a punch no shift starts near is closed, not flagged', () => {
    // Real device case: General 09:39 -> 02:50 next day (02:50 is outside every tolerance).
    const r = regroupEmployeeDays([day('2026-10-11', '09:39'), day('2026-10-12', '02:50')], SHIFTS, rostered);
    expect(r.unmatched).toHaveLength(0);
    expect(r.days).toHaveLength(1);
    expect(r.days[0].lastOut?.at.toISOString()).toBe('2026-10-12T02:50:00.000Z');
  });

  it('first punch in, last punch out when there are several', () => {
    const r = regroupEmployeeDays([day('2026-10-01', '13:55', '23:10')], SHIFTS, rostered);
    expect(r.days[0].matchedShiftId).toBe(2);
    expect(r.days[0].lastOut?.at.toISOString()).toBe('2026-10-01T23:10:00.000Z');
  });
});
