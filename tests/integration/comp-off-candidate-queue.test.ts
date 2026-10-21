import { describe, it, expect } from 'vitest';
import { prisma } from '@/lib/prisma';
import { upsertDailyAttendanceWithHistory } from '@/lib/attendanceHistory';

/**
 * Weekly-off / holiday work by an employee who is NOT OT-eligible must reach
 * the OT approval queue (0 OT minutes) so HR can settle it as comp-off.
 * Everything runs inside one transaction that is rolled back at the end —
 * nothing is persisted to the shared dev DB.
 */
const ROLLBACK = new Error('rollback');
const DAY = new Date('2030-12-01T00:00:00Z'); // a far-future Sunday: no real row can exist

async function ineligibleEmployeeId(): Promise<number | null> {
  const jobs = await prisma.jobInfo.findMany({
    where: { effectiveTo: null, overtimeAllowed: false, employee: { deletedAt: null, status: 'active' } },
    select: { employeeId: true },
    take: 1,
  });
  return jobs[0]?.employeeId ?? null;
}

describe('comp-off candidates reach the OT approval queue', () => {
  it('queues, keeps, and un-queues a weekly-off day as the worked hours change', async () => {
    const employeeId = await ineligibleEmployeeId();
    if (!employeeId) return; // no OT-ineligible employee in this database — nothing to exercise

    const actor = { userId: null, changedBySource: 'biometric' };
    const seen: Record<string, unknown> = {};

    await prisma
      .$transaction(
        async (tx) => {
          const read = () =>
            tx.dailyAttendance.findUnique({
              where: { employeeId_date: { employeeId, date: DAY } },
              select: { otApprovalStatus: true, otApprovalStage: true, otMinutesCalculated: true },
            });
          const base = { status: 'Present', otMinutesCalculated: 0, isWeeklyOffWorked: true };

          // 9 hours on a weekly off → queued for approval with no OT minutes.
          await upsertDailyAttendanceWithHistory(tx, employeeId, DAY, { ...base, workingMinutes: 540 }, actor);
          seen.queued = await read();

          // A manager's approval must survive a re-sync of the same day.
          await tx.dailyAttendance.update({
            where: { employeeId_date: { employeeId, date: DAY } },
            data: { otApprovalStatus: 'pending_hr' },
          });
          await upsertDailyAttendanceWithHistory(tx, employeeId, DAY, { ...base, workingMinutes: 540 }, actor);
          seen.resynced = await read();

          // Shortened below the policy minimum → off the queue.
          await upsertDailyAttendanceWithHistory(tx, employeeId, DAY, { ...base, workingMinutes: 60 }, actor);
          seen.shortened = await read();

          throw ROLLBACK;
        },
        { timeout: 60000, maxWait: 20000 }
      )
      .catch((err) => {
        if (err !== ROLLBACK) throw err;
      });

    expect(seen.queued).toMatchObject({ otApprovalStatus: expect.stringMatching(/^pending/), otMinutesCalculated: 0 });
    expect(seen.resynced).toMatchObject({ otApprovalStatus: 'pending_hr' });
    expect(seen.shortened).toMatchObject({ otApprovalStatus: null });
  });
});
