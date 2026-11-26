/**
 * Automatic monthly leave credit. HR no longer has to press "Run Credit" every
 * month: this credits every company through the current month, and a leave
 * type's settings (monthly / quarterly / yearly, carry forward, pay unused
 * days) simply keep being followed until someone edits the Leave Master.
 *
 * It runs shortly after the server starts (catching up anything missed while it
 * was down) and then every day at 02:00 IST, so the credit for a new month — and
 * the lapse of the month before it — lands in the first hours of the 1st.
 * runAnnualLeaveCredit recomputes each balance from scratch, so running it more
 * than once a month is harmless; it just keeps the figures current (Earned Leave
 * included, as attendance months are finalised).
 *
 * Started once per Node server instance from src/instrumentation.ts and guarded
 * on globalThis so dev HMR never starts a second timer; a run still in progress
 * is never overlapped. Disable with LEAVE_CREDIT_SCHEDULER_ENABLED=false.
 */

import { prisma } from './prisma';
import { runAnnualLeaveCredit } from './leaveAccrual';
import { lapseCompOffForCompany } from './compOffCredits';
import { msUntilNextIstHour } from './platform/document/rules';

const RUN_HOUR_IST = 2;
const STARTUP_DELAY_MS = 60_000;
const DAY_MS = 24 * 60 * 60 * 1000;
const IST_OFFSET_MS = 330 * 60 * 1000;

interface SchedulerState {
  timer: NodeJS.Timeout | null;
  running: boolean;
  lastFinishedAt: Date | null;
}

const g = globalThis as unknown as { __leaveCreditScheduler?: SchedulerState };

async function tick(state: SchedulerState) {
  if (state.running) return;
  state.running = true;
  try {
    // "Today" is an India date — at 02:00 IST on the 1st it is still the 31st in UTC.
    const ist = new Date(Date.now() + IST_OFFSET_MS);
    const year = ist.getUTCFullYear();
    const month = ist.getUTCMonth() + 1;
    const companies = await prisma.company.findMany({ where: { deletedAt: null }, select: { id: true } });
    for (const { id } of companies) {
      try {
        const r = await runAnnualLeaveCredit(id, year, month);
        console.log(`[leave-credit] company ${id}: ${r.employeesProcessed} employee(s), ${r.balancesWritten} balance(s) through ${year}-${String(month).padStart(2, '0')}`);
      } catch (err) {
        console.error(`[leave-credit] company ${id} failed`, err);
      }
      // Comp-off days past their use-by date (Comp-Off Policy > Use within) lapse.
      try {
        const lapsed = await lapseCompOffForCompany(id);
        if (lapsed > 0) console.log(`[leave-credit] company ${id}: ${lapsed} comp-off day(s) lapsed`);
      } catch (err) {
        console.error(`[leave-credit] company ${id} comp-off lapse failed`, err);
      }
    }
  } catch (err) {
    console.error('[leave-credit] run crashed', err);
  } finally {
    state.running = false;
    state.lastFinishedAt = new Date();
  }
}

export function startLeaveCreditScheduler(): void {
  if (g.__leaveCreditScheduler) return;
  if (process.env.LEAVE_CREDIT_SCHEDULER_ENABLED === 'false') {
    console.log('[leave-credit] scheduler disabled by LEAVE_CREDIT_SCHEDULER_ENABLED=false');
    return;
  }

  const state: SchedulerState = { timer: null, running: false, lastFinishedAt: null };
  g.__leaveCreditScheduler = state;

  // Catch up right after start-up…
  const startup = setTimeout(() => void tick(state), STARTUP_DELAY_MS);
  startup.unref?.();

  // …then every day at 02:00 IST.
  const first = setTimeout(() => {
    void tick(state);
    state.timer = setInterval(() => void tick(state), DAY_MS);
    state.timer.unref?.();
  }, msUntilNextIstHour(RUN_HOUR_IST));
  first.unref?.();

  console.log(`[leave-credit] scheduler started: catch-up in 1 min, then daily at 0${RUN_HOUR_IST}:00 IST`);
}
