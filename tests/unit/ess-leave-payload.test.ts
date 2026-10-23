import { describe, expect, it } from 'vitest';
import { buildMyLeavePayload, workedDateFromReason } from '@/lib/essLeavePayload';
import { myLeaveApplicationSchema } from '@/lib/validations/workforce';

const noComp = { typeId: undefined, workedDate: '', leaveDate: '' };

describe('buildMyLeavePayload — Comp-Off', () => {
  // What the form actually holds after the calendar dialog: only the leave
  // type (and whatever the user typed); the hidden date fields are unset.
  const formValues = { leaveMasterId: '77', reason: 'typed by the user' };
  const comp = { typeId: 77, workedDate: '2026-10-11', leaveDate: '2026-10-26' };

  it('takes the dates from the calendar dialog, not the form values', () => {
    const p = buildMyLeavePayload(formValues, comp);
    expect(p).toEqual({
      leaveMasterId: '77',
      fromDate: '2026-10-26',
      toDate: '2026-10-26',
      isHalfDay: false,
      reason: 'Worked on 2026-10-11',
    });
  });

  it('produces a body the server schema accepts (was "Validation failed")', () => {
    expect(myLeaveApplicationSchema.safeParse(buildMyLeavePayload(formValues, comp)).success).toBe(true);
  });

  it('keeps the reason in the exact form the history and eligibility checks match', () => {
    expect(buildMyLeavePayload(formValues, comp).reason).toMatch(/^Worked on \d{4}-\d{2}-\d{2}$/);
  });

  it('refuses to submit before both calendar days are picked', () => {
    expect(() => buildMyLeavePayload(formValues, { ...comp, leaveDate: '' })).toThrow(/worked day/i);
    expect(() => buildMyLeavePayload(formValues, { ...comp, workedDate: '' })).toThrow(/worked day/i);
  });
});

describe('workedDateFromReason', () => {
  it('reads the worked day back out of a Comp-Off reason', () => {
    expect(workedDateFromReason('Worked on 2026-10-11')).toBe('2026-10-11');
  });

  it('returns null for anything else', () => {
    expect(workedDateFromReason('family function')).toBeNull();
    expect(workedDateFromReason('Worked on 2026-10-11 (extra)')).toBeNull();
    expect(workedDateFromReason(null)).toBeNull();
  });
});

describe('buildMyLeavePayload — other leave types', () => {
  it('sends the form dates and a typed reason', () => {
    const p = buildMyLeavePayload({ leaveMasterId: '5', fromDate: '2026-11-02', toDate: '2026-11-04', isHalfDay: false, reason: 'family' }, { typeId: 77, workedDate: '2026-10-11', leaveDate: '2026-10-26' });
    expect(p).toEqual({ leaveMasterId: '5', fromDate: '2026-11-02', toDate: '2026-11-04', isHalfDay: false, reason: 'family' });
  });

  it('a half day ends on its start date and an empty reason is null', () => {
    const p = buildMyLeavePayload({ leaveMasterId: '5', fromDate: '2026-11-02', toDate: '2026-11-09', isHalfDay: true, reason: '' }, noComp);
    expect(p.toDate).toBe('2026-11-02');
    expect(p.reason).toBeNull();
  });
});
