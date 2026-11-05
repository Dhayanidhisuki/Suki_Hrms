/**
 * Interview Schedule [id] — GET, PUT (update), DELETE, PATCH (status change).
 * BRD §5.7, §5.9.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { interviewScheduleUpdateSchema } from '@/lib/validations/recruitment';
import { EVT } from '@/lib/recruitment/mailer';
import { sendInterviewEmails } from '@/lib/recruitment/interview-mail';
import { modeProblem, resolveInterviewPlace, scheduleTimeProblem } from '@/lib/recruitment/interview-rules';

const include = {
  candidate: { select: { id: true, applicationNo: true, firstName: true, lastName: true, mobile: true, email: true } },
  interviewLevel: { select: { id: true, levelName: true, levelCode: true } },
  interviewType: { select: { id: true, typeName: true, typeCode: true } },
  interviewer: { select: { id: true, firstName: true, lastName: true } },
  unit: { select: { id: true, name: true } },
  evaluations: { include: { criteria: { select: { id: true, criteriaName: true } } } },
  evaluationSummary: true,
} as const;

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const record = await prisma.interviewSchedule.findUnique({ where: { id: parseInt(id) }, include });
  if (!record) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return NextResponse.json(record);
}

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await request.json();
  const parsed = interviewScheduleUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }
  if (parsed.data.status === 'Completed') {
    return NextResponse.json({ error: 'An interview is completed by submitting its evaluation.' }, { status: 400 });
  }
  const before = await prisma.interviewSchedule.findUnique({ where: { id: parseInt(id) }, select: { scheduledDate: true, startTime: true, endTime: true, mode: true, locationOrLink: true, unitId: true, meetingSpot: true, status: true } });
  if (!before) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  // Same place and time rules as a new interview, checked against what the row would become.
  const wouldBe = {
    mode: parsed.data.mode ?? before.mode,
    locationOrLink: parsed.data.locationOrLink !== undefined ? parsed.data.locationOrLink : before.locationOrLink,
    unitId: parsed.data.unitId !== undefined ? parsed.data.unitId : before.unitId,
    meetingSpot: parsed.data.meetingSpot !== undefined ? parsed.data.meetingSpot : before.meetingSpot,
  };
  const reschedules = parsed.data.scheduledDate || parsed.data.startTime || parsed.data.endTime !== undefined || parsed.data.mode || parsed.data.unitId !== undefined || parsed.data.locationOrLink !== undefined || parsed.data.meetingSpot !== undefined;
  let data: Record<string, unknown> = parsed.data;
  if (reschedules) {
    const problem = modeProblem(wouldBe) ?? scheduleTimeProblem({
      scheduledDate: parsed.data.scheduledDate ?? before.scheduledDate,
      startTime: parsed.data.startTime ?? before.startTime,
      endTime: parsed.data.endTime !== undefined ? parsed.data.endTime : before.endTime,
    });
    if (problem) return NextResponse.json({ error: problem }, { status: 400 });
    const place = await resolveInterviewPlace(wouldBe, request);
    if ('error' in place) return NextResponse.json({ error: place.error }, { status: 400 });
    data = { ...parsed.data, ...place };
  }

  const record = await prisma.interviewSchedule.update({
    where: { id: parseInt(id) },
    data,
    include,
  });
  // A changed date / time / place of a live interview is a reschedule → tell both people.
  const moved = record.status !== 'Completed' && record.status !== 'Cancelled' &&
    (before.scheduledDate.getTime() !== record.scheduledDate.getTime() || before.startTime !== record.startTime || (before.locationOrLink ?? '') !== (record.locationOrLink ?? ''));
  if (moved) await sendInterviewEmails(record.id, EVT.INTERVIEW_RESCHEDULED, 'Auto', Number(request.headers.get('x-user-id')) || null);
  return NextResponse.json(record);
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  // Quick status change (e.g. mark Completed, Cancelled)
  const { id } = await params;
  const { status } = await request.json();
  // 'Completed' is set only by submitting the evaluation (…/evaluate).
  if (!['Pending', 'Scheduled', 'Cancelled'].includes(status)) {
    return NextResponse.json({ error: 'Invalid status' }, { status: 400 });
  }
  const record = await prisma.interviewSchedule.update({
    where: { id: parseInt(id) },
    data: { status },
    include,
  });
  return NextResponse.json(record);
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const done = await prisma.interviewEvaluationSummary.count({ where: { scheduleId: parseInt(id) } });
  if (done > 0) {
    return NextResponse.json({ error: 'An evaluated interview is part of the audit trail and cannot be deleted.' }, { status: 409 });
  }
  await prisma.interviewSchedule.delete({ where: { id: parseInt(id) } });
  return NextResponse.json({ message: 'Deleted' }, { status: 200 });
}
