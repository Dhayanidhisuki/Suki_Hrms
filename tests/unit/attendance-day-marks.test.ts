import { describe, it, expect } from 'vitest';
import { dayCode, dayMarks, isSandwichDay, type DayCodeContext, type DayCodeRecord, type DayMarkInput } from '@/lib/attendanceDayMarks';

const ctx = (o: Partial<DayCodeContext> = {}): DayCodeContext => ({ holiday: false, weeklyOff: false, past: true, today: false, employed: true, ...o });
const rec = (o: Partial<DayCodeRecord> = {}): DayCodeRecord => ({
  status: 'Present',
  inTime: '2026-11-10T09:30:00.000Z',
  outTime: '2026-11-10T18:30:00.000Z',
  workingMinutes: 540,
  source: 'biometric',
  ...o,
});
const none = { inTime: null, outTime: null, workingMinutes: 0 };

describe('dayCode', () => {
  it('no record: A once the day is over, blank today / future / not employed', () => {
    expect(dayCode(undefined, ctx())).toBe('A');
    expect(dayCode(undefined, ctx({ past: false, today: true }))).toBe('');
    expect(dayCode(undefined, ctx({ past: false }))).toBe('');
    expect(dayCode(undefined, ctx({ employed: false }))).toBe('');
    expect(dayCode(undefined, ctx({ weeklyOff: true }))).toBe('WO');
    expect(dayCode(undefined, ctx({ holiday: true }))).toBe('H');
  });

  it('A, LOP and L', () => {
    expect(dayCode(rec({ ...none, status: 'LOP', source: 'SYSTEM_AUTO' }), ctx())).toBe('A');
    expect(dayCode(rec({ ...none, status: 'LOP', source: 'SYSTEM_AUTO', leaveApplicationId: 5 }), ctx())).toBe('LOP');
    expect(dayCode(rec({ ...none, status: 'LOP', source: 'manual', leaveApplicationId: 5 }), ctx())).toBe('LOP');
    expect(dayCode(rec({ ...none, status: 'LOP', source: 'manual' }), ctx())).toBe('LOP');
    expect(dayCode(rec({ ...none, status: 'Leave', leaveApplicationId: 5 }), ctx())).toBe('L');
    expect(dayCode(rec({ ...none, status: 'Absent' }), ctx())).toBe('A');
    expect(dayCode(rec({ ...none }), ctx())).toBe('A');
  });

  it('sandwiched off day: a holiday / weekly off the sandwich rule counted shows as LOP (or L), not H / WO', () => {
    // Suki, Gowri E131: LOP #1283 7–10 Nov, holiday 8 Nov written LOP / SANDWICH.
    const sw = rec({ ...none, status: 'LOP', source: 'manual', leaveApplicationId: 1283, leaveDayKind: 'SANDWICH' });
    expect(dayCode(sw, ctx({ holiday: true }))).toBe('LOP');
    expect(dayCode(sw, ctx({ weeklyOff: true }))).toBe('LOP');
    expect(isSandwichDay(sw)).toBe(true);
    // Paid side: the off day counted as the paid type.
    const paid = rec({ ...none, status: 'Leave', leaveApplicationId: 9, leaveDayKind: 'SANDWICH' });
    expect(dayCode(paid, ctx({ holiday: true }))).toBe('L');
    expect(isSandwichDay(paid)).toBe(true);
    // Not sandwiched: an ordinary leave day, a SANDWICH kind without a leave, or the day restored to Holiday.
    expect(isSandwichDay(rec({ ...none, status: 'LOP', leaveApplicationId: 5, leaveDayKind: 'LEAVE' }))).toBe(false);
    expect(isSandwichDay(rec({ ...none, status: 'LOP', leaveDayKind: 'SANDWICH' }))).toBe(false);
    expect(dayCode(rec({ ...none, status: 'LOP', leaveDayKind: 'SANDWICH' }), ctx({ holiday: true }))).toBe('H');
    expect(dayCode(rec({ ...none, status: 'Holiday', leaveApplicationId: 5, leaveDayKind: 'SANDWICH' }), ctx({ holiday: true }))).toBe('H');
  });

  it('missing punch, on duty, half day, permission, offs', () => {
    expect(dayCode(rec({ outTime: null, workingMinutes: 0 }), ctx())).toBe('MP');
    expect(dayCode(rec({ outTime: null, workingMinutes: 0, status: 'MissingPunch' }), ctx())).toBe('MP');
    expect(dayCode(rec({ ...none, status: 'MissingPunch' }), ctx())).toBe('A');
    expect(dayCode(rec({ outTime: null, status: 'MissingPunch', workingMinutes: 0 }), ctx({ past: false, today: true }))).toBe('P');
    expect(dayCode(rec({ ...none, status: 'OnDuty' }), ctx())).toBe('OD');
    expect(dayCode(rec({ ...none, status: 'OnDuty' }), ctx({ holiday: true }))).toBe('OD');
    expect(dayCode(rec({ outTime: null, status: 'OnDuty' }), ctx({ past: false, today: true }))).toBe('OD');
    expect(dayCode(rec({ status: 'HalfDay' }), ctx())).toBe('HD');
    expect(dayCode(rec({ ...none, status: 'Permission' }), ctx())).toBe('P');
    expect(dayCode(rec({ ...none, status: 'WeeklyOff' }), ctx())).toBe('WO');
    expect(dayCode(rec({ ...none, status: 'LOP', source: 'SYSTEM_AUTO' }), ctx({ holiday: true }))).toBe('H');
    expect(dayCode(rec(), ctx({ holiday: true }))).toBe('P');
    expect(dayCode(rec(), ctx())).toBe('P');
  });
});

