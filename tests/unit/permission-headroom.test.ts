import { describe, it, expect, vi, beforeEach } from 'vitest';

// Monthly permission allowance as a hard cap (Suki, 2026-12-04: 2 h a month,
// a request past it is refused, never turned into LOP).
const db = vi.hoisted(() => ({
  free: 2 as number | null,
  rows: [] as { id: number; hours: number; usedHours: number | null; status: string }[],
  lastWhere: null as unknown,
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    employee: { findUnique: async () => ({ companyId: 1 }) },
    permissionPolicy: { findUnique: async () => (db.free == null ? null : { freeHoursPerMonth: db.free }) },
    permissionRequest: {
      findMany: async ({ where }: { where: { status: { in: string[] }; id?: { not: number } } }) => {
        db.lastWhere = where;
        return db.rows.filter((r) => where.status.in.includes(r.status) && (where.id ? r.id !== where.id.not : true));
      },
    },
  },
}));

import { getPermissionHeadroom, overAllowanceMessage } from '@/lib/permissionPolicy';

const day = new Date('2026-12-10T00:00:00Z');

describe('getPermissionHeadroom', () => {
  beforeEach(() => {
    db.free = 2;
    db.rows = [];
  });

  it('nothing used → the whole 2 h is left', async () => {
    expect(await getPermissionHeadroom(11, day)).toEqual({ freeHoursPerMonth: 2, usedHours: 0, remainingHours: 2 });
  });

  it('pending and approved both count; rejected does not', async () => {
    db.rows = [
      { id: 1, hours: 0.5, usedHours: null, status: 'approved' },
      { id: 2, hours: 1, usedHours: null, status: 'pending_manager' },
      { id: 3, hours: 1, usedHours: null, status: 'rejected' },
    ];
    expect(await getPermissionHeadroom(11, day)).toMatchObject({ usedHours: 1.5, remainingHours: 0.5 });
  });

  it('an approved request counts in full even when fewer hours were used', async () => {
    db.rows = [{ id: 1, hours: 1, usedHours: 0.25, status: 'approved' }];
    expect(await getPermissionHeadroom(11, day)).toMatchObject({ remainingHours: 1 });
  });

  it('never goes below zero', async () => {
    db.rows = [{ id: 1, hours: 3, usedHours: null, status: 'approved' }];
    expect(await getPermissionHeadroom(11, day)).toMatchObject({ usedHours: 3, remainingHours: 0 });
  });

  it('leaves out the request being edited at approval', async () => {
    db.rows = [
      { id: 1, hours: 1, usedHours: null, status: 'approved' },
      { id: 2, hours: 0.5, usedHours: null, status: 'pending_hr' },
    ];
    expect(await getPermissionHeadroom(11, day, 2)).toMatchObject({ remainingHours: 1 });
  });

  it('a company with no policy row gets the 2 h default', async () => {
    db.free = null;
    expect(await getPermissionHeadroom(11, day)).toMatchObject({ freeHoursPerMonth: 2 });
  });
});

describe('overAllowanceMessage', () => {
  it('used up', () => {
    expect(overAllowanceMessage({ freeHoursPerMonth: 2, usedHours: 2, remainingHours: 0 }, 1, day)).toContain('already used up for 2026-12');
  });
  it('partly left', () => {
    expect(overAllowanceMessage({ freeHoursPerMonth: 2, usedHours: 1.5, remainingHours: 0.5 }, 1, day)).toContain('Only 0.5 h of the 2 h');
  });
});
