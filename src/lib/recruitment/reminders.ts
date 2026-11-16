/**
 * Recruitment reminders and offer expiry (BRD §13), run hourly by the
 * in-process scheduler (started from instrumentation.ts).
 *
 *   interview tomorrow   candidate + interviewer        "Interview Reminder"
 *   evaluation pending   interviewer, after the date    "Evaluation Pending"
 *   offer reminder       candidate, N days after send, and the day before it lapses
 *   offer expiry         Sent offers past `validUntil` → Expired (candidate → OFFER_REJECTED)
 *   joining approaching  candidate, 3 days before the joining date of an accepted offer
 *
 * Each reminder is claimed in RecruitmentReminderLog (unique on kind + entity +
 * date) BEFORE it is sent, so it can never go out twice — across hourly runs,
 * dev restarts, or several app instances.
 */

import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { EVT, employeeEmail, fmtDate, sendRecruitmentEmail } from './mailer';
import { notifyInterviewerInApp, sendInterviewEmails } from './interview-mail';
import { setCandidateStatus } from './status-transitions';

const OFFER_REMINDER_AFTER_DAYS = Number(process.env.RECRUITMENT_OFFER_REMINDER_DAYS) || 3;
const JOINING_REMINDER_DAYS_BEFORE = Number(process.env.RECRUITMENT_JOINING_REMINDER_DAYS) || 3;
const DAY = 86_400_000;

/** Midnight UTC of the local calendar date `offsetDays` from today (dates are stored as UTC midnight). */
function dayStart(offsetDays = 0): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate() + offsetDays));
}

/** true when this reminder had not been claimed yet (and is now ours to send). */
async function claim(kind: string, entityType: string, entityId: number, forDate: Date): Promise<boolean> {
  try {
    await prisma.recruitmentReminderLog.create({ data: { kind, entityType, entityId, forDate } });
    return true;
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return false;
    throw e;
  }
}

export interface ReminderRun {
  interviewReminders: number;
  evaluationReminders: number;
  offerReminders: number;
  offersExpired: number;
  joiningReminders: number;
}