describe('dayMarks (09:30–18:30, grace 10)', () => {
  const m = (o: Partial<DayMarkInput> = {}) =>
    dayMarks({
      lateMinutes: 0,
      earlyOutMinutes: 0,
      inTime: '2026-11-10T09:30:00.000Z',
      shift: { startTime: '09:30', endTime: '18:30', graceMinutes: 10 },
      graceMinutes: 10,
      permissions: [],
      ...o,
    });
  const t = (h: number, min = 0) => h * 60 + min;

  it('late in: inside grace none, beyond red, covered orange, part covered red', () => {
    expect(m({ lateMinutes: 10 }).in).toBe(null);
    expect(m({ lateMinutes: 11 }).in).toBe('late');
    expect(m({ lateMinutes: 30, permissions: [{ from: t(9, 30), to: t(10) }] }).in).toBe('late-permission');
    expect(m({ lateMinutes: 45, permissions: [{ from: t(9, 30), to: t(10) }] }).in).toBe('late');
  });

  it('early out: red, covered orange, part covered red, morning permission does not cover it', () => {
    expect(m({ earlyOutMinutes: 60 }).out).toBe('early-out');
    expect(m({ earlyOutMinutes: 60, permissions: [{ from: t(17, 30), to: t(18, 30) }] }).out).toBe('early-permission');
    expect(m({ earlyOutMinutes: 90, permissions: [{ from: t(17, 30), to: t(18, 30) }] }).out).toBe('early-out');
    expect(m({ earlyOutMinutes: 60, permissions: [{ from: t(9, 30), to: t(10, 30) }] }).out).toBe('early-out');
  });

  it('came early and left early with the hours met: no flag at all', () => {
    expect(m({ inTime: '2026-11-10T08:30:00.000Z', earlyOutMinutes: 60 })).toEqual({ in: null, out: null });
    expect(m({ inTime: '2026-11-10T08:40:00.000Z', earlyOutMinutes: 60 }).out).toBe('early-out');
  });

  it('came early: blue from 30 minutes', () => {
    expect(m({ inTime: '2026-11-10T09:01:00.000Z' }).in).toBe(null);
    expect(m({ inTime: '2026-11-10T09:00:00.000Z' }).in).toBe('early-in');
  });

  it('night shift 22:00–06:00: permission after midnight covers the early out', () => {
    const shift = { startTime: '22:00', endTime: '06:00', graceMinutes: 0 };
    expect(m({ shift, graceMinutes: 0, inTime: '2026-11-10T22:00:00.000Z', earlyOutMinutes: 60, permissions: [{ from: t(5), to: t(6) }] })).toEqual({
      in: null,
      out: 'early-permission',
    });
  });

  it('no shift on record: nothing can excuse the early out', () => {
    expect(m({ shift: null, earlyOutMinutes: 20 }).out).toBe('early-out');
  });
});
