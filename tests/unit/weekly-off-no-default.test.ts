import { describe, it, expect, vi, beforeEach } from 'vitest';

// Department Weekly Off has no default (2026-11-26): only the picked days are off.
const jobInfos: { employeeId: number; departmentId: number | null }[] = [];
const configs: { departmentId: number; weekOffDay: number }[] = [];

vi.mock('@/lib/prisma', () => ({
  prisma: {
    jobInfo: { findMany: vi.fn(async () => jobInfos) },
    departmentWeeklyOff: { findMany: vi.fn(async () => configs) },
  },
}));

import { buildWeeklyOffResolver } from '@/lib/weeklyOff';

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
// 2026-11-29 is a Sunday, 2026-11-26 a Thursday.
const SUN = day('2026-11-29');
const THU = day('2026-11-26');

describe('weekly off — no Sunday default', () => {
  beforeEach(() => {
    jobInfos.length = 0;
    configs.length = 0;
  });

  it('a department with no day picked has no weekly off, Sunday included', async () => {
    jobInfos.push({ employeeId: 1, departmentId: 10 });
    const r = await buildWeeklyOffResolver(1, [1]);
    expect(r.isWeeklyOff(1, SUN)).toBe(false);
    expect(r.isWeeklyOff(1, THU)).toBe(false);
  });

  it('an employee with no department has no weekly off', async () => {
    jobInfos.push({ employeeId: 2, departmentId: null });
    configs.push({ departmentId: 10, weekOffDay: 0 });
    const r = await buildWeeklyOffResolver(1, [2]);
    expect(r.isWeeklyOff(2, SUN)).toBe(false);
  });

  it('only the picked day is off: Thursday picked, Sunday is a working day', async () => {
    jobInfos.push({ employeeId: 3, departmentId: 14 });
    configs.push({ departmentId: 14, weekOffDay: 4 });
    const r = await buildWeeklyOffResolver(1, [3]);
    expect(r.isWeeklyOff(3, THU)).toBe(true);
    expect(r.isWeeklyOff(3, SUN)).toBe(false);
  });

  it('Sunday picked is off as before', async () => {
    jobInfos.push({ employeeId: 4, departmentId: 1 });
    configs.push({ departmentId: 1, weekOffDay: 0 });
    const r = await buildWeeklyOffResolver(1, [4]);
    expect(r.isWeeklyOff(4, SUN)).toBe(true);
    expect(r.isWeeklyOff(4, THU)).toBe(false);
  });
});
