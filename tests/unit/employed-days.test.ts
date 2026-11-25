import { describe, expect, it } from 'vitest';
import { blankDates, dayBefore, employmentSpan, istDay, unpaidOutsideDays, type DayRow } from '@/lib/employedDays';
import { cycleDates, salaryCycle } from '@/lib/salaryCycle';

const oct = cycleDates(salaryCycle(2026, 10, null));
const D = (day: number) => new Date(Date.UTC(2026, 9, day));
const row = (day: number, status: string, punched = false): DayRow => ({ date: D(day), status, inTime: punched ? D(day) : null, outTime: punched ? D(day) : null });

describe('days outside employment', () => {
  it('October, left on the 23rd: 24-31 are not paid (E099: 31 - 8 - 2 missing punches = 21)', () => {
    const rows = Array.from({ length: 23 }, (_, i) => row(i + 1, 'Present', true));
    const outside = unpaidOutsideDays(oct, employmentSpan({ exitDate: D(23) }, rows), rows);
    expect(outside).toBe(8);
    expect(31 - outside - 2).toBe(21);
  });

  it('joined on the 5th: 1-4 are not paid, the 5th is', () => {
    expect(unpaidOutsideDays(oct, employmentSpan({ joinDate: D(5) }, []), [])).toBe(4);
  });

  it('joins next month: nothing is paid', () => {
    expect(unpaidOutsideDays(oct, employmentSpan({ joinDate: new Date('2026-11-24T00:00:00Z') }, []), [])).toBe(31);
  });

  it('no dates: every day is employed', () => {
    expect(unpaidOutsideDays(oct, employmentSpan({}, []), [])).toBe(0);
  });

  it('does not take LOP / absent rows off twice; weekly off and holiday rows come off', () => {
    const rows = [row(24, 'LOP'), row(25, 'WeeklyOff'), row(26, 'Absent'), row(27, 'Holiday')];
    // 24 and 26 are already counted as LOP / absent: 25, 27, 28-31 remain.
    expect(unpaidOutsideDays(oct, employmentSpan({ exitDate: D(23) }, rows), rows)).toBe(6);
  });

  it('keeps a day worked before the joining date', () => {
    const rows = [row(3, 'Present', true)];
    expect(unpaidOutsideDays(oct, employmentSpan({ joinDate: D(5) }, rows), rows)).toBe(3);
  });

  it('ignores an exit date when the employee rejoined or punched after it', () => {
    expect(employmentSpan({ joinDate: D(10), exitDate: D(5) }, []).to).toBeNull();
    expect(employmentSpan({ exitDate: D(23) }, [row(28, 'Present', true)]).to).toBeNull();
    expect(employmentSpan({ exitDate: D(23) }, [row(28, 'LOP')]).to).toBe('2026-10-23');
  });

  it('reads IST midnight and UTC midnight as the same day', () => {
    expect(istDay(new Date('2026-10-22T18:30:00Z'))).toBe('2026-10-23');
    expect(istDay(D(23))).toBe('2026-10-23');
  });

  it('works on a 26-25 cycle', () => {
    const nov = cycleDates(salaryCycle(2026, 11, { cutoffDay: 25, from: '2025-01-26' }));
    expect(unpaidOutsideDays(nov, employmentSpan({ joinDate: new Date('2026-11-02T00:00:00Z') }, []), [])).toBe(7);
  });
});

describe('blank days', () => {
  it('lists employed days with no row, up to the last day that is over', () => {
    const rows = [row(1, 'Present', true), row(2, 'Leave')];
    const span = employmentSpan({ exitDate: D(6) }, rows);
    expect(blankDates(oct, span, rows, '2026-10-31')).toEqual(['2026-10-03', '2026-10-04', '2026-10-05', '2026-10-06']);
    expect(blankDates(oct, span, rows, '2026-10-04')).toEqual(['2026-10-03', '2026-10-04']);
  });

  it('a month frozen on the 24th leaves the 24th onwards alone', () => {
    expect(dayBefore(new Date('2026-10-24T06:00:00Z'))).toBe('2026-10-23');
    expect(dayBefore(new Date('2026-10-23T19:00:00Z'))).toBe('2026-10-23'); // already the 24th in India
  });
});
