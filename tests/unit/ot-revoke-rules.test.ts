import { describe, it, expect } from 'vitest';
import {
  claimMinutesFromRemarks,
  compOffReversalBlock,
  daysLabel,
  minutesBeforeConversion,
  otClaimMinutes,
  traceClaimApproval,
  withoutOtClaim,
  type CompOffReversalFacts,
  type DaySnapshot,
} from '@/lib/otRevokeRules';

const facts = (over: Partial<CompOffReversalFacts> = {}): CompOffReversalFacts => ({
  days: 1,
  balance: 2,
  pendingCashDays: 0,
  linkedCash: [],
  pendingLeave: [],
  approvedLeaveIds: [],
  ...over,
});

describe('compOffReversalBlock', () => {
  it('lets an unused credit be taken back', () => {
    expect(compOffReversalBlock(facts())).toBeNull();
    expect(compOffReversalBlock(facts({ balance: 1 }))).toBeNull();
    expect(compOffReversalBlock(facts({ days: 0.5, balance: 0.5 }))).toBeNull();
  });

  it('nothing credited, nothing to check', () => {
    expect(compOffReversalBlock(facts({ days: 0, balance: 0 }))).toBeNull();
  });

  it('refuses when the balance would go negative, naming the leave to cancel', () => {
    const msg = compOffReversalBlock(facts({ balance: 0.5, approvedLeaveIds: [41, 37] }));
    expect(msg).toMatch(/already been used/);
    expect(msg).toMatch(/0\.5 day left/);
    expect(msg).toMatch(/Cancel comp-off leave #41, #37 first/);
  });

  it('days held by pending cash requests are not available', () => {
    const msg = compOffReversalBlock(facts({ balance: 1.5, pendingCashDays: 1 }));
    expect(msg).toMatch(/held by pending cash requests/);
    expect(msg).toMatch(/Cancel the comp-off leave or cash payout/);
  });

  it('refuses when a cash request is linked to this credit', () => {
    expect(compOffReversalBlock(facts({ linkedCash: [{ id: 9, status: 'pending_hr' }] }))).toMatch(/cash request #9 .* reject it first/);
    expect(compOffReversalBlock(facts({ linkedCash: [{ id: 9, status: 'approved' }] }))).toMatch(/cancel it first/);
    expect(compOffReversalBlock(facts({ linkedCash: [{ id: 9, status: 'paid' }] }))).toMatch(/already paid out/);
  });

  it('a rejected / cancelled / lapsed cash request does not hold the credit', () => {
    expect(compOffReversalBlock(facts({ linkedCash: [{ id: 9, status: 'rejected' }, { id: 10, status: 'lapsed' }] }))).toBeNull();
  });

  it('refuses when pending comp-off leave would be left without balance', () => {
    const msg = compOffReversalBlock(facts({ balance: 2, pendingLeave: [{ id: 5, days: 1.5 }] }));
    expect(msg).toMatch(/Pending comp-off leave #5 \(1\.5 days\)/);
    expect(compOffReversalBlock(facts({ balance: 3, pendingLeave: [{ id: 5, days: 2 }] }))).toBeNull();
  });
});

describe('daysLabel', () => {
  it('singular for one and a half-day, plural otherwise', () => {
    expect(daysLabel(1)).toBe('1 day');
    expect(daysLabel(0.5)).toBe('0.5 day');
    expect(daysLabel(1.5)).toBe('1.5 days');
    expect(daysLabel(2)).toBe('2 days');
  });
});

describe('OT request minutes', () => {
  it('reads the minutes the approve route stamped', () => {
    expect(claimMinutesFromRemarks([null, 'Late | OT Request #12 approved: +90m'], 12)).toBe(90);
    expect(claimMinutesFromRemarks(['OT Request #123 approved: +30m — extra'], 12)).toBeNull();
  });

  it('falls back to the last proposal, capped at the minutes requested', () => {
    expect(otClaimMinutes(120, null)).toBe(120);
    expect(otClaimMinutes(120, '90')).toBe(90);
    expect(otClaimMinutes(120, '200')).toBe(120);
  });
});

const snap = (id: number, over: Partial<DaySnapshot> = {}): DaySnapshot => ({
  id,
  remarks: null,
  changedByUserId: 7,
  otMinutesCalculated: 60,
  otMinutesApproved: null,
  otApprovalStatus: null,
  ...over,
});

describe('traceClaimApproval', () => {
  it('the snapshot the approver wrote is the day before the approval', () => {
    const t = traceClaimApproval([snap(1, { changedByUserId: null }), snap(2)], 'OT Request #5 approved: +60m — late work', 5, 7);
    expect(t).toEqual({ kind: 'snapshot', before: snap(2) });
  });

  it('later writes after the approval do not count', () => {
    const t = traceClaimApproval([snap(1), snap(2, { remarks: 'OT Request #5 approved: +60m', changedByUserId: null }), snap(3, { changedByUserId: null })], 'synced', 5, 7);
    expect(t).toEqual({ kind: 'snapshot', before: snap(1) });
  });

  it('no history before the stamped day: the approval created the day', () => {
    expect(traceClaimApproval([], 'OT Request #5 approved: +60m — x', 5, 7)).toEqual({ kind: 'created' });
    expect(traceClaimApproval([snap(4, { remarks: 'OT Request #5 approved: +60m — x', changedByUserId: null })], 'device', 5, 7)).toEqual({ kind: 'created' });
  });

  it('a day without the stamp, or a snapshot by someone else, is unknown', () => {
    expect(traceClaimApproval([snap(1)], 'something else', 5, 7)).toEqual({ kind: 'unknown' });
    expect(traceClaimApproval([snap(1, { changedByUserId: 99 })], 'OT Request #5 approved: +60m', 5, 7)).toEqual({ kind: 'unknown' });
  });
});

describe('withoutOtClaim', () => {
  it('takes the claim off and restores the earlier status', () => {
    const before = snap(1, { otMinutesCalculated: 30, otMinutesApproved: null, otApprovalStatus: 'rejected' });
    expect(withoutOtClaim({ otMinutesCalculated: 150, otMinutesApproved: 90 }, { requestedMinutes: 120, minutes: 90 }, before)).toEqual({
      otMinutesCalculated: 30,
      otMinutesApproved: null,
      otApprovalStatus: 'rejected',
    });
  });

  it('keeps OT approved before the claim', () => {
    const before = snap(1, { otMinutesCalculated: 60, otMinutesApproved: 45, otApprovalStatus: 'approved' });
    expect(withoutOtClaim({ otMinutesCalculated: 180, otMinutesApproved: 105 }, { requestedMinutes: 120, minutes: 60 }, before)).toEqual({
      otMinutesCalculated: 60,
      otMinutesApproved: 45,
      otApprovalStatus: 'approved',
    });
  });

  it('leaves calculated minutes a later sync rewrote from the punches', () => {
    const before = snap(1, { otMinutesCalculated: 30 });
    expect(withoutOtClaim({ otMinutesCalculated: 40, otMinutesApproved: 90 }, { requestedMinutes: 120, minutes: 90 }, before).otMinutesCalculated).toBe(40);
  });

  it('without history: arithmetic, and no decision once nothing approved remains', () => {
    expect(withoutOtClaim({ otMinutesCalculated: 120, otMinutesApproved: 90 }, { requestedMinutes: 120, minutes: 90 }, null)).toEqual({
      otMinutesCalculated: 0,
      otMinutesApproved: null,
      otApprovalStatus: null,
    });
    expect(withoutOtClaim({ otMinutesCalculated: 200, otMinutesApproved: 150 }, { requestedMinutes: 120, minutes: 90 }, null).otApprovalStatus).toBe('approved');
  });
});

describe('minutesBeforeConversion', () => {
  const at = new Date('2026-11-20T10:00:00Z');
  const h = (id: number, offsetMs: number, over: Partial<DaySnapshot> = {}) => ({
    ...snap(id, { otApprovalStatus: 'approved', otMinutesApproved: 120, ...over }),
    changedAt: new Date(at.getTime() + offsetMs),
  });

  it('takes the approved minutes from the snapshot the converter wrote', () => {
    expect(minutesBeforeConversion([h(1, -86_400_000, { otMinutesApproved: 60 }), h(2, 800)], at, 7)).toBe(120);
  });

  it('ignores snapshots by others, far away in time, or not approved OT', () => {
    expect(minutesBeforeConversion([h(1, 500, { changedByUserId: 3 })], at, 7)).toBeNull();
    expect(minutesBeforeConversion([h(1, 3_600_000)], at, 7)).toBeNull();
    expect(minutesBeforeConversion([h(1, 500, { otMinutesApproved: null })], at, 7)).toBeNull();
    expect(minutesBeforeConversion([h(1, 500)], null, 7)).toBeNull();
  });
});
