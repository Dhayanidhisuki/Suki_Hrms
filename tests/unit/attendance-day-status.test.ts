import { describe, it, expect } from 'vitest';
import { dayStatus, type DayStatusFields } from '@/lib/attendanceDayStatus';

function day(overrides: Partial<DayStatusFields>): DayStatusFields {
  return {
    status: 'Present',
    workingMinutes: 480,
    earlyOutMinutes: 0,
    otMinutesCalculated: 0,
    otMinutesApproved: null,
    ...overrides,
  };
}

describe('dayStatus', () => {
  it('returns none for a missing day', () => {
    expect(dayStatus(undefined)).toBe('none');
    expect(dayStatus(null)).toBe('none');
  });

  it('classifies WeeklyOff, Holiday, Leave, and Permission by their raw status', () => {
    expect(dayStatus(day({ status: 'WeeklyOff' }))).toBe('weekly-off');
    expect(dayStatus(day({ status: 'Holiday' }))).toBe('holiday');
    expect(dayStatus(day({ status: 'Leave' }))).toBe('leave');
    expect(dayStatus(day({ status: 'Permission' }))).toBe('permission');
  });

  it('classifies LOP as its own bucket even though workingMinutes is 0 (regression: was silently merged into absent)', () => {
    expect(dayStatus(day({ status: 'LOP', workingMinutes: 0 }))).toBe('lop');
  });

  it('classifies HalfDay as its own bucket rather than falling through to present', () => {
    expect(dayStatus(day({ status: 'HalfDay', workingMinutes: 240 }))).toBe('half-day');
  });

  it('classifies Absent by explicit status', () => {
    expect(dayStatus(day({ status: 'Absent', workingMinutes: 0 }))).toBe('absent');
  });

  it('classifies a day with zero working minutes as absent even without an explicit Absent status', () => {
    expect(dayStatus(day({ status: 'Present', workingMinutes: 0 }))).toBe('absent');
  });

  it('classifies MissingPunch as its own bucket even though workingMinutes is 0 (regression: was silently merged into absent, same bug class as LOP)', () => {
    expect(dayStatus(day({ status: 'MissingPunch', workingMinutes: 0 }))).toBe('missing-punch');
  });

  it('classifies a day with approved OT minutes as overtime, preferring approved over calculated', () => {
    expect(dayStatus(day({ otMinutesCalculated: 0, otMinutesApproved: 30 }))).toBe('overtime');
    expect(dayStatus(day({ otMinutesCalculated: 30, otMinutesApproved: null }))).toBe('overtime');
  });

  it('classifies a day with early-out minutes and no OT as early-out', () => {
    expect(dayStatus(day({ earlyOutMinutes: 15 }))).toBe('early-out');
  });

  it('falls back to present for a plain worked day', () => {
    expect(dayStatus(day({}))).toBe('present');
  });
});
