import { describe, expect, it } from 'vitest';
import { computeLomMinutes, graceFor, lateAfterGrace, lateChargedAfterStayBack, lateShownMinutes, permissionOverlapWithLate } from './attendanceCalc';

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

describe('partial make-up (agreed 2026-11-12)', () => {
  const shift = { startTime: '09:30', endTime: '18:30', graceMinutes: 10 };
  it('E120 06 Nov: in 11:10, out 19:30 → late 90 after grace, stayed 60, LOM 30', () => {
    expect(lateChargedAfterStayBack(100, 10, 500, 540)).toBe(30);
    expect(computeLomMinutes(100, 0, shift, null, 0, 500)).toBe(30);
  });
  it('stayed back enough → LOM 0; left on time → full late', () => {
    expect(computeLomMinutes(17, 0, shift, null, 0, 542)).toBe(0); // 02 Nov
    expect(computeLomMinutes(100, 0, shift, null, 0, 440)).toBe(90); // out 18:30
  });
  it('no credit when the employee also left early', () => {
    expect(computeLomMinutes(100, 20, shift, null, 0, 420)).toBe(110);
  });
});

describe('late-in after approved permission', () => {
  const start = 9 * 60 + 30; // 09:30 shift start
  const morning = [{ from: 9 * 60 + 30, to: 10 * 60 }]; // 09:30–10:00
  it('morning permission 09:30–10:00 covers the late window, with no grace on top (2026-11-29)', () => {
    expect(lateShownMinutes(8, 10, start, morning)).toBe(0); // in 09:38 — covered by the permission
    expect(lateShownMinutes(30, 10, start, morning)).toBe(0); // in 10:00
    expect(lateShownMinutes(35, 10, start, morning)).toBe(5); // in 10:05 — no grace after the permission
    expect(lateShownMinutes(40, 10, start, morning)).toBe(10); // in 10:10
    expect(lateShownMinutes(45, 10, start, morning)).toBe(15); // in 10:15
    expect(lateShownMinutes(70, 10, start, morning)).toBe(40); // in 10:40
  });
  it('no permission: grace as before', () => {
    expect(lateShownMinutes(8, 10, start, [])).toBe(0);
    expect(lateShownMinutes(35, 10, start, [])).toBe(25);
  });
  it('evening permission does not hide morning lateness', () => {
    expect(lateShownMinutes(30, 10, start, [{ from: 17 * 60 + 30, to: 18 * 60 + 30 }])).toBe(20);
  });
  it('only the overlap counts; no shift start → grace only', () => {
    expect(permissionOverlapWithLate(start, 20, [{ from: 9 * 60 + 40, to: 10 * 60 + 30 }])).toBe(10);
    expect(lateShownMinutes(30, 10, null, morning)).toBe(20);
  });
});
