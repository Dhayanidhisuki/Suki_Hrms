/**
 * Interview emails: the schedule / reschedule / reminder messages go to both
 * the candidate and the interviewer (BRD §13), built from the schedule itself.
 */

import { prisma } from '@/lib/prisma';
import { EVT, employeeEmail, fmtDate, sendRecruitmentEmail } from './mailer';

export async function sendInterviewEmails(
  scheduleId: number,
  event: typeof EVT.INTERVIEW_SCHEDULED | typeof EVT.INTERVIEW_RESCHEDULED | typeof EVT.INTERVIEW_REMINDER,
  triggeredBy: 'Auto' | 'Manual' | 'Reminder' = 'Auto',
  createdById: number | null = null,
): Promise<void> {
  const s = await prisma.interviewSchedule.findUnique({
    where: { id: scheduleId },
    include: {
      interviewLevel: { select: { levelName: true } },
      interviewType: { select: { typeName: true } },
      interviewer: { select: { id: true, firstName: true, lastName: true } },
    },
  });
  if (!s) return;

  const vars = {
    InterviewLevel: s.interviewLevel.levelName,
    InterviewType: s.interviewType.typeName,
    InterviewDate: fmtDate(s.scheduledDate),
    InterviewTime: `${s.startTime}${s.endTime ? ` – ${s.endTime}` : ''}`,
    InterviewerName: `${s.interviewer.firstName} ${s.interviewer.lastName}`.trim(),
    MeetingLink: s.locationOrLink ?? '',
  };

  // Candidate
  await sendRecruitmentEmail({ candidateId: s.candidateId, event, vars, triggeredBy, createdById });

  // Interviewer — their own message, addressed to them about the candidate.
  const to = await employeeEmail(s.interviewer.id);
  if (to) {
    const interviewerEvent =
      event === EVT.INTERVIEW_RESCHEDULED ? EVT.INTERVIEWER_RESCHEDULED
      : event === EVT.INTERVIEW_REMINDER ? EVT.INTERVIEWER_REMINDER
      : EVT.INTERVIEWER_ASSIGNED;
    await sendRecruitmentEmail({ candidateId: s.candidateId, event: interviewerEvent, to, vars, triggeredBy, createdById });
  }
}
