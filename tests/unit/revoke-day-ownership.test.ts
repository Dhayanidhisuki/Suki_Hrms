import { describe, expect, it } from 'vitest';
import { approvalRemarkPrefix, calendarMonthsOf, dayOwnedBy, revokedDayRemark } from '@/lib/revokeDayOwnership';

describe('approvalRemarkPrefix', () => {
  it('matches what each approve route writes', () => {
    expect(approvalRemarkPrefix('mispunch', 7)).toBe('Mispunch correction #7:');
    expect(approvalRemarkPrefix('wfh', 7)).toBe('Work From Home request #7:');
    expect(approvalRemarkPrefix('onDuty', 7)).toBe('On-Duty request #7:');
  });
});

describe('dayOwnedBy', () => {
  it('owns a day stamped by the same request', () => {
    expect(dayOwnedBy({ remarks: 'Work From Home request #12: client call' }, 'wfh', 12)).toBe(true);
    expect(dayOwnedBy({ remarks: 'Mispunch correction #5: forgot to punch out' }, 'mispunch', 5)).toBe(true);
    expect(dayOwnedBy({ remarks: 'On-Duty request #9: site install' }, 'onDuty', 9)).toBe(true);
  });

  it('does not own a day of another request whose id starts the same', () => {
    expect(dayOwnedBy({ remarks: 'Work From Home request #123: x' }, 'wfh', 12)).toBe(false);
    expect(dayOwnedBy({ remarks: 'Mispunch correction #51: x' }, 'mispunch', 5)).toBe(false);
  });

  it('does not own a day of another kind, a rewritten day, or a missing row', () => {
    expect(dayOwnedBy({ remarks: 'On-Duty request #12: x' }, 'wfh', 12)).toBe(false);
    expect(dayOwnedBy({ remarks: 'Manual edit by HR' }, 'mispunch', 12)).toBe(false);
    expect(dayOwnedBy({ remarks: null }, 'wfh', 12)).toBe(false);
    expect(dayOwnedBy(null, 'wfh', 12)).toBe(false);
    expect(dayOwnedBy(undefined, 'onDuty', 12)).toBe(false);
  });
});

describe('revokedDayRemark', () => {
  it('names the request and the reason', () => {
    expect(revokedDayRemark('Work From Home request', 4, 'approved by mistake')).toBe('Work From Home request #4 revoked by Admin: approved by mistake');
  });

  it('is never longer than the 500-character remarks column', () => {
    expect(revokedDayRemark('On-Duty request', 4, 'x'.repeat(600))).toHaveLength(500);
  });

  it('is not mistaken for the approval stamp', () => {
    const remark = revokedDayRemark('Mispunch correction', 8, 'wrong times');
    expect(dayOwnedBy({ remarks: remark }, 'mispunch', 8)).toBe(false);
  });
});

describe('calendarMonthsOf', () => {
  it('lists each calendar month once, in first-seen order', () => {
    const dates = ['2026-10-30', '2026-10-31', '2026-11-01', '2026-11-02'].map((d) => new Date(`${d}T00:00:00.000Z`));
    expect(calendarMonthsOf(dates)).toEqual([
      { year: 2026, month: 10 },
      { year: 2026, month: 11 },
    ]);
  });

  it('crosses a year boundary', () => {
    const dates = [new Date('2026-12-31T00:00:00.000Z'), new Date('2027-01-01T00:00:00.000Z')];
    expect(calendarMonthsOf(dates)).toEqual([
      { year: 2026, month: 12 },
      { year: 2027, month: 1 },
    ]);
  });

  it('is empty for no dates', () => {
    expect(calendarMonthsOf([])).toEqual([]);
  });
});
