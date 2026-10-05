/**
 * Scheduled-announcement publisher: a DRAFT with scheduledAt in the past is
 * auto-published, same as a manual click (see publishAnnouncement()). Runs
 * in-process every INTERVAL_MS, same pattern as the biometric / visitor-
 * overdue schedulers started from instrumentation.ts.
 */

import { prisma } from '@/lib/prisma';
import { publishAnnouncement } from './publish';

const INTERVAL_MS = 60 * 1000; // scheduling is minute-grained, so a 1min poll is tight enough

export async function runDueAnnouncementScan(): Promise<{ published: number }> {
  const due = await prisma.announcement.findMany({
    where: { status: 'DRAFT', deletedAt: null, scheduledAt: { lte: new Date() } },
    select: { id: true, companyId: true },
    take: 200,
  });

  let published = 0;
  for (const a of due) {
    // userId: null — this is the system, not an admin click.
    const result = await publishAnnouncement(a.id, a.companyId, null);
    if (result.ok) published += 1;
  }
  return { published };
}

export function startAnnouncementScheduler(): void {
  const g = globalThis as unknown as { __announcementSchedulerStarted?: boolean };
  if (g.__announcementSchedulerStarted) return;
  g.__announcementSchedulerStarted = true;

  const tick = () =>
    runDueAnnouncementScan()
      .then(({ published }) => {
        if (published > 0) console.log(`[announcement-scheduler] auto-published ${published}`);
      })
      .catch((err) => console.error('[announcement-scheduler] scan crashed', err));

  const first = setTimeout(tick, 30_000); // let the app settle before the first scan
  first.unref?.();
  const timer = setInterval(tick, INTERVAL_MS);
  timer.unref?.();
  console.log('[announcement-scheduler] started: every 1min');
}
