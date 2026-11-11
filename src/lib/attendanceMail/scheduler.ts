/**
 * Sends the automatic attendance mails at the times HR set on
 * Workforce → Attendance → Attendance Mail. No cron, no deploy step: every
 * minute it reads each company's AttendanceMailSchedule and, for any mail
 * whose IST time has passed today (on one of its days) and that hasn't gone
 * yet, runs it. A changed time takes effect on the next tick.
 *
 * "Hasn't gone yet" is the unique (companyId, kind, send date) row in
 * AttendanceMailLog, so a restart or a second server instance never sends a
 * mail twice. A mail more than CATCH_UP_MINUTES late (server was down, or the
 * time was set to earlier in the day) is skipped for that day rather than
 * arriving hours later.
 *
 * Started once per Node server instance from src/instrumentation.ts and
 * guarded on globalThis. Disable with ATTENDANCE_MAIL_SCHEDULER=off.
 */

import { prisma } from '@/lib/prisma';
import { istWallClock } from '@/lib/attendancePunch';
import { istToday } from './report';
import { isTableMissing, runScheduled, splitList, type MailKind } from './send';

const TICK_MS = 60_000;
const CATCH_UP_MINUTES = 180;

interface State { timer: NodeJS.Timeout | null; running: boolean; warnedMissing?: boolean }
const g = globalThis as unknown as { __attendanceMailScheduler?: State };

const toMin = (t: string) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(t.trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

/** Is `kind` due right now? Exported for unit tests. */
export function isDue(at: string, nowMin: number): boolean {
  const t = toMin(at);
  return t != null && nowMin >= t && nowMin - t <= CATCH_UP_MINUTES;
}

async function tick(state: State) {
  if (state.running) return;
  state.running = true;
  try {
    const rows = await prisma.attendanceMailSchedule.findMany({
      where: { OR: [{ employeeDailyEnabled: true }, { hrDailyEnabled: true }, { weeklyEnabled: true }] },
    });
    if (!rows.length) return;
    const now = istWallClock();
    const nowMin = now.getUTCHours() * 60 + now.getUTCMinutes();
    const dow = String(now.getUTCDay());
    const today = istToday();

    for (const s of rows) {
      const due: MailKind[] = [];
      if (s.hrDailyEnabled && splitList(s.hrDailyDays).includes(dow) && isDue(s.hrDailyTime, nowMin)) due.push('HR_DAILY');
      if (s.employeeDailyEnabled && splitList(s.employeeDailyDays).includes(dow) && isDue(s.employeeDailyTime, nowMin)) due.push('EMP_DAILY');
      if (s.weeklyEnabled && String(s.weeklySendDay) === dow && isDue(s.weeklyTime, nowMin)) due.push('WEEKLY');
      for (const kind of due) {
        try {
          await runScheduled(s.companyId, kind, today);
        } catch (err) {
          console.error(`[attendance-mail] company ${s.companyId} ${kind} failed`, err);
        }
      }
    }
  } catch (err) {
    if (isTableMissing(err)) {
      // Migration 20261111200000_attendance_mail not applied on this database: say so once, then stay quiet.
      if (!state.warnedMissing) console.warn('[attendance-mail] AttendanceMailSchedule table missing — apply migration 20261111200000_attendance_mail; no mails until then');
      state.warnedMissing = true;
    } else {
      console.error('[attendance-mail] tick crashed', err);
    }
  } finally {
    state.running = false;
  }
}

export function startAttendanceMailScheduler(): void {
  if (g.__attendanceMailScheduler) return;
  if (process.env.ATTENDANCE_MAIL_SCHEDULER === 'off') {
    console.log('[attendance-mail] scheduler disabled by ATTENDANCE_MAIL_SCHEDULER=off');
    return;
  }
  const state: State = { timer: null, running: false };
  g.__attendanceMailScheduler = state;
  state.timer = setInterval(() => void tick(state), TICK_MS);
  state.timer.unref?.();
  console.log('[attendance-mail] scheduler started: checks every minute against Workforce → Attendance Mail');
}
