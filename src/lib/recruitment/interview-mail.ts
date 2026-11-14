/**
 * Interview notices: the schedule / reschedule / reminder messages go to both
 * the candidate and the interviewer (BRD §13), built from the schedule itself.
 * The interviewer also gets an in-app notification (the bell), so an employee
 * who never opens their mailbox still sees the assignment. The in-app row links
 * to My Interviews (/ess/my-interviews), which needs no HR permission.
 */

import { prisma } from '@/lib/prisma';
import { createInAppRow } from '@/lib/platform/notification/inapp';
import { EVT, employeeEmail, fmtDate, sendRecruitmentEmail } from './mailer';
import { jdAttachmentForCandidate } from './jd-attachment';

/** {{JDNote}} when the role's job description is attached; empty (the line drops out) when JD Master has none. */
export const JD_NOTE = 'The job description for this role is attached — please go through it to prepare for the interview.';

type InterviewEvent = typeof EVT.INTERVIEW_SCHEDULED | typeof EVT.INTERVIEW_RESCHEDULED | typeof EVT.INTERVIEW_REMINDER;
export type InterviewerNotice = 'assigned' | 'rescheduled' | 'reminder' | 'evaluation-pending';

const loadSchedule = (scheduleId: number) =>
  prisma.interviewSchedule.findUnique({
    where: { id: scheduleId },
    include: {
      candidate: { select: { firstName: true, lastName: true } },
      interviewLevel: { select: { levelName: true } },
      interviewType: { select: { typeName: true } },
      interviewer: { select: { id: true, firstName: true, lastName: true, companyId: true } },
    },
  });
type LoadedSchedule = NonNullable<Awaited<ReturnType<typeof loadSchedule>>>;

/** Online → the meeting link; In-person → the venue; Phone → a call. Each email row only shows when it has a value. */
export function modeVars(mode: string, locationOrLink: string | null): Record<string, string> {
  const where = (locationOrLink ?? '').trim();
  const online = /online|video|virtual/i.test(mode);
  const phone = /phone|call/i.test(mode);
  return {
    InterviewMode: online ? 'Online (video call)' : phone ? 'Phone call' : 'In person',
    JoinLink: online ? where : '',
    Venue: !online && !phone ? where : '',
    ModeNote: online
      ? 'Please join using the meeting link a few minutes before the start time, from a quiet place with a working camera and microphone.'
      : phone
        ? 'You will receive a call on your registered mobile number at the scheduled time.'
        : 'Please carry a photo ID and reach the venue 10 minutes before the start time.',
  };
}

const scheduleVars = (s: LoadedSchedule) => ({
  InterviewLevel: s.interviewLevel.levelName,
  InterviewType: s.interviewType.typeName,
  InterviewDate: fmtDate(s.scheduledDate),
  InterviewTime: `${s.startTime}${s.endTime ? ` – ${s.endTime}` : ''}`,
  InterviewerName: `${s.interviewer.firstName} ${s.interviewer.lastName}`.trim(),
  MeetingLink: s.locationOrLink ?? (s.mode === 'Phone' ? 'By phone' : ''),
  ...modeVars(s.mode, s.locationOrLink),
});

const NOTICE: Record<InterviewerNotice, { code: string; title: (who: string) => string }> = {
  assigned: { code: 'RECRUIT_INTERVIEW_ASSIGNED', title: (who) => `Interview assigned — ${who}` },
  rescheduled: { code: 'RECRUIT_INTERVIEW_RESCHEDULED', title: (who) => `Interview rescheduled — ${who}` },
  reminder: { code: 'RECRUIT_INTERVIEW_REMINDER', title: (who) => `Interview tomorrow — ${who}` },
  'evaluation-pending': { code: 'RECRUIT_EVALUATION_PENDING', title: (who) => `Evaluation pending — ${who}` },
};

/** In-app notification for the interviewer. Never throws. */
export async function notifyInterviewerInApp(scheduleId: number, kind: InterviewerNotice, loaded?: LoadedSchedule | null): Promise<void> {
  try {
    const s = loaded ?? (await loadSchedule(scheduleId));
    if (!s?.interviewer.companyId) return;
    const who = `${s.candidate.firstName} ${s.candidate.lastName}`.trim();
    await createInAppRow({
      companyId: s.interviewer.companyId,
      recipientEmpId: s.interviewer.id,
      eventCode: NOTICE[kind].code,
      title: NOTICE[kind].title(who),
      body: `${s.interviewLevel.levelName} · ${s.interviewType.typeName} · ${fmtDate(s.scheduledDate)} ${s.startTime}${s.locationOrLink ? ` · ${s.locationOrLink}` : ''}`,
      linkPath: `/ess/my-interviews?scheduleId=${s.id}`,
      priority: kind === 'evaluation-pending' ? 'HIGH' : 'NORMAL',
    });
  } catch (e) {
    console.error('[recruitment-inapp] interviewer notice', scheduleId, kind, e);
  }
}

export async function sendInterviewEmails(
  scheduleId: number,
  event: InterviewEvent,
  triggeredBy: 'Auto' | 'Manual' | 'Reminder' = 'Auto',
  createdById: number | null = null,
): Promise<void> {
  const s = await loadSchedule(scheduleId);
  if (!s) return;
  const vars = scheduleVars(s);

  // Candidate — a new or moved interview carries the role's JD from JD Master, to prepare with.
  const jd = event === EVT.INTERVIEW_REMINDER ? null : await jdAttachmentForCandidate(s.candidateId);
  await sendRecruitmentEmail({
    candidateId: s.candidateId,
    event,
    vars: { ...vars, JDNote: jd ? JD_NOTE : '' },
    ...(jd ? { attachments: [jd] } : {}),
    triggeredBy,
    createdById,
  });

  // Interviewer — their own message, addressed to them about the candidate.
  const to = await employeeEmail(s.interviewer.id);
  if (to) {
    const interviewerEvent =
      event === EVT.INTERVIEW_RESCHEDULED ? EVT.INTERVIEWER_RESCHEDULED
      : event === EVT.INTERVIEW_REMINDER ? EVT.INTERVIEWER_REMINDER
      : EVT.INTERVIEWER_ASSIGNED;
    await sendRecruitmentEmail({ candidateId: s.candidateId, event: interviewerEvent, to, vars, triggeredBy, createdById });
  }
  await notifyInterviewerInApp(
    scheduleId,
    event === EVT.INTERVIEW_RESCHEDULED ? 'rescheduled' : event === EVT.INTERVIEW_REMINDER ? 'reminder' : 'assigned',
    s,
  );
}
