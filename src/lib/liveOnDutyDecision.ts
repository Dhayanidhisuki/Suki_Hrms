/**
 * What an approval decision on a live OD (src/lib/liveOnDuty.ts) does to the
 * attendance. Unlike a date-range OD, the day is not marked 'OnDuty': it keeps
 * its real punches and is re-derived, so the OD time counts once approved and
 * stops counting when rejected or revoked.
 */
import { prisma } from './prisma';
import { reconcileAttendanceDay } from './attendanceMerge';
import { refreshSummaryForDate } from './biometricConversion';
import { LIVE_OD } from './liveOnDuty';

export function isLiveOd(record: { durationType: string | null }): boolean {
  return record.durationType === LIVE_OD;
}

/**
 * Re-derives the OD day after a decision. A rejected OD that is still on is
 * closed first ('rejected'): the location relaxation stops and the employee
 * may start a new OD.
 */
export async function applyLiveOdDecision(
  record: { id: number; employeeId: number; fromDate: Date },
  decision: 'approved' | 'rejected' | 'revoked',
  companyId: number,
  userId: number,
): Promise<void> {
  if (decision !== 'approved') {
    await prisma.onDutyRequest.updateMany({
      where: { id: record.id, odInAt: null, odEndedBy: null },
      data: { odEndedBy: 'rejected' },
    });
  }
  await reconcileAttendanceDay(prisma, record.employeeId, record.fromDate, { companyId, userId });
  await refreshSummaryForDate(record.employeeId, record.fromDate);
}
