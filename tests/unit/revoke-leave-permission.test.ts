/**
 * Admin Revoke of an approved Leave / Permission — the pure parts:
 *   - withdrawalMode (src/lib/leave/cancel.ts): the cancel's defaults are
 *     unchanged; the revoke option takes approved only and writes 'revoked';
 *   - excessAfterRevoke / approvedAfter (src/lib/permissionRevoke.ts): a later
 *     approval's over-allowance excess without the revoked hours.
 * The database and every collaborator of cancel.ts are mocked out.
 */

import { describe, it, expect, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));
vi.mock('@/lib/biometricConversion', () => ({ refreshSummariesForCalendarMonth: vi.fn() }));
vi.mock('@/lib/compOffTransactions', () => ({ creditCompOff: vi.fn() }));
vi.mock('@/lib/attendanceFreeze', () => ({ getAttendanceLockInRange: vi.fn() }));
vi.mock('@/lib/leave/leaveDays', () => ({ buildRestoreContext: vi.fn(), restoreLeaveDay: vi.fn(), LEAVE_TX_OPTS: {} }));
vi.mock('@/lib/leave/sandwich', () => ({ releaseNeighbourSandwiches: vi.fn() }));

import { withdrawalMode, CANCELLABLE_STATUSES } from '@/lib/leave/cancel';
import { approvedAfter, excessAfterRevoke } from '@/lib/permissionRevoke';

describe('withdrawalMode', () => {
  it('defaults to the cancel it always was: any live status, written as cancelled', () => {
    const mode = withdrawalMode();
    expect(mode.fromStatuses).toEqual([...CANCELLABLE_STATUSES]);
    expect(mode.finalStatus).toBe('cancelled');
    expect(mode.verb).toBe('cancel');
  });

  it('revoke: approved only, written as revoked', () => {
    const mode = withdrawalMode({ finalStatus: 'revoked', onlyApproved: true });
    expect(mode.fromStatuses).toEqual(['approved']);
    expect(mode.finalStatus).toBe('revoked');
    expect(mode.verb).toBe('revoke');
  });

  it('never lets a pending or already-closed application be revoked', () => {
    const { fromStatuses } = withdrawalMode({ finalStatus: 'revoked', onlyApproved: true });
    for (const s of ['pending_manager', 'pending_hr', 'rejected', 'cancelled', 'revoked']) {
      expect(fromStatuses).not.toContain(s);
    }
  });
});

describe('excessAfterRevoke', () => {
  it('takes the revoked hours off a later excess', () => {
    // free 2h; A (1.5h) then B (1h) → B excess 0.5. Revoke A → B within allowance.
    expect(excessAfterRevoke(0.5, 1.5)).toEqual({ exceedsAllowance: false, excessHours: 0 });
    // free 2h; A 1h, B 1h, C 2h → C excess 2. Revoke A → C excess 1.
    expect(excessAfterRevoke(2, 1)).toEqual({ exceedsAllowance: true, excessHours: 1 });
  });

  it('rounds to 2 places and never goes negative', () => {
    expect(excessAfterRevoke(0.75, 0.25)).toEqual({ exceedsAllowance: true, excessHours: 0.5 });
    expect(excessAfterRevoke(1 / 3, 0.1).excessHours).toBe(0.23);
    expect(excessAfterRevoke(0, 2)).toEqual({ exceedsAllowance: false, excessHours: 0 });
  });

  it('accepts Decimal-like strings', () => {
    expect(excessAfterRevoke('1.50' as unknown as number, '0.50' as unknown as number)).toEqual({ exceedsAllowance: true, excessHours: 1 });
  });
});

describe('approvedAfter', () => {
  const t = (iso: string) => new Date(iso);
  const revoked = { id: 10, approvedAt: t('2026-11-05T10:00:00Z') };

  it('a later approval counted the revoked hours', () => {
    expect(approvedAfter(revoked, { id: 11, approvedAt: t('2026-11-06T09:00:00Z') })).toBe(true);
  });

  it('an earlier approval did not', () => {
    expect(approvedAfter(revoked, { id: 9, approvedAt: t('2026-11-04T09:00:00Z') })).toBe(false);
    expect(approvedAfter(revoked, { id: 12, approvedAt: t('2026-11-04T09:00:00Z') })).toBe(false);
  });

  it('same instant: the higher id is the later one', () => {
    expect(approvedAfter(revoked, { id: 11, approvedAt: t('2026-11-05T10:00:00Z') })).toBe(true);
    expect(approvedAfter(revoked, { id: 9, approvedAt: t('2026-11-05T10:00:00Z') })).toBe(false);
  });

  it('unknown approval time: not adjusted', () => {
    expect(approvedAfter({ id: 10, approvedAt: null }, { id: 11, approvedAt: t('2026-11-06T09:00:00Z') })).toBe(false);
    expect(approvedAfter(revoked, { id: 11, approvedAt: null })).toBe(false);
  });
});
