/**
 * Login limits (2026-11-23) — superadmin sets, per company, how many web and
 * app logins it may hold (Company.webLoginLimit / appLoginLimit, NULL = no
 * limit). Admin › Users shows "used / limit" and refuses a login that would
 * go over, asking the admin to contact the Suki team.
 *
 * What takes a seat: an active, not-deleted login of the company.
 *   - Login access "Web only" takes a web seat, "App only" an app seat,
 *     "Web and App" one of each.
 *   - The company's admin login (role company-admin, created by Suki) is not
 *     counted.
 */

import { prisma } from './prisma';
import { normalizeLoginChannel, type LoginChannel } from './loginChannel';

export type SeatKind = 'WEB' | 'APP';
export const SEAT_KINDS: SeatKind[] = ['WEB', 'APP'];
export const SEAT_LABEL: Record<SeatKind, string> = { WEB: 'Web', APP: 'App' };

export interface SeatCount {
  used: number;
  limit: number | null;
}
export type SeatSummary = Record<SeatKind, SeatCount>;

/** Which seats one login takes. */
export function seatsOf(channel: string | null | undefined): SeatKind[] {
  const ch: LoginChannel = normalizeLoginChannel(channel);
  return ch === 'BOTH' ? ['WEB', 'APP'] : [ch];
}

/** Pure: the first seat kind that would go over its limit by adding `adding`, or null. */
export function seatOverflow(summary: SeatSummary, adding: SeatKind[]): { kind: SeatKind; used: number; limit: number } | null {
  for (const kind of adding) {
    const { used, limit } = summary[kind];
    if (limit != null && used + 1 > limit) return { kind, used, limit };
  }
  return null;
}

export function seatLimitMessage(o: { kind: SeatKind; used: number; limit: number }): string {
  return `${SEAT_LABEL[o.kind]} login limit reached (${o.used} of ${o.limit} used). Contact the Suki team to add more ${SEAT_LABEL[o.kind].toLowerCase()} logins.`;
}

/** Seats in use and the limits for a company; excludeUserId leaves one login out (the one being edited). */
export async function seatSummary(companyId: number, excludeUserId?: number): Promise<SeatSummary> {
  const [company, users] = await Promise.all([
    prisma.company.findUnique({ where: { id: companyId }, select: { webLoginLimit: true, appLoginLimit: true } }),
    prisma.user.findMany({
      where: {
        companyId,
        deletedAt: null,
        isActive: true,
        ...(excludeUserId ? { id: { not: excludeUserId } } : {}),
        OR: [{ roleId: null }, { role: { code: { not: 'company-admin' } } }],
      },
      select: { loginChannel: true },
    }),
  ]);
  const summary: SeatSummary = {
    WEB: { used: 0, limit: company?.webLoginLimit ?? null },
    APP: { used: 0, limit: company?.appLoginLimit ?? null },
  };
  for (const u of users) for (const k of seatsOf(u.loginChannel)) summary[k].used += 1;
  return summary;
}

export interface SeatHolder {
  isActive: boolean;
  channel: string | null | undefined;
  isCompanyAdmin: boolean;
}

function heldSeats(u: SeatHolder | null): SeatKind[] {
  if (!u || !u.isActive || u.isCompanyAdmin) return [];
  return seatsOf(u.channel);
}

/**
 * Seats a login would newly take: on create (before = null) all it holds;
 * on edit only the ones it did not already hold — so editing someone's
 * email never trips a limit that was lowered after they were added.
 */
export function seatsNeeded(before: SeatHolder | null, after: SeatHolder): SeatKind[] {
  const had = heldSeats(before);
  return heldSeats(after).filter((k) => !had.includes(k));
}