export async function runRecruitmentReminders(): Promise<ReminderRun> {
  const out: ReminderRun = { interviewReminders: 0, evaluationReminders: 0, offerReminders: 0, offersExpired: 0, joiningReminders: 0 };
  const today = dayStart(0);
  const tomorrow = dayStart(1);
  const dayAfter = dayStart(2);

  // 1. Interviews happening tomorrow
  const tomorrowsInterviews = await prisma.interviewSchedule.findMany({
    where: { status: { in: ['Scheduled', 'Pending'] }, scheduledDate: { gte: tomorrow, lt: dayAfter } },
    select: { id: true },
  });
  for (const s of tomorrowsInterviews) {
    if (await claim('interview-tomorrow', 'InterviewSchedule', s.id, tomorrow)) {
      await sendInterviewEmails(s.id, EVT.INTERVIEW_REMINDER, 'Reminder');
      out.interviewReminders += 1;
    }
  }

  // 2. Interview date has passed and no evaluation was submitted
  const overdue = await prisma.interviewSchedule.findMany({
    where: { status: 'Scheduled', scheduledDate: { lt: today, gte: new Date(today.getTime() - 30 * DAY) } },
    include: { interviewer: { select: { id: true, firstName: true, lastName: true } }, interviewLevel: { select: { levelName: true } }, interviewType: { select: { typeName: true } } },
  });
  for (const s of overdue) {
    if (!(await claim('evaluation-pending', 'InterviewSchedule', s.id, s.scheduledDate))) continue;
    const to = await employeeEmail(s.interviewer.id);
    if (to) {
      await sendRecruitmentEmail({
        candidateId: s.candidateId,
        event: EVT.EVALUATION_PENDING,
        to,
        vars: {
          InterviewerName: `${s.interviewer.firstName} ${s.interviewer.lastName}`.trim(),
          InterviewLevel: s.interviewLevel.levelName,
          InterviewType: s.interviewType.typeName,
          InterviewDate: fmtDate(s.scheduledDate),
        },
        triggeredBy: 'Reminder',
      });
      out.evaluationReminders += 1;
    }
    await notifyInterviewerInApp(s.id, 'evaluation-pending');
  }

  // 3. Offers: expire the lapsed, remind the quiet
  const sentOffers = await prisma.offerLetter.findMany({ where: { status: 'Sent' }, include: { candidate: { select: { id: true } } } });
  for (const o of sentOffers) {
    if (o.validUntil && o.validUntil.getTime() < today.getTime()) {
      await prisma.offerLetter.update({ where: { id: o.id }, data: { status: 'Expired', expiredAt: new Date() } });
      await setCandidateStatus(o.candidateId, 'OFFER_REJECTED', { action: `Offer Expired — ${o.offerNo}`, remarks: `Not accepted by ${fmtDate(o.validUntil)}` });
      out.offersExpired += 1;
      continue;
    }
    const vars = { OfferNo: o.offerNo, OfferValidUntil: fmtDate(o.validUntil), JoiningDate: fmtDate(o.joiningDate) };
    const sentDay = o.sentAt ? new Date(Date.UTC(o.sentAt.getFullYear(), o.sentAt.getMonth(), o.sentAt.getDate())) : null;
    // Within the last day or two of validity — a window, not one exact date, so a run missed the day
    // before still reminds today. The claim is keyed by the lapse date, so it goes out once.
    const lapsesSoon = o.validUntil && o.validUntil.getTime() >= today.getTime() && o.validUntil.getTime() <= tomorrow.getTime();
    if (lapsesSoon && o.validUntil && (await claim('offer-expiring', 'OfferLetter', o.id, o.validUntil))) {
      await sendRecruitmentEmail({ candidateId: o.candidateId, event: EVT.OFFER_REMINDER, vars, triggeredBy: 'Reminder' });
      out.offerReminders += 1;
    } else if (sentDay && today.getTime() - sentDay.getTime() >= OFFER_REMINDER_AFTER_DAYS * DAY && (await claim('offer-reminder', 'OfferLetter', o.id, sentDay))) {
      await sendRecruitmentEmail({ candidateId: o.candidateId, event: EVT.OFFER_REMINDER, vars, triggeredBy: 'Reminder' });
      out.offerReminders += 1;
    }
  }

  // 4. Joining approaching
  const joinOn = dayStart(JOINING_REMINDER_DAYS_BEFORE);
  const joining = await prisma.offerLetter.findMany({
    // Joining within the next N days (not only exactly N), so a missed run does not skip the reminder.
    where: { status: { in: ['Accepted', 'Closed'] }, acceptedAt: { not: null }, candidate: { convertedEmployeeId: null }, joiningDate: { gte: today, lt: new Date(joinOn.getTime() + DAY) } },
    select: { id: true, candidateId: true, offerNo: true, joiningDate: true },
  });
  for (const o of joining) {
    if (o.joiningDate && (await claim('joining-reminder', 'OfferLetter', o.id, o.joiningDate))) {
      await sendRecruitmentEmail({ candidateId: o.candidateId, event: EVT.JOINING_REMINDER, vars: { OfferNo: o.offerNo, JoiningDate: fmtDate(o.joiningDate) }, triggeredBy: 'Reminder' });
      out.joiningReminders += 1;
    }
  }

  return out;
}

/* ---------------------------------------------------------------- scheduler */

const GLOBAL_KEY = '__recruitmentSchedulerStarted';

/** Starts the hourly run once per server instance (guarded against dev HMR restarts). */
export function startRecruitmentScheduler(): void {
  const g = globalThis as unknown as Record<string, boolean>;
  if (g[GLOBAL_KEY] || process.env.RECRUITMENT_SCHEDULER === 'off') return;
  g[GLOBAL_KEY] = true;

  let warned = false;
  let openingsCheckedOn = '';
  const tick = async () => {
    try {
      const r = await runRecruitmentReminders();
      const total = Object.values(r).reduce((a, b) => a + b, 0);
      if (total > 0) console.log('[recruitment] reminders', JSON.stringify(r));
      warned = false;
    } catch (e) {
      // e.g. the reminder table is not migrated yet — say so once, not every hour.
      if (!warned) console.error('[recruitment] reminder run failed:', e instanceof Error ? e.message : e);
      warned = true;
    }
    // Once a day: the auto job openings check (docs/RECRUITMENT_AUTO_OPENINGS_PLAN_2026-11-13.md).
    const today = new Date().toISOString().slice(0, 10);
    if (openingsCheckedOn !== today && process.env.AUTO_OPENINGS_CHECK !== 'off') {
      openingsCheckedOn = today;
      try {
        const { runAutoOpeningsCheck } = await import('./auto-openings');
        const r = await runAutoOpeningsCheck();
        if (r.created + r.raised + r.lowered + r.cancelled > 0) console.log('[recruitment] auto openings', JSON.stringify(r));
      } catch (e) {
        console.error('[recruitment] auto openings check failed:', e instanceof Error ? e.message : e);
      }
    }
  };
  setTimeout(() => void tick(), 90_000).unref?.();
  setInterval(() => void tick(), 60 * 60_000).unref?.();
}
