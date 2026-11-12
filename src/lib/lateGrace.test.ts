import { describe, expect, it } from 'vitest';
import { graceFor, lateAfterGrace } from './attendanceCalc';

describe('late-in after grace', () => {
  it('takes the shift grace off the raw late minutes', () => {
    // 09:44 on a 09:30 shift = 14 raw; 10 min grace → 4
    expect(lateAfterGrace(14, 10)).toBe(4);
  });
  it('within grace is not late', () => {
    expect(lateAfterGrace(8, 10)).toBe(0);
    expect(lateAfterGrace(10, 10)).toBe(0);
  });
  it('no grace leaves the raw minutes; missing values are 0', () => {
    expect(lateAfterGrace(14, 0)).toBe(14);
    expect(lateAfterGrace(null, 10)).toBe(0);
  });
  it('grace follows the LOM rule: shift grace, else company grace, else 0', () => {
    expect(graceFor({ graceMinutes: 10 }, { graceMinutesExempt: 15 })).toBe(10);
    expect(graceFor({ graceMinutes: 0 }, { graceMinutesExempt: 15 })).toBe(0);
    expect(graceFor(null, { graceMinutesExempt: 15 })).toBe(15);
    expect(graceFor(null, null)).toBe(0);
  });
});
