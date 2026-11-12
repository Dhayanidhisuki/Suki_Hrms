/**
 * Late-in after grace, for API routes that list attendance rows but don't
 * already load the shift's grace. One query for the shifts in play plus the
 * company's LOM config; returns a function the route maps its rows through.
 *
 * Same rule as LOM (attendanceCalc.graceFor): the row's shift grace, else the
 * company's "grace minutes exempt", else 0. A row with no shift on record uses
 * the company grace.
 */

import { prisma } from '@/lib/prisma';
import { graceFor, lateAfterGrace } from '@/lib/attendanceCalc';

export async function loadLateAfterGrace(companyId: number | null, shiftMasterIds: Array<number | null | undefined>) {
  const ids = [...new Set(shiftMasterIds.filter((x): x is number => typeof x === 'number'))];
  const [shifts, lom] = await Promise.all([
    ids.length ? prisma.shiftMaster.findMany({ where: { id: { in: ids } }, select: { id: true, graceMinutes: true } }) : Promise.resolve([]),
    companyId ? prisma.lomConfig.findUnique({ where: { companyId }, select: { graceMinutesExempt: true } }) : Promise.resolve(null),
  ]);
  const byId = new Map(shifts.map((s) => [s.id, s]));
  /** Late-in to show for a row: stored late minus its shift's grace. */
  return (lateMinutes: number | null | undefined, shiftMasterId: number | null | undefined) =>
    lateAfterGrace(lateMinutes, graceFor(shiftMasterId != null ? byId.get(shiftMasterId) : null, lom));
}
