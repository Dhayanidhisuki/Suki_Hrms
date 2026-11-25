import { describe, expect, it } from 'vitest';
import { formatHours, parseHours, shareMinutes } from './lomMonth';

describe('shareMinutes', () => {
  it('shares in proportion and adds up exactly', () => {
    expect(shareMinutes(60, [30, 60, 30])).toEqual([15, 30, 15]);
    for (const total of [1, 7, 50, 99, 130]) {
      const out = shareMinutes(total, [13, 47, 1, 70]);
      expect(out.reduce((s, m) => s + m, 0)).toBe(Math.min(total, 131));
      out.forEach((m, i) => expect(m).toBeLessThanOrEqual([13, 47, 1, 70][i]));
    }
  });

  it('gives the full figure back when the whole total is approved', () => {
    expect(shareMinutes(120, [60, 60])).toEqual([60, 60]);
  });

  it('never charges more than the days hold, and 0 charges nothing', () => {
    expect(shareMinutes(500, [60, 60])).toEqual([60, 60]);
    expect(shareMinutes(0, [60, 60])).toEqual([0, 0]);
    expect(shareMinutes(10, [])).toEqual([]);
  });
});

describe('hours text', () => {
  it('reads hours and minutes', () => {
    expect(parseHours('5:30')).toBe(330);
    expect(parseHours('5')).toBe(300);
    expect(parseHours(' 0:05 ')).toBe(5);
    expect(parseHours('5.5')).toBeNull();
    expect(parseHours('5:75')).toBeNull();
    expect(parseHours('')).toBeNull();
  });

  it('round-trips', () => {
    expect(formatHours(330)).toBe('5:30');
    expect(parseHours(formatHours(1234))).toBe(1234);
  });
});
