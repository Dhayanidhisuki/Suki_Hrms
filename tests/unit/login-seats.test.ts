/**
 * Login limits (src/lib/loginSeats.ts) — pure parts; Prisma is mocked.
 */

import { describe, it, expect, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));

import { seatOverflow, seatsNeeded, seatsOf, seatLimitMessage, type SeatSummary } from '@/lib/loginSeats';

const summary = (web: [number, number | null], app: [number, number | null]): SeatSummary => ({
  WEB: { used: web[0], limit: web[1] },
  APP: { used: app[0], limit: app[1] },
});
const u = (channel: string, isActive = true, isCompanyAdmin = false) => ({ channel, isActive, isCompanyAdmin });

describe('seatsOf', () => {
  it('Web only / App only take one seat, Web and App takes both', () => {
    expect(seatsOf('WEB')).toEqual(['WEB']);
    expect(seatsOf('APP')).toEqual(['APP']);
    expect(seatsOf('BOTH')).toEqual(['WEB', 'APP']);
    expect(seatsOf(null)).toEqual(['WEB', 'APP']);
  });
});

describe('seatOverflow', () => {
  it('20 of 30 web used: a new web login fits', () => {
    expect(seatOverflow(summary([20, 30], [0, null]), ['WEB'])).toBeNull();
  });
  it('30 of 30 web used: refused, with the counts', () => {
    expect(seatOverflow(summary([30, 30], [0, null]), ['WEB'])).toEqual({ kind: 'WEB', used: 30, limit: 30 });
  });
  it('no limit set: never refused', () => {
    expect(seatOverflow(summary([500, null], [500, null]), ['WEB', 'APP'])).toBeNull();
  });
  it('Web and App needs room in both', () => {
    expect(seatOverflow(summary([1, 30], [5, 5]), ['WEB', 'APP'])).toEqual({ kind: 'APP', used: 5, limit: 5 });
  });
  it('message names the kind and asks to contact Suki', () => {
    expect(seatLimitMessage({ kind: 'WEB', used: 30, limit: 30 })).toBe(
      'Web login limit reached (30 of 30 used). Contact the Suki team to add more web logins.',
    );
  });
});

describe('seatsNeeded', () => {
  it('create: every seat the new login takes', () => {
    expect(seatsNeeded(null, u('BOTH'))).toEqual(['WEB', 'APP']);
    expect(seatsNeeded(null, u('APP'))).toEqual(['APP']);
  });
  it('an inactive or company-admin login takes no seat', () => {
    expect(seatsNeeded(null, u('BOTH', false))).toEqual([]);
    expect(seatsNeeded(null, u('BOTH', true, true))).toEqual([]);
  });
  it('edit without a channel change takes nothing new (a lowered limit never blocks a plain edit)', () => {
    expect(seatsNeeded(u('WEB'), u('WEB'))).toEqual([]);
  });
  it('Web only → Web and App needs an app seat only', () => {
    expect(seatsNeeded(u('WEB'), u('BOTH'))).toEqual(['APP']);
  });
  it('reactivating needs its seats again', () => {
    expect(seatsNeeded(u('WEB', false), u('WEB', true))).toEqual(['WEB']);
  });
});
