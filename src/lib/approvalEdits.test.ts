import { describe, it, expect, vi } from 'vitest';

// Pure helpers only — keep the database out entirely.
vi.mock('./prisma', () => ({ prisma: {} }));
vi.mock('./manualArrearApproval', () => ({ userNames: async () => new Map() }));

import { clockValue, editedPunchPair, isCreditDays, parseClock, trailTime12, wallClockOn } from './approvalEdits';

const DAY = new Date('2026-11-27T00:00:00.000Z');
const at = (iso: string) => new Date(iso);

describe('parseClock / wallClockOn', () => {
  it('reads "HH:mm" and builds the wall-clock instant on the day', () => {
    expect(parseClock('09:40')).toBe(580);
    expect(parseClock('9:05')).toBe(545);
    expect(parseClock('24:00')).toBeNull();
    expect(parseClock('nope')).toBeNull();
    expect(wallClockOn(DAY, 18 * 60 + 30).toISOString()).toBe('2026-11-27T18:30:00.000Z');
    expect(wallClockOn(DAY, 6 * 60, 1).toISOString()).toBe('2026-11-28T06:00:00.000Z');
  });
});

describe('editedPunchPair', () => {
  const asked = { inTime: at('2026-11-27T09:40:00.000Z'), outTime: at('2026-11-27T19:12:00.000Z') };

  it('changes only the side sent', () => {
    const r = editedPunchPair(DAY, asked, { outTime: '18:30' });
    expect(r.ok && r.inTime?.toISOString()).toBe('2026-11-27T09:40:00.000Z');
    expect(r.ok && r.outTime?.toISOString()).toBe('2026-11-27T18:30:00.000Z');
  });

  it('refuses an out before the in on a day shift', () => {
    expect(editedPunchPair(DAY, asked, { outTime: '08:00' }).ok).toBe(false);
  });

  it('puts the out on the next day for a night shift', () => {
    const night = { inTime: at('2026-11-27T20:00:00.000Z'), outTime: at('2026-11-28T06:00:00.000Z') };
    const r = editedPunchPair(DAY, night, { outTime: '05:30' });
    expect(r.ok && r.outTime?.toISOString()).toBe('2026-11-28T05:30:00.000Z');
  });

  it('may clear one side but not both', () => {
    expect(editedPunchPair(DAY, asked, { inTime: null }).ok).toBe(true);
    expect(editedPunchPair(DAY, { inTime: null, outTime: asked.outTime }, { outTime: null }).ok).toBe(false);
  });

  it('refuses a malformed time', () => {
    expect(editedPunchPair(DAY, asked, { inTime: '9.40am' }).ok).toBe(false);
  });
});

describe('trail values', () => {
  it('stores times as "YYYY-MM-DD HH:mm" and reads them back as 12-hour', () => {
    expect(clockValue(at('2026-11-27T19:12:00.000Z'))).toBe('2026-11-27 19:12');
    expect(trailTime12('2026-11-27 19:12')).toBe('7:12 PM');
    expect(trailTime12('2026-11-27 00:05')).toBe('12:05 AM');
    expect(trailTime12(null)).toBe('none');
  });

  it('comp-off days an approver may credit', () => {
    expect([0.5, 1, 1.5, 2].every(isCreditDays)).toBe(true);
    expect(isCreditDays(0)).toBe(false);
    expect(isCreditDays(3)).toBe(false);
  });
});
