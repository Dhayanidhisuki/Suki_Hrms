import { describe, it, expect, vi } from 'vitest';

// The approver's "Split by day" may halve a working day (2026-12-04): the day
// line carries half: 'FIRST' | 'SECOND' on a WORK day.
vi.mock('@/lib/prisma', () => ({ prisma: {} }));

import { parseDayTypes } from '@/lib/leave/dayTypes';

describe('parseDayTypes — half days', () => {
  it('keeps the half on a working day', () => {
    expect(parseDayTypes([{ date: '2026-12-07', kind: 'WORK', leaveMasterId: 1, half: 'SECOND' }])).toEqual([
      { date: '2026-12-07', kind: 'WORK', leaveMasterId: 1, half: 'SECOND' },
    ]);
  });

  it('a full day has no half (null and absent are the same)', () => {
    expect(parseDayTypes([{ date: '2026-12-07', kind: 'WORK', leaveMasterId: 1, half: null }])).toEqual([{ date: '2026-12-07', kind: 'WORK', leaveMasterId: 1 }]);
  });

  it('refuses a half on an off day, or an unknown half', () => {
    expect(parseDayTypes([{ date: '2026-12-06', kind: 'WEEKLY_OFF', leaveMasterId: null, half: 'FIRST' }])).toBeNull();
    expect(parseDayTypes([{ date: '2026-12-07', kind: 'WORK', leaveMasterId: 1, half: 'MORNING' }])).toBeNull();
  });
});
