import { describe, expect, it, vi } from 'vitest';

vi.mock('./prisma', () => ({ prisma: {} }));
vi.mock('./ess/notifyRequest', () => ({ notifyEssRequest: vi.fn() }));

import { applyLiveOdToDay, type LiveOdTimes } from './liveOnDuty';

const t = (hm: string) => new Date(`2026-12-06T${hm}:00.000Z`);
const od = (p: Partial<LiveOdTimes>): LiveOdTimes => ({ id: 1, status: 'pending_manager', odOutAt: t('11:15'), odInAt: null, odEndedBy: null, ...p });

describe('applyLiveOdToDay', () => {
  it('approved OD changes nothing', () => {
    const r = applyLiveOdToDay(t('09:00'), t('17:40'), [od({ status: 'approved', odInAt: t('17:40'), odEndedBy: 'punch_out' })], false);
    expect(r.changed).toBe(false);
    expect(r.outTime).toEqual(t('17:40'));
  });

  it('pending OD ended by punch-out: day ends at OD out', () => {
    const r = applyLiveOdToDay(t('09:00'), t('17:40'), [od({ odInAt: t('17:40'), odEndedBy: 'punch_out' })], false);
    expect(r.outTime).toEqual(t('11:15'));
    expect(r.awayMinutes).toBe(0);
  });

  it('rejected OD, came back and punched out at site: time away not worked', () => {
    const r = applyLiveOdToDay(t('09:00'), t('18:05'), [od({ status: 'rejected', odOutAt: t('10:30'), odInAt: t('14:10'), odEndedBy: 'employee' })], false);
    expect(r.outTime).toEqual(t('18:05'));
    expect(r.awayMinutes).toBe(220);
  });

  it('OD still on today with no punch-out: nothing yet', () => {
    const r = applyLiveOdToDay(t('09:00'), null, [od({})], false);
    expect(r.changed).toBe(false);
  });

  it('past day, OD never ended, no punch-out: day closes at OD out', () => {
    const r = applyLiveOdToDay(t('09:00'), null, [od({ odEndedBy: 'day_end' })], true);
    expect(r.outTime).toEqual(t('11:15'));
  });

  it('rejected while on OD, punched out later: day ends at OD out', () => {
    const r = applyLiveOdToDay(t('09:00'), t('18:00'), [od({ status: 'rejected', odEndedBy: 'rejected' })], false);
    expect(r.outTime).toEqual(t('11:15'));
  });

  it('no check-in: untouched', () => {
    const r = applyLiveOdToDay(null, t('18:00'), [od({})], true);
    expect(r.changed).toBe(false);
  });
});
