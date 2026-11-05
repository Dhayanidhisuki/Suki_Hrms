/**
 * Interview Evaluation submit — POST /api/recruitment/interview-schedules/:id/evaluate
 * BRD §4.10–4.11, masters §4. Only the assigned interviewer (the signed-in
 * employee) can submit. Scores are checked against the criteria snapshot taken
 * when the interview was scheduled; the weighted score is calculated here, and
 * the outcome is Pass / Fail / Hold / Re-interview:
 *
 *   - Pass needs the level's minimum passing score AND every criterion that has
 *     a minimum to meet it (a strong overall score does not rescue a failed
 *     minimum).
 *   - An interviewer recommendation that contradicts the calculated Pass/Fail
 *     (e.g. Select after a Fail) needs override remarks, which are logged.
 *   - An evaluation is final: it is never deleted or overwritten. A Re-interview
 *     is a new schedule.
 *
 * Candidate movement:
 *   Pass            → next mandatory level of the candidate's Interview Process
 *                     (INTERVIEW_LEVEL_n), or DOCUMENT_VERIFICATION when none is left
 *   Hold            → ON_HOLD
 *   Reject / Fail   → REJECTED (+ rejection email)
 *   Re-interview    → stays in the interview stage (schedule again)
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { evaluationSubmitSchema } from '@/lib/validations/recruitment';
import { computeScore, getActor, parseSnapshot } from '@/lib/recruitment/interview-rules';
import { applyOutcome, computePassTarget, notifyOutcome, resultForRecommendation } from '@/lib/recruitment/evaluation-outcome';
import { startChain } from '@/lib/recruitment/approval-chain';

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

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
  if (!schedule) return bad('Schedule not found', 404);

  // Evaluator = the assigned interviewer, as the signed-in employee.
  const actor = await getActor(request);
  if (!actor.isSuperAdmin) {
    if (!actor.employeeId) return bad('Your login is not linked to an employee record, so you cannot submit evaluations.', 403);
    if (actor.employeeId !== schedule.interviewerId) return bad('Only the interviewer assigned to this interview can submit its evaluation.', 403);
  }
  if (schedule.status === 'Completed') return bad('This interview has already been evaluated. Schedule a re-interview if another round is needed.', 409);
  if (schedule.status === 'Cancelled') return bad('This interview was cancelled.', 409);

  const snapshot = parseSnapshot(schedule.processSnapshot);
  const evals = parsed.data.evaluations;
  const cfg = new Map(snapshot.criteria.map((c) => [c.criteriaId, c]));

  // Scorecard validation against the snapshot
  if (snapshot.criteria.length > 0) {
    for (const ev of evals) {
      const c = cfg.get(ev.criteriaId);
      if (!c) return bad(`Criteria ${ev.criteriaId} is not part of this interview's scorecard.`);
      if (ev.score < 0 || ev.score > c.maxScore) return bad(`Score for ${c.criteriaName ?? ev.criteriaId} must be between 0 and ${c.maxScore}.`);
      if (c.remarksRequired && !ev.remarks?.trim()) return bad(`Remarks are required for ${c.criteriaName ?? ev.criteriaId}.`);
    }
    if (snapshot.type?.scoreRequired !== false) {
      const scored = new Set(evals.map((e) => e.criteriaId));
      const missing = snapshot.criteria.filter((c) => c.mandatory !== false && !scored.has(c.criteriaId));
      if (missing.length) return bad(`Score every mandatory criterion: ${missing.map((m) => m.criteriaName ?? m.criteriaId).join(', ')}.`);
    }
  }
  if (snapshot.type?.remarksRequired && !parsed.data.finalRemarks?.trim()) {
    return bad('Interviewer remarks are required for this interview type.');
  }

  const score = computeScore(snapshot, evals);

  // Recommendation → outcome
  let recommendation = parsed.data.recommendation?.trim() || '';
  if (!recommendation) recommendation = score.computed === 'Pass' ? 'Next Level' : 'Reject';
  const passing = recommendation === 'Select' || recommendation === 'Next Level';
  // With no scorecard configured for this level/type there is no calculated
  // result to contradict, so the interviewer's recommendation stands as given.
  const hasScorecard = snapshot.criteria.length > 0;
  const overrides = hasScorecard && ((passing && score.computed === 'Fail') || (recommendation === 'Reject' && score.computed === 'Pass'));
  const overrideRemarks = parsed.data.overrideRemarks?.trim() ?? '';
  if (overrides && !overrideRemarks) {
    const why = score.belowMinimum.length ? ` (below the minimum on: ${score.belowMinimum.join(', ')})` : '';
    return bad(`The calculated result is ${score.computed.toUpperCase()} (${score.weightedPercent.toFixed(1)}% against ${score.passingScore}%${why}). To record "${recommendation}" instead, enter override remarks.`);
  }
  if (recommendation === 'Re-interview' && snapshot.level && !snapshot.level.allowReinterview) {
    return bad(`Re-interview is not allowed for ${snapshot.level.levelName}.`);
  }

  // What the recommendation means. When it overrides the calculated result the
  // outcome is held until the override is approved (Recruitment Approval Matrix,
  // process "Override"); `result` stays the calculated one until then.
  const finalResult = resultForRecommendation(recommendation);
  // An Admin's override takes effect at once; anyone else's waits for approval.
  const heldForApproval = overrides && !actor.isRecruitmentAdmin;
  const result = heldForApproval ? score.computed : finalResult;
  const passTarget = !heldForApproval && finalResult === 'Pass'
    ? await computePassTarget(schedule.candidate, schedule.interviewLevelId, recommendation)
    : 'DOCUMENT_VERIFICATION';

  const levelName = schedule.interviewLevel?.levelName ?? 'Interview';
  const scoreNote = `Score ${score.weightedPercent.toFixed(1)}% (pass ${score.passingScore}%) · ${recommendation}`;
  const overrideNote = overrides ? `Override of calculated ${score.computed.toUpperCase()}: ${overrideRemarks}` : null;
  const finalRemarks = [overrideNote && `[${overrideNote}]`, parsed.data.finalRemarks?.trim()].filter(Boolean).join(' ') || null;

  await prisma.$transaction(async (tx) => {
    // Evaluations are append-only — a re-interview is a new schedule.
    for (const ev of evals) {
      await tx.interviewEvaluation.create({
        data: {
          scheduleId,
          criteriaId: ev.criteriaId,
          score: ev.score,
          maxScore: cfg.get(ev.criteriaId)?.maxScore ?? ev.maxScore,
          remarks: ev.remarks ?? null,
          submittedById: actor.employeeId,
          submittedAt: new Date(),
        },
      });
    }

    const summary = await tx.interviewEvaluationSummary.create({
      data: {
        scheduleId,
        totalScore: score.totalScore,
        weightedScore: score.weightedPercent,
        result,
        recommendation,
        strengths: parsed.data.strengths ?? null,
        weaknesses: parsed.data.weaknesses ?? null,
        finalRemarks,
        computedResult: hasScorecard ? score.computed : null,
        overrideStatus: overrides ? (heldForApproval ? 'Pending' : 'Approved') : null,
        overrideRemarks: overrides ? overrideRemarks : null,
        overrideRequestedByUserId: overrides ? actor.userId : null,
      },
    });

    await tx.interviewSchedule.update({ where: { id: scheduleId }, data: { status: 'Completed' } });

    await tx.candidateActivityLog.create({
      data: {
        candidateId: schedule.candidateId,
        action: `Interview evaluated — ${levelName} (${result})`,
        remarks: [scoreNote, overrideNote].filter(Boolean).join(' · '),
        performedById: actor.userId,
      },
    });

    if (heldForApproval) {
      // Hold the candidate where they are and ask for approval.
      await startChain(tx, 'InterviewOverride', summary.id, {
        departmentId: schedule.candidate.departmentId,
        designationId: schedule.candidate.designationId,
      });
      await tx.candidateActivityLog.create({
        data: {
          candidateId: schedule.candidateId,
          action: `Override requested — ${levelName}: calculated ${score.computed.toUpperCase()}, recommended ${recommendation}`,
          remarks: 'Awaiting approval before the candidate moves',
          performedById: actor.userId,
        },
      });
    } else {
      await applyOutcome(tx, { candidateId: schedule.candidateId, result: finalResult, passTarget, levelName, scoreNote, actorUserId: actor.userId });
    }
  });

  // Rejection automation — outside the transaction, never blocks the submit
  if (!heldForApproval) await notifyOutcome(schedule.candidateId, finalResult, passTarget);

  const updated = await prisma.interviewSchedule.findUnique({
    where: { id: scheduleId },
    include: {
      evaluationSummary: true,
      evaluations: { include: { criteria: { select: { criteriaName: true } } } },
    },
  });

  return NextResponse.json({ ...updated, calculated: { result: score.computed, percent: score.weightedPercent, passingScore: score.passingScore, belowMinimum: score.belowMinimum } });
}

/**
 * GET — the evaluation form: scorecard (from the snapshot), candidate/interview
 * header and any existing result.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const scheduleId = parseInt(id);
  const schedule = await prisma.interviewSchedule.findUnique({
    where: { id: scheduleId },
    include: {
      candidate: {
        select: {
          id: true, applicationNo: true, firstName: true, lastName: true,
          department: { select: { name: true } },
          designation: { select: { name: true } },
        },
      },
      interviewLevel: { select: { levelName: true, levelCode: true, allowReinterview: true } },
      interviewType: { select: { typeName: true, remarksRequired: true } },
      interviewer: { select: { id: true, firstName: true, lastName: true } },
      evaluations: { include: { criteria: { select: { id: true, criteriaName: true } } } },
      evaluationSummary: true,
    },
  });
  if (!schedule) return bad('Not found', 404);

  const snapshot = parseSnapshot(schedule.processSnapshot);
  const actor = await getActor(request);

  // A login without HR permission may open only an interview assigned to it.
  if (request.headers.get('x-interviewer-only') === '1' && !(actor.employeeId !== null && actor.employeeId === schedule.interviewerId)) {
    return bad('You can only open interviews assigned to you.', 403);
  }

  return NextResponse.json({
    schedule: {
      id: schedule.id,
      status: schedule.status,
      candidateId: schedule.candidateId,
      interviewLevelId: schedule.interviewLevelId,
      interviewTypeId: schedule.interviewTypeId,
      scheduledDate: schedule.scheduledDate,
      startTime: schedule.startTime,
      candidate: schedule.candidate,
      interviewLevel: schedule.interviewLevel,
      interviewType: schedule.interviewType,
      interviewer: schedule.interviewer,
    },
    canSubmit: actor.isSuperAdmin || (actor.employeeId !== null && actor.employeeId === schedule.interviewerId),
    passingScore: snapshot.level?.minPassingScore ?? snapshot.criteria[0]?.passingScore ?? 70,
    remarksRequired: Boolean(snapshot.type?.remarksRequired),
    criteria: snapshot.criteria,
    existingEvaluations: schedule.evaluations,
    summary: schedule.evaluationSummary,
  });
}
