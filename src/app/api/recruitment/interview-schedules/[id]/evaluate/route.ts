/**
 * Interview Evaluation submit — POST /api/recruitment/interview-schedules/:id/evaluate
 * BRD §5.11, §5.12. Submits per-criteria scores, calculates weighted total,
 * creates a summary with Pass/Fail/Hold/Re-interview recommendation.
 *
 * Also marks the schedule as "Completed" and moves the candidate:
 *   Select / Pass   → DOCUMENT_VERIFICATION
 *   Next Level      → INTERVIEW_LEVEL_(n+1)  (awaiting the next round)
 *   Re-interview    → stays in the interview stage (schedule again)
 *   Hold            → ON_HOLD
 *   Reject / Fail   → REJECTED (+ rejection email, BRD §10.4)
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { evaluationSubmitSchema } from '@/lib/validations/recruitment';
import { interviewLevelCode, setCandidateStatus } from '@/lib/recruitment/status-transitions';
import { triggerRejectionEmail } from '@/lib/recruitment/email-automation';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const scheduleId = parseInt(id);
  const body = await request.json();
  const parsed = evaluationSubmitSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  const schedule = await prisma.interviewSchedule.findUnique({
    where: { id: scheduleId },
    include: { candidate: true, interviewLevel: true },
  });
  if (!schedule) return NextResponse.json({ error: 'Schedule not found' }, { status: 404 });

  // Parse the process snapshot to get weightage per criteria
  let snapshot: { criteria: Array<{ criteriaId: number; maxScore: number; weightage: number; passingScore: number }> } = { criteria: [] };
  try {
    snapshot = JSON.parse(schedule.processSnapshot ?? '{}');
  } catch { /* empty snapshot */ }

  const weightMap = new Map(snapshot.criteria.map((c) => [c.criteriaId, c]));

  // Calculate totals
  let totalScore = 0;
  let maxPossible = 0;
  let weightedScore = 0;
  let totalWeight = 0;

  for (const ev of parsed.data.evaluations) {
    const cfg = weightMap.get(ev.criteriaId);
    const max = cfg?.maxScore ?? ev.maxScore;
    const weight = cfg?.weightage ?? 0;
    totalScore += ev.score;
    maxPossible += max;
    weightedScore += (ev.score / max) * weight;
    totalWeight += weight;
  }

  // No weightages in the snapshot (process master left them blank) → every
  // criterion counts equally; otherwise full marks used to score 0% and Fail.
  const normalizedWeighted =
    totalWeight > 0
      ? (weightedScore / totalWeight) * 100
      : parsed.data.evaluations.length > 0
        ? (parsed.data.evaluations.reduce((sum, ev) => sum + ev.score / ((weightMap.get(ev.criteriaId)?.maxScore ?? ev.maxScore) || 1), 0) / parsed.data.evaluations.length) * 100
        : 0;

  // Determine result based on passing score
  const passingScore = snapshot.criteria[0]?.passingScore ?? 70;
  const result = normalizedWeighted >= passingScore ? 'Pass' : 'Fail';

  // Determine recommendation
  let recommendation = parsed.data.recommendation ?? '';
  if (!recommendation) {
    recommendation = result === 'Pass' ? 'Select' : 'Reject';
  }

  // Submit evaluations + create summary in a transaction
  await prisma.$transaction(async (tx) => {
    // Delete any existing evaluations for this schedule (re-evaluation case)
    await tx.interviewEvaluation.deleteMany({ where: { scheduleId } });
    await tx.interviewEvaluationSummary.deleteMany({ where: { scheduleId } });

    // Create new evaluations
    for (const ev of parsed.data.evaluations) {
      await tx.interviewEvaluation.create({
        data: {
          scheduleId,
          criteriaId: ev.criteriaId,
          score: ev.score,
          maxScore: ev.maxScore,
          remarks: ev.remarks ?? null,
          submittedAt: new Date(),
        },
      });
    }

    // Create summary
    await tx.interviewEvaluationSummary.create({
      data: {
        scheduleId,
        totalScore,
        weightedScore: normalizedWeighted,
        result,
        recommendation,
        strengths: parsed.data.strengths ?? null,
        weaknesses: parsed.data.weaknesses ?? null,
        finalRemarks: parsed.data.finalRemarks ?? null,
      },
    });

    // Mark schedule as completed
    await tx.interviewSchedule.update({
      where: { id: scheduleId },
      data: { status: 'Completed' },
    });

    // Log the evaluation itself (stage-neutral)
    await tx.candidateActivityLog.create({
      data: {
        candidateId: schedule.candidateId,
        action: `Interview evaluated — ${schedule.interviewLevel?.levelName ?? ''} (${result})`,
        remarks: `Score: ${normalizedWeighted.toFixed(1)}% · ${recommendation}`,
      },
    });

    // Move the candidate according to the recommendation
    const levelName = schedule.interviewLevel?.levelName ?? 'Interview';
    const scoreNote = `Score ${normalizedWeighted.toFixed(1)}% · ${recommendation}`;
    switch (recommendation) {
      case 'Select': {
        await setCandidateStatus(schedule.candidateId, 'DOCUMENT_VERIFICATION', {
          action: `Interview passed — ${levelName}`,
          remarks: scoreNote,
        }, tx);
        break;
      }
      case 'Next Level': {
        const completed = await tx.interviewSchedule.count({
          where: { candidateId: schedule.candidateId, status: 'Completed' },
        });
        await setCandidateStatus(schedule.candidateId, interviewLevelCode(completed + 1), {
          action: `Cleared ${levelName} — next interview level`,
          remarks: scoreNote,
        }, tx);
        break;
      }
      case 'Hold': {
        await setCandidateStatus(schedule.candidateId, 'ON_HOLD', {
          action: `On hold after ${levelName}`,
          remarks: scoreNote,
        }, tx);
        break;
      }
      case 'Reject': {
        await setCandidateStatus(schedule.candidateId, 'REJECTED', {
          action: `Rejected at ${levelName}`,
          remarks: scoreNote,
        }, tx);
        break;
      }
      default:
        // 'Re-interview' (or anything custom) keeps the current stage; the
        // schedule is Completed, so the next step becomes "Schedule Interview".
        break;
    }
  });

  // Rejection automation (BRD §10.4) — outside the transaction, never blocks the submit
  if (recommendation === 'Reject' && schedule.candidate?.email) {
    try {
      await triggerRejectionEmail(
        schedule.candidateId,
        schedule.candidate.email,
        `${schedule.candidate.firstName} ${schedule.candidate.lastName}`,
        null,
        null,
      );
    } catch { /* email logging failure must not fail the evaluation */ }
  }

  const updated = await prisma.interviewSchedule.findUnique({
    where: { id: scheduleId },
    include: {
      evaluationSummary: true,
      evaluations: { include: { criteria: { select: { criteriaName: true } } } },
    },
  });

  return NextResponse.json(updated);
}

/**
 * GET — fetch the evaluation form data (snapshot criteria + existing evaluations).
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const scheduleId = parseInt(id);
  const schedule = await prisma.interviewSchedule.findUnique({
    where: { id: scheduleId },
    include: {
      evaluations: { include: { criteria: { select: { id: true, criteriaName: true } } } },
      evaluationSummary: true,
    },
  });
  if (!schedule) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  let snapshot: { criteria: Array<{ criteriaId: number; criteriaName: string; maxScore: number; minScore: number; weightage: number; passingScore: number; ratingScale: string }> } = { criteria: [] };
  try {
    snapshot = JSON.parse(schedule.processSnapshot ?? '{}');
  } catch { /* empty */ }

  return NextResponse.json({
    schedule: {
      id: schedule.id,
      status: schedule.status,
      candidateId: schedule.candidateId,
      interviewLevelId: schedule.interviewLevelId,
      interviewTypeId: schedule.interviewTypeId,
    },
    criteria: snapshot.criteria,
    existingEvaluations: schedule.evaluations,
    summary: schedule.evaluationSummary,
  });
}
