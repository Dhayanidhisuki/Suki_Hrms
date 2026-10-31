import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));

import { earliestIn } from '@/lib/attendancePunch';

const t = (h: number, m = 0) => new Date(Date.UTC(2026, 9, 30, h, m));

describe('earliestIn', () => {
  it('picks the earliest check-in across biometric, app and web', () => {
    const r = earliestIn([
      { source: 'hrms', inTime: t(9, 40) },
      { source: 'biometric', inTime: t(9, 5) },
      { source: 'app', inTime: t(9, 20) },
    ]);
    expect(r).toEqual({ inTime: t(9, 5), source: 'biometric' });
  });
  it('ignores sources with no check-in (a web row that only has an out time)', () => {
    expect(earliestIn([{ source: 'hrms', inTime: null }, { source: 'app', inTime: t(8, 55) }])).toEqual({ inTime: t(8, 55), source: 'app' });
  });
  it('is null when nobody has checked in', () => {
    expect(earliestIn([])).toBeNull();
    expect(earliestIn([{ source: 'biometric', inTime: null }])).toBeNull();
  });
});
