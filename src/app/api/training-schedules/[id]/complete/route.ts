/**
 * Close a training schedule — the closed-loop write-back (BRD §5, §50, §51).
 *
 * Business rules enforced:
 *  - Schedule cannot be closed without attendance (§51).
 *  - On COMPLETED: write a TrainingHistory row per attendee, raise the level of
 *    those who passed the session test (or ask for retraining), and emit
 *    TRAINING_COMPLETED.
 *
 * Only touches Learning-owned tables.
 * Never writes to Employee, JobInfo, EmployeeSkill, or payroll tables.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
  learningAuth, auditLearning, notifyLearning, isLearningHrOrAdmin, isScheduleTrainer, callerEmployeeId,
} from '@/lib/learning/shared';
import { applySessionResult } from '@/lib/learning/sessionOutcome';
import { certificateExpiry, nextCertificateNumber } from '@/lib/learning/certificateConfig';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = learningAuth(request);
  if ('error' in auth) return auth.error;
  const { companyId, actor } = auth;
  const { id } = await params;
  const scheduleId = parseInt(id);

  const schedule = await prisma.trainingSchedule.findFirst({
    where: { id: scheduleId, companyId, deletedAt: null },
    include: {
      trainingProgram: true,
      attendances: { where: { deletedAt: null } },
    },
  });
  if (!schedule) return NextResponse.json({ error: 'Schedule not found' }, { status: 404 });

  // Closing writes history, competency levels and certificates for everyone
  // present — only HR / L&D admin or this session's trainer (or co-trainer).
  if (
    !(await isLearningHrOrAdmin(request)) &&
    !(await isScheduleTrainer(companyId, scheduleId, await callerEmployeeId(companyId, actor)))
  ) {
    return NextResponse.json({ error: "Only HR or this session's trainer can close it" }, { status: 403 });
  }

  if (schedule.status === 'CANCELLED') {
    return NextResponse.json({ error: 'A cancelled training cannot be closed' }, { status: 400 });
  }
  // Closing twice would write duplicate history rows and certificates.
  const alreadyClosed = await prisma.trainingHistory.count({ where: { companyId, trainingScheduleId: scheduleId, deletedAt: null } });
  if (alreadyClosed > 0) {
    return NextResponse.json({ error: 'This training is already closed — history has been written for it' }, { status: 409 });
  }

  // Business rule: cannot close without attendance.
  if (schedule.attendances.length === 0) {
    return NextResponse.json({ error: 'Cannot close training without marking attendance' }, { status: 400 });
  }

  // ── Phase 8: §51 enforcement gates ─────────────────────────────────────────
  const policy = await prisma.trainingPolicy.findFirst({
    where: { companyId, isActive: true, deletedAt: null },
    orderBy: { id: 'desc' },
  });

  // Assessment gate: schedule flag, program flag, or policy mandate.
  const assessmentRequired =
    schedule.assessmentRequired ||
    schedule.trainingProgram?.assessmentRequired ||
    policy?.assessmentRequired;
  if (assessmentRequired) {
    const submitted = await prisma.assessmentAttempt.count({
      where: { companyId, deletedAt: null, submittedAt: { not: null }, assessment: { trainingScheduleId: scheduleId } },
    });
    const presentCount = schedule.attendances.filter(
      (a) => a.status === 'PRESENT' || a.status === 'LATE' || a.status === 'PARTIAL'
    ).length;
    if (submitted < presentCount) {
      return NextResponse.json(
        { error: `Assessment required: only ${submitted}/${presentCount} present attendees have submitted` },
        { status: 400 }
      );
    }
  }

  // Feedback gate: schedule flag or policy mandate.
  if (schedule.feedbackRequired || policy?.feedbackRequired) {
    const feedbackCount = await prisma.trainingFeedback.count({
      where: { companyId, trainingScheduleId: scheduleId, deletedAt: null },
    });
    const presentCount = schedule.attendances.filter(
      (a) => a.status === 'PRESENT' || a.status === 'LATE' || a.status === 'PARTIAL'
    ).length;
    if (feedbackCount < presentCount) {
      return NextResponse.json(
        { error: `Feedback required: only ${feedbackCount}/${presentCount} present attendees have submitted` },
        { status: 400 }
      );
    }
  }

  // Minimum attendance % gate (policy): attendees below the threshold are
  // recorded INCOMPLETE rather than blocking closure.
  const minAttendance = policy?.minAttendancePercent ?? null;

  // §36: history completeness — schedule duration + per-attendee share of the
  // recorded cost items (external + schedule cost heads).
  const costAgg = await prisma.trainingCostItem.aggregate({
    where: { companyId, trainingScheduleId: scheduleId, deletedAt: null },
    _sum: { amount: true },
  });
  const totalCost = Number(costAgg._sum.amount ?? 0);
  const attendeeCount = schedule.attendances.length || 1;
  const perAttendeeCost = totalCost > 0 ? Math.round((totalCost / attendeeCount) * 100) / 100 : null;

  const body = await request.json().catch(() => ({}));
  const newStatus = String(body.status ?? 'COMPLETED').toUpperCase();

  // Resolve competency link: plan line → competency, else program has none.
  let competencyId: number | null = null;
  if (schedule.trainingPlanLineId) {
    const line = await prisma.trainingPlanLine.findFirst({
      where: { id: schedule.trainingPlanLineId, companyId },
      select: { competencyId: true },
    });
    competencyId = line?.competencyId ?? null;
  }

  // Certification rule: auto-issue when the schedule or program requires it.
  const certRequired =
    schedule.certificationRequired || schedule.trainingProgram?.certificationRequired;

  // Write a TrainingHistory row per attendee + update competency levels.
  const historyIds: number[] = [];
  const certIds: number[] = [];
  const presentIds: number[] = [];
  for (const att of schedule.attendances) {
    const attended =
      att.status === 'PRESENT' || att.status === 'LATE' || att.status === 'PARTIAL';
    // §51: attendance below the policy minimum does not count as completed.
    const meetsMin =
      minAttendance == null ||
      (att.attendancePercent != null && Number(att.attendancePercent) >= minAttendance);
    const present = attended && meetsMin;
    if (present) presentIds.push(att.employeeId);
    const history = await prisma.trainingHistory.create({
      data: {
        companyId,
        employeeId: att.employeeId,
        trainingScheduleId: schedule.id,
        trainingProgramId: schedule.trainingProgramId,
        programName: schedule.trainingProgram?.name ?? schedule.title ?? 'Training',
        competencyId,
        scheduledDate: schedule.scheduledDate,
        method: schedule.method,
        attendanceStatus: att.status,
        attendancePercent: att.attendancePercent,
        result: present ? 'COMPLETED' : 'INCOMPLETE',
        trainerId: schedule.trainerId,
        venueId: schedule.venueId,
        duration: schedule.duration,
        cost: perAttendeeCost,
        status: newStatus,
      },
    });
    historyIds.push(history.id);

    // Auto-issue a certificate to qualifying attendees when required (§51).
    if (present && certRequired) {
      // Number and default validity follow Masters → Learning → Certificates.
      const issueDate = new Date();
      const expiryDate = await certificateExpiry(companyId, schedule.trainingProgram?.validityMonths, issueDate);
      const cert = await prisma.trainingCertificate.create({
        data: {
          companyId,
          employeeId: att.employeeId,
          trainingScheduleId: schedule.id,
          trainingProgramId: schedule.trainingProgramId,
          certificateNumber: await nextCertificateNumber(companyId, issueDate),
          issueDate,
          expiryDate,
          issuedByUserId: actor.userId,
        },
      });
      certIds.push(cert.id);
      await prisma.trainingHistory.update({
        where: { id: history.id },
        data: { certificateNumber: cert.certificateNumber, certifiedDate: issueDate },
      });
    }

  }

  // Mark schedule as completed.
  const updated = await prisma.trainingSchedule.update({
    where: { id: scheduleId },
    data: { status: newStatus },
  });

  // Attended and passed the session test → level up; tried and not passed → retraining
  // need for approval (src/lib/learning/sessionOutcome.ts). A failure here never
  // undoes the close.
  const outcomes = { RAISED: 0, SIGN_OFF: 0, RETRAINING: 0, NONE: 0 };
  if (newStatus === 'COMPLETED') {
    for (const employeeId of presentIds) {
      try {
        outcomes[await applySessionResult({ companyId, actor, scheduleId, employeeId })] += 1;
      } catch (err) {
        console.warn('[training close] session result failed', scheduleId, employeeId, err);
      }
    }
  }

  await auditLearning(companyId, actor, 'TrainingSchedule', scheduleId, newStatus, schedule, updated, `Closed with ${historyIds.length} history rows, ${certIds.length} certificates`);
  notifyLearning(companyId, 'TRAINING_COMPLETED', {
    moduleCode: 'TRDV',
    sourceEntityType: 'TrainingSchedule',
    sourceEntityId: scheduleId,
    linkPath: '/ess/my-trainings',
    data: { Training: { Id: scheduleId, Program: schedule.trainingProgram?.name ?? '', Attendees: historyIds.length } },
  });

  return NextResponse.json({
    status: newStatus, historyRows: historyIds.length, certificatesIssued: certIds.length,
    levelsRaised: outcomes.RAISED, signOffsWaiting: outcomes.SIGN_OFF, retrainingNeeds: outcomes.RETRAINING,
  });
}
