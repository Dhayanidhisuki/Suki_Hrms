import { describe, expect, it } from 'vitest';
import { cycleDates, cycleLabel, cycleMonthOf, cyclesBetween, makeCycleRule, oneMonthEnd, ruleFromDates, salaryCycle, sameCycle, startDateAllowed } from './salaryCycle';

const d = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const iso = (x: Date) => x.toISOString().slice(0, 10);
/** A cut-off in force long before the dates tested. */
const on = (cutoff: number | null) => makeCycleRule(cutoff, '2020-01-01');
const span = (y: number, m: number, c: number | null) => {
  const s = salaryCycle(y, m, on(c));
  return [iso(s.start), iso(s.end), s.days];
};

describe('salaryCycle', () => {
  it('blank = calendar month', () => {
    expect(span(2026, 11, null)).toEqual(['2026-11-01', '2026-11-30', 30]);
    expect(span(2027, 2, null)).toEqual(['2027-02-01', '2027-02-28', 28]);
  });

  it('25 = 26th of the previous month to the 25th', () => {
    expect(span(2026, 11, 25)).toEqual(['2026-10-26', '2026-11-25', 31]);
    expect(span(2026, 12, 25)).toEqual(['2026-11-26', '2026-12-25', 30]);
    expect(span(2027, 1, 25)).toEqual(['2026-12-26', '2027-01-25', 31]);
    expect(span(2027, 3, 25)).toEqual(['2027-02-26', '2027-03-25', 28]);
  });

  it('29-31 stop at a short month’s last day', () => {
    expect(span(2027, 2, 29)).toEqual(['2027-01-30', '2027-02-28', 30]);
    expect(span(2027, 3, 29)).toEqual(['2027-03-01', '2027-03-29', 29]);
    expect(span(2026, 11, 31)).toEqual(['2026-11-01', '2026-11-30', 30]);
  });

  it('ignores an impossible value', () => {
    expect(span(2026, 11, 0)).toEqual(['2026-11-01', '2026-11-30', 30]);
    expect(span(2026, 11, 99)).toEqual(['2026-11-01', '2026-11-30', 30]);
  });

  it.each([null, 1, 5, 25, 28, 29, 30, 31])('cut-off %s: every date of two years is in exactly the cycle it maps to', (c) => {
    for (let t = d('2027-01-01'); t < d('2029-01-01'); t = new Date(t.getTime() + 86_400_000)) {
      const { year, month } = cycleMonthOf(t, on(c));
      const s = salaryCycle(year, month, on(c));
      expect(t >= s.start && t < s.endExclusive, `${iso(t)} cut-off ${c}`).toBe(true);
      const next = salaryCycle(month === 12 ? year + 1 : year, month === 12 ? 1 : month + 1, on(c));
      expect(next.start.getTime()).toBe(s.endExclusive.getTime());
    }
  });
});

describe('helpers', () => {
  it('names the month a date is paid in', () => {
    expect(cycleMonthOf(d('2026-11-25'), on(25))).toEqual({ year: 2026, month: 11 });
    expect(cycleMonthOf(d('2026-11-26'), on(25))).toEqual({ year: 2026, month: 12 });
    expect(cycleMonthOf(d('2026-12-26'), on(25))).toEqual({ year: 2027, month: 1 });
    expect(cycleMonthOf(d('2026-11-26'), null)).toEqual({ year: 2026, month: 11 });
  });

  it('lists every cycle a range touches', () => {
    expect(cyclesBetween(d('2026-11-20'), d('2026-11-30'), on(25)).map((c) => c.month)).toEqual([11, 12]);
    expect(cyclesBetween(d('2026-11-20'), d('2026-11-30'), null).map((c) => c.month)).toEqual([11]);
    expect(cyclesBetween(d('2026-10-30'), d('2027-01-02'), on(25)).map((c) => c.month)).toEqual([11, 12, 1]);
  });

  it('lists dates and labels', () => {
    const c = salaryCycle(2026, 11, on(25));
    const dates = cycleDates(c);
    expect([dates.length, dates[0], dates[5], dates[6], dates[30]]).toEqual([31, '2026-10-26', '2026-10-31', '2026-11-01', '2026-11-25']);
    expect(cycleLabel(c)).toBe('26 Oct – 25 Nov 2026');
    expect(cycleLabel(salaryCycle(2027, 1, on(25)))).toBe('26 Dec 2026 – 25 Jan 2027');
  });
});

