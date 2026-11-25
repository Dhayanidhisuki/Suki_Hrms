import { describe, expect, it } from 'vitest';
import { makeCycleRule, salaryCycle } from '../salaryCycle';
import { dayRate, grossOf, paidShare, revisionOn, salaryRangeTitle } from './perDaySalary';

const day = (status: string | null, over: Partial<Parameters<typeof paidShare>[0]> = {}) => ({ status, leavePaid: null, weeklyOff: false, holiday: false, hasAttendance: true, ...over });
const d = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

describe('paidShare', () => {
  it('counts days as payroll does', () => {
    for (const s of ['Present', 'OnDuty', 'Leave', 'Permission']) expect(paidShare(day(s), 'monthly').share).toBe(1);
    for (const s of ['Absent', 'LOP', 'MissingPunch']) expect(paidShare(day(s), 'monthly').share).toBe(0);
    expect(paidShare(day('HalfDay'), 'monthly').share).toBe(0.5);
    expect(paidShare(day('HalfDay', { leavePaid: true }), 'monthly').share).toBe(1);
    expect(paidShare(day('HalfDay', { leavePaid: false }), 'monthly').share).toBe(0.5);
  });

  it('weekly off and holiday: paid, except for daily-wage staff', () => {
    expect(paidShare(day('WeeklyOff'), 'monthly').share).toBe(1);
    expect(paidShare(day('Holiday'), 'daily').share).toBe(0);
    expect(paidShare(day(null, { weeklyOff: true }), 'monthly').share).toBe(1);
    expect(paidShare(day(null, { holiday: true }), 'daily').share).toBe(0);
    expect(paidShare(day('Present', { weeklyOff: true }), 'daily').share).toBe(1);
  });

  it('off days are not paid in a cycle with no attendance at all', () => {
    expect(paidShare(day(null, { weeklyOff: true, hasAttendance: false }), 'monthly').share).toBe(0);
    expect(paidShare(day(null, { holiday: true, hasAttendance: false }), 'monthly').share).toBe(0);
    expect(paidShare(day('WeeklyOff'), 'monthly').share).toBe(1);
  });

  it('today is in progress until the punch-out is in', () => {
    for (const s of [null, 'MissingPunch']) expect(paidShare(day(s, { today: true }), 'monthly')).toEqual({ share: 0, kind: 'progress' });
    expect(paidShare(day('Present', { today: true }), 'monthly').share).toBe(1);
    expect(paidShare(day('Absent', { today: true }), 'monthly').kind).toBe('unpaid');
    expect(paidShare(day(null, { today: true, weeklyOff: true }), 'monthly').kind).toBe('off');
    expect(paidShare(day('MissingPunch'), 'monthly').kind).toBe('unpaid');
  });

  it('a working day with no record is not counted', () => {
    expect(paidShare(day(null), 'monthly')).toEqual({ share: 0, kind: 'none' });
  });
});

describe('dayRate', () => {
  const rule = makeCycleRule(25, '2026-10-26');

  it('divides a monthly salary by its cycle’s days', () => {
    expect(dayRate(31000, 'monthly', salaryCycle(2026, 11, rule).divisor)).toBe(1000);
    expect(dayRate(31000, 'monthly', salaryCycle(2026, 12, rule).divisor)).toBeCloseTo(1033.33, 2);
    expect(dayRate(30000, 'monthly', salaryCycle(2026, 11, null).days)).toBe(1000);
  });

  it('a month cut short by the change-over still divides by the calendar month', () => {
    expect(dayRate(30000, 'monthly', salaryCycle(2026, 11, makeCycleRule(25, '2026-11-01')).divisor)).toBe(1000);
  });

  it('20-30 Nov on a 26-25 cycle uses both cycles’ rates', () => {
    const total = 6 * dayRate(31000, 'monthly', 31) + 5 * dayRate(31000, 'monthly', 30);
    expect(total).toBeCloseTo(11166.67, 2);
  });

  it('daily and hourly wages do not divide', () => {
    expect(dayRate(600, 'daily', 31)).toBe(600);
    expect(dayRate(75, 'hourly', 31)).toBe(600);
  });
});

describe('grossOf and revisionOn', () => {
  it('leaves out deductions, CTC-only and non-payroll components', () => {
    expect(
      grossOf([
        { amount: 10000, type: 'earning', includeInGross: true, grossTier: 'FIXED' },
        { amount: 5000, type: 'earning', includeInGross: true, grossTier: null },
        { amount: 900, type: 'earning', includeInGross: false, grossTier: null },
        { amount: 800, type: 'earning', includeInGross: true, grossTier: 'NON_PAYROLL' },
        { amount: 700, type: 'deduction', includeInGross: true, grossTier: null },
      ])
    ).toBe(15000);
  });

  it('picks the salary in force on the date', () => {
    const revs = [
      { id: 1, effectiveFrom: d('2026-04-01'), effectiveTo: d('2026-11-14') },
      { id: 2, effectiveFrom: d('2026-11-15'), effectiveTo: null },
    ];
    expect(revisionOn(revs, d('2026-11-14'))?.id).toBe(1);
    expect(revisionOn(revs, d('2026-11-15'))?.id).toBe(2);
    expect(revisionOn(revs, d('2026-03-31'))).toBeNull();
  });
});

describe('salaryRangeTitle', () => {
  const today = '2026-11-24';
  const named = [
    { label: 'Today', from: today, to: today },
    { label: 'This week', from: '2026-11-23', to: today },
    { label: 'This cycle', from: '2026-10-26', to: '2026-11-25' },
    { label: 'Last cycle', from: '2026-09-26', to: '2026-10-25' },
  ];
  const title = (from: string, to: string) => salaryRangeTitle(from, to, named, today);

  it('follows the dates picked', () => {
    expect(title(today, today)).toBe('Salary · Today');
    expect(title('2026-11-23', today)).toBe('Salary · This week');
    expect(title('2026-11-10', '2026-11-16')).toBe('Salary · 7 days');
    expect(title('2026-11-20', '2026-11-20')).toBe('Salary · 20 Nov 2026');
    expect(title('2026-09-26', '2026-10-25')).toBe('Salary · Last cycle');
  });

  it('names the running cycle to its last day or to today', () => {
    expect(title('2026-10-26', '2026-11-25')).toBe('Salary · This cycle');
    expect(title('2026-10-26', today)).toBe('Salary · This cycle');
  });
});
