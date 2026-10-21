import { describe, it, expect } from 'vitest';
import { qualifiesForCompOff, type CompOffPolicyLite } from '@/lib/compOffCandidate';

const policy: CompOffPolicyLite = { isActive: true, minQualifyingHours: 8, qualifyingDayTypes: 'WEEKLY_OFF,HOLIDAY' };
const worked = (over: Partial<Parameters<typeof qualifiesForCompOff>[1]> = {}) => ({
  status: 'Present',
  workingMinutes: 547, // 9h 7m
  isWeeklyOffWorked: true,
  isHolidayWorked: false,
  ...over,
});

describe('qualifiesForCompOff', () => {
  it('qualifies a weekly-off day worked at least the policy minimum hours', () => {
    expect(qualifiesForCompOff(policy, worked())).toBe(true);
    expect(qualifiesForCompOff(policy, worked({ workingMinutes: 480 }))).toBe(true);
  });

  it('does not qualify a shorter day', () => {
    expect(qualifiesForCompOff(policy, worked({ workingMinutes: 479 }))).toBe(false);
  });

  it('needs the day to be a weekly off or holiday', () => {
    expect(qualifiesForCompOff(policy, worked({ isWeeklyOffWorked: false }))).toBe(false);
    expect(qualifiesForCompOff(policy, worked({ isWeeklyOffWorked: false, isHolidayWorked: true }))).toBe(true);
  });

  it('honours which day types the policy counts', () => {
    const holidayOnly = { ...policy, qualifyingDayTypes: 'HOLIDAY' };
    expect(qualifiesForCompOff(holidayOnly, worked())).toBe(false);
    expect(qualifiesForCompOff(holidayOnly, worked({ isWeeklyOffWorked: false, isHolidayWorked: true }))).toBe(true);
    const weeklyOnly = { ...policy, qualifyingDayTypes: ' weekly_off ' };
    expect(qualifiesForCompOff(weeklyOnly, worked())).toBe(true);
    expect(qualifiesForCompOff(weeklyOnly, worked({ isWeeklyOffWorked: false, isHolidayWorked: true }))).toBe(false);
  });

  it('never qualifies an absent or single-punch day', () => {
    expect(qualifiesForCompOff(policy, worked({ status: 'Absent' }))).toBe(false);
    expect(qualifiesForCompOff(policy, worked({ status: 'MissingPunch' }))).toBe(false);
  });

  it('an inactive policy switches comp-off off', () => {
    expect(qualifiesForCompOff({ ...policy, isActive: false }, worked())).toBe(false);
  });

  it('with no policy row uses the master defaults (4 hours, weekly off and holiday)', () => {
    expect(qualifiesForCompOff(null, worked({ workingMinutes: 240 }))).toBe(true);
    expect(qualifiesForCompOff(null, worked({ workingMinutes: 239 }))).toBe(false);
  });
});
