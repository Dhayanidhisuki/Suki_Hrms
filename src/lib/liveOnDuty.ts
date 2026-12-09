/**
 * Live On-Duty (Neo Heights, 2026-12-06).
 *
 * An employee who has already checked in (biometric, app or web) taps Start OD
 * in ESS when they leave for work outside. That creates an OnDutyRequest with
 * durationType 'live' for today, odOutAt = now, and it goes through the normal
 * On-Duty approval flow. The OD ends when they tap End OD (odInAt = then), or
 * when they punch out while it is still on (odInAt = the punch-out time).
 *
 * While the OD is on, the web punch geofence follows the OD:
 *   - a Masters > Sites site was picked: that site is accepted as well as the
 *     employee's own sites;
 *   - "Others": any location.
 * After End OD the normal geofence applies again (attendancePunch.ts).
 *
 * Worked time (applyLiveOdToDay, used by attendanceMerge.reconcileAttendanceDay):
 *   - approved: the OD time counts — nothing changes;
 *   - pending / rejected / revoked: the OD time does not count. If the day
 *     ended on the OD (punched out while on it, or never punched out), the day
 *     ends at OD out; if they came back and punched out at the site, the time
 *     away is taken off the worked minutes.
 * The day is reconciled again when the request is approved / rejected, so the
 * attendance follows the decision.
 */

import type { Prisma, PrismaClient } from '@prisma/client';
import { prisma } from './prisma';
import { notifyEssRequest } from './ess/notifyRequest';
import { geoLabel, geoNeedsAttention } from './liveOdGeo';

type Db = PrismaClient | Prisma.TransactionClient;

export const LIVE_OD = 'live';

export type LiveOdTimes = {
  id: number;
  status: string;
  odOutAt: Date | null;
  odInAt: Date | null;
  odEndedBy: string | null;
};

const LIVE_SELECT = { id: true, status: true, odOutAt: true, odInAt: true, odEndedBy: true } as const;

/** Live ODs that can still affect a day (revoked/cancelled ones also don't count, like rejected). */
export async function loadLiveOdsForDay(db: Db, employeeId: number, date: Date): Promise<LiveOdTimes[]> {
  return db.onDutyRequest.findMany({
    where: { employeeId, fromDate: date, durationType: LIVE_OD, odOutAt: { not: null } },
    select: LIVE_SELECT,
    orderBy: { odOutAt: 'asc' },
  });
}

/** HH:MM of a stored IST wall-clock time. */
export function wallHm(d: Date | null | undefined): string {
  if (!d) return '—';
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

/**
 * How the live ODs of a day change its out time and worked minutes.
 * Pure, so the rule is testable without a database.
 *
 * `dayOver`: the day is in the past, so an OD that is still open with no
 * punch-out ended at OD out.
 */
export function applyLiveOdToDay(
  inTime: Date | null,
  outTime: Date | null,
  ods: LiveOdTimes[],
  dayOver: boolean,
): { outTime: Date | null; awayMinutes: number; changed: boolean } {
  let out = outTime;
  let away = 0;
  if (!inTime) return { outTime, awayMinutes: 0, changed: false };
  for (const od of ods) {
    if (od.status === 'approved' || !od.odOutAt) continue;
    const odOut = od.odOutAt.getTime();
    // Ended on the OD: punched out while on it, or never came back.
    const endedOnOd =
      od.odEndedBy === 'punch_out' ||
      (od.odInAt == null && (out != null ? out.getTime() >= odOut : dayOver)) ||
      (od.odInAt != null && out != null && od.odInAt.getTime() >= out.getTime());
    if (endedOnOd) {
      if (out == null || out.getTime() > odOut) out = new Date(odOut);
      continue;
    }
    // Came back (End OD) and the day went on: the time away is not worked.
    if (od.odInAt != null && out != null && od.odInAt.getTime() < out.getTime()) {
      away += Math.max(0, Math.round((od.odInAt.getTime() - odOut) / 60000));
    }
  }
  const changed = (out?.getTime() ?? null) !== (outTime?.getTime() ?? null) || away > 0;
  return { outTime: out, awayMinutes: away, changed };
}

/**
 * Closes the day's open live OD on a punch-out that came after it started
 * (web, app or biometric — every source reaches reconcileAttendanceDay).
 * Returns the ODs it closed so the caller can tell the approvers.
 */
export async function closeOpenLiveOdOnPunchOut(db: Db, ods: LiveOdTimes[], outTime: Date | null): Promise<LiveOdTimes[]> {
  if (!outTime) return [];
  const closed: LiveOdTimes[] = [];
  for (const od of ods) {
    // Only an OD that is still on: not ended, not closed at day end, not rejected while on.
    if (od.odInAt != null || od.odEndedBy != null || !od.odOutAt || outTime.getTime() <= od.odOutAt.getTime()) continue;
    const res = await db.onDutyRequest.updateMany({
      where: { id: od.id, odInAt: null, odEndedBy: null },
      data: { odInAt: outTime, odEndedBy: 'punch_out' },
    });
    if (res.count > 0) {
      od.odInAt = outTime;
      od.odEndedBy = 'punch_out';
      closed.push(od);
    }
  }
  return closed;
}

/** Mail / in-app message to the approvers set in the On-Duty approval flow. Never throws. */
export async function notifyLiveOd(odId: number, event: 'started' | 'ended'): Promise<void> {
  try {
    const od = await prisma.onDutyRequest.findUnique({
      where: { id: odId },
      select: {
        id: true, employeeId: true, fromDate: true, odOutAt: true, odInAt: true, odEndedBy: true, purpose: true, location: true,
        startGeo: true, startDistanceM: true, endGeo: true, endDistanceM: true, site: { select: { name: true } },
      },
    });
    if (!od) return;
    const day = od.fromDate.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
    const period =
      event === 'started'
        ? `${day} · OD out ${wallHm(od.odOutAt)} (OD started)`
        : `${day} · OD out ${wallHm(od.odOutAt)} – OD in ${wallHm(od.odInAt)}${od.odEndedBy === 'punch_out' ? ' (punched out on OD)' : ' (OD ended)'}`;
    const geoVerdict = event === 'started' ? od.startGeo : od.endGeo;
    const geoNote = geoNeedsAttention(geoVerdict) ? ` · ⚠ ${geoLabel(geoVerdict, event === 'started' ? od.startDistanceM : od.endDistanceM, od.site?.name ?? od.location)}` : '';
    await notifyEssRequest({
      kind: 'ON_DUTY',
      action: 'SUBMITTED',
      employeeId: od.employeeId,
      requestId: od.id,
      period,
      // An approver should hear about a location that does not add up right away.
      reason: `${od.purpose} — ${od.location}${geoNote}`,
      linkPath: `/approvals/workforce/on-duty?open=${od.id}`,
    });
  } catch (err) {
    console.error(`[live-od] notify ${event} failed for OD ${odId}`, err);
  }
}
