/**
 * Admin revoke (2026-12-02) — the pure rules behind the LOM and shift change
 * revoke routes: which LOM statuses cost nothing, and what a shift change
 * revoke does with the date's override and attendance day.
 */

import { describe, it, expect, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));

import { isLomDecided, isLomWaived } from '@/lib/lomStatus';
import { dayLomMinutes } from '@/lib/dayLom';
import { decideDayOnRevoke, decideOverrideOnRevoke, SHIFT_CHANGE_OVERRIDE_REASON } from '@/lib/shiftChangeRevoke';

describe('LOM status', () => {
  it('revoked and rejected cost nothing; approved and pending do', () => {
    expect(isLomWaived('revoked')).toBe(true);
    expect(isLomWaived('rejected')).toBe(true);
    expect(isLomWaived('approved')).toBe(false);
    expect(isLomWaived('pending')).toBe(false);
    expect(isLomWaived(null)).toBe(false);
  });

  it('revoked is a decision automatic writers keep', () => {
    expect(isLomDecided('revoked')).toBe(true);
    expect(isLomDecided('approved')).toBe(true);
    expect(isLomDecided('pending')).toBe(false);
    expect(isLomDecided(undefined)).toBe(false);
  });

  it('dayLomMinutes gives 0 for a revoked day', () => {
    const day = { lateMinutes: 30, earlyOutMinutes: 0, workingMinutes: 450, lomApprovalStatus: 'revoked', lomApprovedMinutes: null };
    expect(dayLomMinutes(day, null, null, 0)).toBe(0);
    expect(dayLomMinutes({ ...day, lomApprovalStatus: 'approved', lomApprovedMinutes: 25 }, null, null, 0)).toBe(25);
  });
});

describe('decideOverrideOnRevoke', () => {
  const approvedAt = new Date('2026-11-20T10:00:00Z');
  const req = { requestedShiftMasterId: 7, approvedAt };
  const ours = { shiftMasterId: 7, reason: SHIFT_CHANGE_OVERRIDE_REASON, createdAt: new Date('2026-11-20T10:00:01Z') };

  it('no override → nothing to do', () => {
    expect(decideOverrideOnRevoke(null, req, false)).toEqual({ action: 'none' });
  });

  it('deletes the override this approval created', () => {
    expect(decideOverrideOnRevoke(ours, req, false)).toEqual({ action: 'delete' });
    // App and database clocks a little apart still count as this approval's insert.
    expect(decideOverrideOnRevoke({ ...ours, createdAt: new Date('2026-11-20T09:58:00Z') }, req, false)).toEqual({ action: 'delete' });
  });

  it('keeps an override changed since (other shift or other writer)', () => {
    expect(decideOverrideOnRevoke({ ...ours, shiftMasterId: 8 }, req, false)).toEqual({ action: 'keep', why: 'changed-since' });
    expect(decideOverrideOnRevoke({ ...ours, reason: 'Bulk shift upload by user 3' }, req, false)).toEqual({ action: 'keep', why: 'changed-since' });
  });

  it('keeps it while another approved request for the date relies on it', () => {
    expect(decideOverrideOnRevoke(ours, req, true)).toEqual({ action: 'keep', why: 'other-request' });
  });

  it('keeps an override that existed before the approval overwrote it', () => {
    expect(decideOverrideOnRevoke({ ...ours, createdAt: new Date('2026-11-01T08:00:00Z') }, req, false)).toEqual({ action: 'keep', why: 'pre-existing' });
    expect(decideOverrideOnRevoke(ours, { ...req, approvedAt: null }, false)).toEqual({ action: 'keep', why: 'pre-existing' });
  });
});

describe('decideDayOnRevoke', () => {
  const row = { shiftMasterId: 7, leaveApplicationId: null, status: 'Present', source: 'biometric', metricsManual: false };

  it('re-derives a device day measured against the requested shift', () => {
    expect(decideDayOnRevoke(row, 7, 3)).toEqual({ action: 'rederive' });
  });

  it('skips when there is no day, it used another shift, or the roster gives the same shift', () => {
    expect(decideDayOnRevoke(null, 7, 3)).toEqual({ action: 'skip', why: 'no-row' });
    expect(decideDayOnRevoke({ ...row, shiftMasterId: 3 }, 7, 3)).toEqual({ action: 'skip', why: 'other-shift' });
    expect(decideDayOnRevoke(row, 7, 7)).toEqual({ action: 'skip', why: 'same-shift' });
  });

  it('flags days a person set instead of re-deriving them', () => {
    expect(decideDayOnRevoke({ ...row, leaveApplicationId: 12 }, 7, 3)).toEqual({ action: 'review', why: 'leave' });
    expect(decideDayOnRevoke({ ...row, status: 'OnDuty' }, 7, 3)).toEqual({ action: 'review', why: 'decided-status' });
    expect(decideDayOnRevoke({ ...row, source: 'manual' }, 7, 3)).toEqual({ action: 'review', why: 'manual' });
    expect(decideDayOnRevoke({ ...row, metricsManual: true }, 7, 3)).toEqual({ action: 'review', why: 'manual' });
  });
});
