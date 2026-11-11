import { describe, expect, it } from 'vitest';
import { classifyDay, fmtMinutes } from './report';
import { isDue } from './scheduler';
import { reportWindow, SCHEDULE_DEFAULTS, type Schedule } from './send';

const base = {
  hasIn: false, hasOut: false, rowStatus: null, leave: null,
  isHoliday: false, isWeeklyOff: false, isToday: false, isFuture: false, shiftNotStarted: false,
};

describe('classifyDay', () => {
  it('both punches is present', () => {
    expect(classifyDay({ ...base, hasIn: true, hasOut: true }).category).toBe('PRESENT');
  });
  it('only the in-punch today is present (still at work), on a past day a mispunch', () => {
    expect(classifyDay({ ...base, hasIn: true, isToday: true }).category).toBe('PRESENT');
    expect(classifyDay({ ...base, hasIn: true }).category).toBe('MISPUNCH');
    expect(classifyDay({ ...base, hasOut: true, isToday: true }).category).toBe('MISPUNCH');
  });
  it('approved full-day leave wins; half-day with punches is present', () => {
    expect(classifyDay({ ...base, leave: { name: 'Casual Leave', isHalfDay: false } })).toEqual({ category: 'LEAVE', label: 'Casual Leave' });
    expect(classifyDay({ ...base, hasIn: true, hasOut: true, leave: { name: 'CL', isHalfDay: true } }).category).toBe('PRESENT');
    expect(classifyDay({ ...base, leave: { name: 'CL', isHalfDay: true } }).category).toBe('LEAVE');
  });
  it('no punch: holiday, weekly off, not started, else absent', () => {
    expect(classifyDay({ ...base, isHoliday: true }).category).toBe('HOLIDAY');
    expect(classifyDay({ ...base, isWeeklyOff: true }).category).toBe('WEEKLY_OFF');
    expect(classifyDay({ ...base, isToday: true, shiftNotStarted: true }).category).toBe('NOT_STARTED');
    expect(classifyDay({ ...base, shiftNotStarted: true }).category).toBe('ABSENT');
    expect(classifyDay(base).category).toBe('ABSENT');
  });
  it('on duty counts as present; a future day is blank', () => {
    expect(classifyDay({ ...base, rowStatus: 'OnDuty' }).category).toBe('PRESENT');
    expect(classifyDay({ ...base, isFuture: true }).category).toBe('FUTURE');
  });
});

describe('isDue', () => {
  it('fires from the set time up to three hours later', () => {
    expect(isDue('21:15', 21 * 60 + 14)).toBe(false);
    expect(isDue('21:15', 21 * 60 + 15)).toBe(true);
    expect(isDue('10:30', 13 * 60 + 30)).toBe(true);
    expect(isDue('10:30', 13 * 60 + 31)).toBe(false);
    expect(isDue('bad', 600)).toBe(false);
  });
});

describe('reportWindow', () => {
  const s = { ...SCHEDULE_DEFAULTS, companyId: 1 } as Schedule;
  const d = (iso: string) => new Date(`${iso}T00:00:00Z`);
  const iso = (x: Date) => x.toISOString().slice(0, 10);

  it('daily: today or yesterday', () => {
    expect(iso(reportWindow('HR_DAILY', s, d('2026-11-11')).from)).toBe('2026-11-11');
    expect(iso(reportWindow('EMP_DAILY', { ...s, employeeDailyFor: 'YESTERDAY' }, d('2026-11-11')).to)).toBe('2026-11-10');
  });
  it('weekly on Saturday (Mon–Sun week) covers the week in progress', () => {
    const w = reportWindow('WEEKLY', s, d('2026-11-14')); // Saturday
    expect([iso(w.from), iso(w.to)]).toEqual(['2026-11-09', '2026-11-15']);
  });
  it('weekly on Monday (Mon–Sun week) covers the week just ended', () => {
    const w = reportWindow('WEEKLY', s, d('2026-11-16')); // Monday
    expect([iso(w.from), iso(w.to)]).toEqual(['2026-11-09', '2026-11-15']);
  });
  it('weekly with a Sun–Sat week sent on Saturday', () => {
    const w = reportWindow('WEEKLY', { ...s, weekStartDay: 0 }, d('2026-11-14'));
    expect([iso(w.from), iso(w.to)]).toEqual(['2026-11-08', '2026-11-14']);
  });
});

describe('fmtMinutes', () => {
  it('formats', () => {
    expect(fmtMinutes(0)).toBe('0m');
    expect(fmtMinutes(47)).toBe('47m');
    expect(fmtMinutes(125)).toBe('2h 05m');
  });
});