describe('a cycle picked as two dates', () => {
  it('gives the rule, and the same two dates back', () => {
    for (const [from, to, cutoff] of [
      ['2026-10-26', '2026-11-25', 25], ['2026-11-01', '2026-11-25', 25], ['2027-01-31', '2027-02-28', 30], ['2027-03-01', '2027-03-29', 29], ['2026-12-26', '2027-01-25', 25], ['2026-11-02', '2026-12-01', 1],
    ] as const) {
      const r = ruleFromDates(from, to);
      expect(r, from).toEqual({ rule: { cutoffDay: cutoff, from } });
      const c = cyclesBetween(d(from), d(from), (r as { rule: ReturnType<typeof makeCycleRule> }).rule)[0];
      expect([iso(c.start), iso(c.end)]).toEqual([from, to]);
    }
  });

  it('blank or a whole calendar month is the calendar month', () => {
    expect(ruleFromDates('', '')).toEqual({ rule: null });
    expect(ruleFromDates('2026-11-01', '2026-11-30')).toEqual({ rule: null });
    expect(ruleFromDates('2027-02-01', '2027-02-28')).toEqual({ rule: null });
  });

  it('says what is wrong', () => {
    const err = (a: string, b: string) => (ruleFromDates(a, b) as { error?: string }).error;
    expect(err('2026-10-26', '')).toBe('Choose both dates');
    expect(err('2026-11-25', '2026-10-26')).toBe('The to date must be after the from date');
    expect(err('2026-10-26', '2026-11-28')).toBe('A cycle is one month: from 26 Oct 2026 it ends on 25 Nov 2026');
    expect(err('2026-11-01', '2026-12-25')).toBe('A cycle that starts on the 1st must end in the same month');
    expect(err('2026-11-10', '2026-11-25')).toBe('A cycle is one month: from 10 Nov 2026 it ends on 9 Dec 2026');
  });

  it('fills the to date', () => {
    expect(['2026-10-26', '2026-11-01', '2027-01-31', '2026-12-26', ''].map(oneMonthEnd)).toEqual(['2026-11-25', '2026-11-30', '2027-02-28', '2027-01-25', '']);
    for (const from of ['2026-10-26', '2027-01-31', '2027-01-30', '2027-01-29', '2026-02-02']) expect(ruleFromDates(from, oneMonthEnd(from)), from).toHaveProperty('rule.from', from);
  });
});

describe('cycle starts from', () => {
  const full = makeCycleRule(25, '2026-10-26');
  const short = makeCycleRule(25, '2026-11-01');
  const all = (rule: ReturnType<typeof makeCycleRule>, y: number, m: number) => {
    const c = salaryCycle(y, m, rule);
    return [iso(c.start), iso(c.end), c.days, c.divisor];
  };

  it('a cut-off without a start date does nothing', () => {
    expect(makeCycleRule(25, null)).toBeNull();
    expect(makeCycleRule(null, '2026-11-01')).toBeNull();
  });

  it('from the day after a cut-off: the calendar month before is cut short', () => {
    expect(all(full, 2026, 9)).toEqual(['2026-09-01', '2026-09-30', 30, 30]);
    expect(all(full, 2026, 10)).toEqual(['2026-10-01', '2026-10-25', 25, 31]);
    expect(all(full, 2026, 11)).toEqual(['2026-10-26', '2026-11-25', 31, 31]);
  });

  it('from the 1st: the first cycle is cut short', () => {
    expect(all(short, 2026, 10)).toEqual(['2026-10-01', '2026-10-31', 31, 31]);
    expect(all(short, 2026, 11)).toEqual(['2026-11-01', '2026-11-25', 25, 30]);
    expect(all(short, 2026, 12)).toEqual(['2026-11-26', '2026-12-25', 30, 30]);
  });

  it('allows only the 1st or the day after a cut-off', () => {
    expect(['2026-10-26', '2026-11-01', '2026-11-26'].map((x) => startDateAllowed(25, x))).toEqual([true, true, true]);
    expect(['2026-10-25', '2026-11-10', '2026-11-31', 'x'].map((x) => startDateAllowed(25, x))).toEqual([false, false, false, false]);
    expect(makeCycleRule(25, '2026-11-10')).toBeNull();
    expect(startDateAllowed(30, '2027-01-31')).toBe(true);
    expect(startDateAllowed(29, '2027-03-01')).toBe(true);
  });

  it.each([
    [25, '2027-10-26'], [25, '2027-11-01'], [1, '2027-05-02'], [1, '2027-05-01'], [30, '2027-01-31'], [29, '2027-03-01'], [31, '2027-03-01'], [25, '2027-12-26'], [25, '2028-01-01'],
  ])('cut-off %s from %s: every date is in exactly one cycle', (cutoff, from) => {
    const rule = makeCycleRule(cutoff, from);
    expect(rule).not.toBeNull();
    for (let t = d('2026-12-01'); t < d('2028-06-01'); t = new Date(t.getTime() + 86_400_000)) {
      const { year, month } = cycleMonthOf(t, rule);
      const s = salaryCycle(year, month, rule);
      expect(t >= s.start && t < s.endExclusive, iso(t)).toBe(true);
      const next = salaryCycle(month === 12 ? year + 1 : year, month === 12 ? 1 : month + 1, rule);
      expect(next.start.getTime(), iso(t)).toBe(s.endExclusive.getTime());
    }
  });

  it('sameCycle: a later start leaves locked months alone', () => {
    expect(sameCycle(2026, 10, null, short)).toBe(true);
    expect(sameCycle(2026, 10, null, full)).toBe(false);
    expect(sameCycle(2026, 11, null, short)).toBe(false);
  });
});
