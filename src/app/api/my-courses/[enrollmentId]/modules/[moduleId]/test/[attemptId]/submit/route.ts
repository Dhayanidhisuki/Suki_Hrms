/**
 * POST /api/my-courses/[enrollmentId]/modules/[moduleId]/test/[attemptId]/submit
 *   { answers: { [questionId]: number[] } }  — positions as shown on the paper.
 * Grades the attempt on the server (marks, negative marks, exact set for
 * several correct answers; Online Learning BRD FR-16–18) and updates lesson and
 * course progress. Correct answers come back only when the settings allow.
 */

import { NextRequest, NextResponse } from 'next/server';
import { learningAuth, callerEmployeeId } from '@/lib/learning/shared';
import { loadTestContext, submitAttempt } from '@/lib/learning/lessonTest';
import { safeErrorMessage } from '@/lib/safeError';

type Ctx = { params: Promise<{ enrollmentId: string; moduleId: string; attemptId: string }> };

export async function POST(request: NextRequest, { params }: Ctx) {
  try {
    const auth = learningAuth(request);
    if ('error' in auth) return auth.error;
    const me = await callerEmployeeId(auth.companyId, auth.actor);
    if (!me) return NextResponse.json({ error: 'This login has no linked employee record' }, { status: 403 });
    const p = await params;
    const ctx = await loadTestContext(auth.companyId, me, Number(p.enrollmentId), Number(p.moduleId));
    if ('error' in ctx) return NextResponse.json({ error: ctx.error }, { status: ctx.status });
    const body = (await request.json().catch(() => ({}))) as { answers?: unknown };
    const out = await submitAttempt(ctx, Number(p.attemptId), body.answers);
    if ('error' in out) return NextResponse.json({ error: out.error }, { status: out.status });
    return NextResponse.json({
      attemptNumber: out.attemptNumber,
      result: out.result,
      marksObtained: out.grade.marksObtained,
      totalMarks: out.grade.totalMarks,
      scorePct: out.grade.scorePct,
      correct: out.grade.items.filter((i) => i.outcome === 'CORRECT').length,
      wrong: out.grade.items.filter((i) => i.outcome === 'WRONG').length,
      unanswered: out.grade.items.filter((i) => i.outcome === 'UNANSWERED').length,
      passMarkPct: out.passMarkPct,
      attemptsLeft: out.attemptsLeft,
      lessonCompleted: out.lessonCompleted,
      courseCompleted: out.courseCompleted,
      answers: out.answers,
    });
  } catch (err) {
    console.error('[my-courses/test/submit] failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Could not submit the test') }, { status: 500 });
  }
}
