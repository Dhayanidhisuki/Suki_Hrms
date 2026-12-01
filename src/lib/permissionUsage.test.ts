import { describe, expect, it, vi } from 'vitest';

vi.mock('@prisma/client', () => ({}));
import { computePermissionUsage, effectivePermissionHours } from './permissionUsage';

// Shift 09:30–18:30, grace 10.
const base = { shiftStart: 570, shiftEnd: 1110, graceMinutes: 10, hasIn: true, hasOut: true, lateMinutes: 0, earlyOutMinutes: 0 };
const morning = { id: 1, from: 570, to: 600, appliedMinutes: 30 }; // 09:30–10:00
const evening = { id: 2, from: 1050, to: 1110, appliedMinutes: 60 }; // 17:30–18:30

describe('permission actually used (option B, partial return)', () => {
  it('morning 09:30–10:00', () => {
    expect(computePermissionUsage({ ...base, lateMinutes: 0, windows: [morning] }).get(1)).toBe(0); // on time → 30 back
    // No grace on a permission day (2026-11-29): the late minutes are used as they are.
    expect(computePermissionUsage({ ...base, lateMinutes: 30, windows: [morning] }).get(1)).toBe(30); // in 10:00 → 0 back
    expect(computePermissionUsage({ ...base, lateMinutes: 20, windows: [morning] }).get(1)).toBe(20); // in 09:50 → 10 back
    expect(computePermissionUsage({ ...base, lateMinutes: 45, windows: [morning] }).get(1)).toBe(30); // in 10:15 → all used
    expect(computePermissionUsage({ ...base, lateMinutes: 5, windows: [morning] }).get(1)).toBe(5); // in 09:35 → 25 back
  });
  it('evening 17:30–18:30 settles only once the out-punch exists', () => {
    expect(computePermissionUsage({ ...base, earlyOutMinutes: 30, windows: [evening] }).get(2)).toBe(30); // out 18:00
    expect(computePermissionUsage({ ...base, earlyOutMinutes: 0, windows: [evening] }).get(2)).toBe(0); // stayed to 18:30
    expect(computePermissionUsage({ ...base, hasOut: false, windows: [evening] }).get(2)).toBeNull();
  });
  it('mid-day permission counts in full; no in-punch settles nothing', () => {
    expect(computePermissionUsage({ ...base, windows: [{ id: 3, from: 780, to: 840, appliedMinutes: 60 }] }).get(3)).toBe(60);
    expect(computePermissionUsage({ ...base, hasIn: false, windows: [morning] }).size).toBe(0);
  });
  it('two morning requests share the lateness in time order', () => {
    const usage = computePermissionUsage({
      ...base,
      lateMinutes: 40, // in 10:10 → 40 late, no grace
      windows: [{ id: 1, from: 570, to: 590, appliedMinutes: 20 }, { id: 4, from: 575, to: 600, appliedMinutes: 25 }],
    });
    expect(usage.get(1)).toBe(20);
    expect(usage.get(4)).toBe(20);
  });
  it('balances always count the full applied hours (2026-12-01: nothing given back)', () => {
    expect(effectivePermissionHours({ hours: 0.5, usedHours: null })).toBe(0.5);
    expect(effectivePermissionHours({ hours: 0.5, usedHours: 0.33 })).toBe(0.5);
  });
});
