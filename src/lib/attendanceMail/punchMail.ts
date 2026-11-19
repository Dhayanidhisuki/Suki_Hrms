/**
 * Rotational-shift employees (JobInfo.shiftAssignmentType = ROTATIONAL) have
 * no fixed day, so a mail at a fixed time can land mid-shift. When HR turns
 * this on (Workforce → Attendance Mail → Rotational shifts), each such
 * employee gets their attendance mail
 *   - N minutes after their punch in  ("Punch in recorded"), and
 *   - M minutes after their punch out (the full day: in, out, worked, OT, LOM),
 * and is left out of the fixed-time employee daily mail.
 *
 * Called from the attendance-mail scheduler every minute. Each mail is
 * claimed in AttendanceMailLog (kind PUNCH_IN / PUNCH_OUT, runKey
 * "<employeeId>:<date>") before it is sent, so it goes once per punch day,
 * across restarts and server instances. Night shifts are covered: the
 * attendance date of a shift that ends after midnight is the day before, so
 * both today's and yesterday's rows are looked at.
 */

import { prisma } from '@/lib/prisma';
import { istWallClock } from '@/lib/attendancePunch';
import { addDays, buildAttendanceRange, isoDate, istToday, totalsOf } from './report';
import { employeeDailyMail } from './templates';
import { deliver, isEmail, rotationalEmployeeIds } from './send';
import type { MailExtra } from './extra';

/** A punch mail more than this late (server was down) is skipped, not sent hours later. */
const CATCH_UP_MINUTES = 180;

export type PunchKind = 'PUNCH_IN' | 'PUNCH_OUT';

/** Is a mail `delayMin` after a punch at `punch` due at `now`? Both IST wall-clock Dates. Exported for tests. */
export function punchMailDue(punch: Date, delayMin: number, now: Date): boolean {
  const dueAt = punch.getTime() + delayMin * 60_000;
  return now.getTime() >= dueAt && now.getTime() - dueAt <= CATCH_UP_MINUTES * 60_000;
}

const isUniqueViolation = (err: unknown) => (err as { code?: string })?.code === 'P2002';

async function claim(companyId: number, kind: PunchKind, employeeId: number, date: Date): Promise<number | null> {
  try {
    const log = await prisma.attendanceMailLog.create({
      data: { companyId, kind, runKey: `${employeeId}:${isoDate(date)}`, reportFrom: date, reportTo: date },
    });
    return log.id;
  } catch (err) {
    if (isUniqueViolation(err)) return null;
    throw err;
  }
}

async function sendOne(companyId: number, kind: PunchKind, employeeId: number, date: Date): Promise<void> {
  const logId = await claim(companyId, kind, employeeId, date);
  if (logId == null) return;
  let status = 'SENT';
  let error: string | null = null;
  let noEmail = 0;
  try {
    const monthStart = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
    const report = await buildAttendanceRange(companyId, monthStart, date, { employeeIds: [employeeId] });
    const e = report.employees[0];
    const cells = e ? report.cells.get(e.id) ?? [] : [];
    const day = cells[cells.length - 1];
    if (!e || !day) {
      status = 'FAILED';
      error = 'No attendance for that day';
    } else if (!e.email || !isEmail(e.email)) {
      status = 'FAILED';
      noEmail = 1;
    } else {
      const body = employeeDailyMail(e, day, totalsOf(cells), nowLabel());
      if (kind === 'PUNCH_IN') {
        body.subject = `Punch in recorded — ${day.inTime ?? ''} · ${fmtDay(day.date)}`;
        body.heading = 'Punch in recorded';
      } else {
        body.subject = `Your shift — ${fmtDay(day.date)} · ${day.label}`;
        body.heading = 'Your shift summary';
      }
      const r = await deliver(companyId, { to: e.email, body });
      if (!r.ok) { status = 'FAILED'; error = r.error ?? 'Send failed'; }
    }
  } catch (err) {
    status = 'FAILED';
    error = err instanceof Error ? err.message : String(err);
  }
  await prisma.attendanceMailLog.update({
    where: { id: logId },
    data: {
      status, sentCount: status === 'SENT' ? 1 : 0, failedCount: status === 'SENT' ? 0 : 1, noEmailCount: noEmail,
      error: error ? error.slice(0, 500) : null, finishedAt: new Date(),
    },
  });
}

const fmtDay = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });

const nowLabel = () => {
  const ist = istWallClock();
  const h = ist.getUTCHours();
  return `${((h + 11) % 12) + 1}:${String(ist.getUTCMinutes()).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'} on ${fmtDay(isoDate(ist))}`;
};

/**
 * One scheduler pass for a company: every rotational employee whose punch-in
 * or punch-out mail is due now and not yet sent. Returns how many were sent
 * (or attempted).
 */
export async function runPunchMails(companyId: number, extra: MailExtra): Promise<number> {
  if (!extra.rotationalPunchEnabled) return 0;
  const ids = await rotationalEmployeeIds(companyId);
  if (!ids.size) return 0;
  const today = istToday();
  const now = istWallClock();
  const rows = await prisma.dailyAttendance.findMany({
    where: {
      employeeId: { in: [...ids] },
      date: { gte: addDays(today, -1), lte: today },
      OR: [{ inTime: { not: null } }, { outTime: { not: null } }],
    },
    select: { employeeId: true, date: true, inTime: true, outTime: true },
  });
  let attempted = 0;
  for (const r of rows) {
    // Punch out first: if both are due (punches synced late), the day mail says it all.
    if (r.outTime && punchMailDue(r.outTime, extra.rotationalPunchOutMinutes, now)) {
      await sendOne(companyId, 'PUNCH_OUT', r.employeeId, r.date);
      attempted++;
    } else if (r.inTime && !r.outTime && punchMailDue(r.inTime, extra.rotationalPunchInMinutes, now)) {
      await sendOne(companyId, 'PUNCH_IN', r.employeeId, r.date);
      attempted++;
    }
  }
  return attempted;
}
