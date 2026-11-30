import { describe, expect, it, vi } from 'vitest';
import { approvedPermissionMinutes, compOffCandidateFor, qualifiesForCompOff } from './compOffCandidate';

const policy = { isActive: true, minQualifyingHours: 8, qualifyingDayTypes: 'WEEKLY_OFF,HOLIDAY' };
const sunday = { status: 'Present', workingMinutes: 423, isWeeklyOffWorked: true, isHolidayWorked: false };

describe('comp-off minimum hours', () => {
  it('worked time alone under the minimum does not qualify', () => {
    expect(qualifiesForCompOff(policy, sunday)).toBe(false);
  });

  it('worked time + approved permission hours counts toward the minimum', () => {
    // Roshini, 29 Nov: 7 h 03 m worked + 2 h permission = 9 h 03 m >= 8 h.
    expect(qualifiesForCompOff(policy, { ...sunday, permissionMinutes: 120 })).toBe(true);
    // Still short with a small permission.
    expect(qualifiesForCompOff(policy, { ...sunday, permissionMinutes: 30 })).toBe(false);
    // Exactly the minimum qualifies.
    expect(qualifiesForCompOff(policy, { ...sunday, permissionMinutes: 57 })).toBe(true);
  });

  it('permission never makes a non-qualifying day count', () => {
    expect(qualifiesForCompOff(policy, { ...sunday, isWeeklyOffWorked: false, permissionMinutes: 600 })).toBe(false);
    expect(qualifiesForCompOff(policy, { ...sunday, status: 'MissingPunch', permissionMinutes: 600 })).toBe(false);
    expect(qualifiesForCompOff({ ...policy, isActive: false }, { ...sunday, permissionMinutes: 600 })).toBe(false);
  });
});

function fakeDb(opts: { overtimeAllowed?: boolean; permissions?: Array<{ hours: number }> }) {
  return {
    jobInfo: { findFirst: vi.fn(async () => ({ overtimeAllowed: opts.overtimeAllowed ?? false })) },
    employee: { findUnique: vi.fn(async () => ({ companyId: 1 })) },
    compOffPolicy: { findUnique: vi.fn(async () => policy) },
    permissionRequest: { findMany: vi.fn(async () => opts.permissions ?? []) },
  };
}

describe('compOffCandidateFor with the day', () => {
  const date = new Date(Date.UTC(2026, 10, 29));

  it('sums only approved permission on that day, in minutes', async () => {
    const db = fakeDb({ permissions: [{ hours: 1.5 }, { hours: 0.5 }] });
    expect(await approvedPermissionMinutes(db as never, 3985, date)).toBe(120);
    expect(db.permissionRequest.findMany).toHaveBeenCalledWith({ where: { employeeId: 3985, date, status: 'approved' }, select: { hours: true } });
  });

  it('a short weekly-off day with approved permission becomes a candidate', async () => {
    const db = fakeDb({ permissions: [{ hours: 2 }] });
    expect(await compOffCandidateFor(db as never, 3985, sunday, date)).toEqual({ otEligible: false, candidate: true });
  });

  it('without the date, permission is not looked up (old behaviour)', async () => {
    const db = fakeDb({ permissions: [{ hours: 2 }] });
    expect(await compOffCandidateFor(db as never, 3985, sunday)).toEqual({ otEligible: false, candidate: false });
    expect(db.permissionRequest.findMany).not.toHaveBeenCalled();
  });

  it('OT-eligible employees are never comp-off candidates', async () => {
    const db = fakeDb({ overtimeAllowed: true, permissions: [{ hours: 2 }] });
    expect(await compOffCandidateFor(db as never, 3985, sunday, date)).toEqual({ otEligible: true, candidate: false });
  });
});
