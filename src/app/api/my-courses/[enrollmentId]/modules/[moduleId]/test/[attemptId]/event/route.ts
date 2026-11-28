/**
 * POST /api/my-courses/[enrollmentId]/modules/[moduleId]/test/[attemptId]/event
 *   { kind: 'SAVE' | 'EXIT', reason?: TAB_HIDDEN | WINDOW_BLUR | FULLSCREEN_EXIT | NO_FULLSCREEN, answers? }
 * The open test screen saves the answers so far, and reports each time the
 * learner leaves it (Online Learning BRD FR-12, FR-13). At the lesson's exit
 * limit the test is submitted for the learner and flagged for HR; the result
 * comes back in `submitted`.
 */

import { NextRequest, NextResponse } from 'next/server';
import { learningAuth, callerEmployeeId } from '@/lib/learning/shared';
import { loadTestContext, recordTestEvent } from '@/lib/learning/lessonTest';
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
    const body = (await request.json().catch(() => ({}))) as { kind?: unknown; reason?: unknown; answers?: unknown };
    const out = await recordTestEvent(ctx, Number(p.attemptId), body);
    if ('error' in out) return NextResponse.json({ error: out.error }, { status: out.status });
    const s = out.submitted;
    return NextResponse.json({
      screenExits: out.screenExits,
      screenExitLimit: out.screenExitLimit,
      counted: out.counted,
      submitted: s && {
        attemptNumber: s.attemptNumber, result: s.result, marksObtained: s.grade.marksObtained, totalMarks: s.grade.totalMarks,
        scorePct: s.grade.scorePct, correct: s.grade.items.filter((i) => i.outcome === 'CORRECT').length,
        wrong: s.grade.items.filter((i) => i.outcome === 'WRONG').length, unanswered: s.grade.items.filter((i) => i.outcome === 'UNANSWERED').length,
        passMarkPct: s.passMarkPct, attemptsLeft: s.attemptsLeft, lessonCompleted: s.lessonCompleted, courseCompleted: s.courseCompleted,
        answers: s.answers, autoSubmitted: true,
      },
    });
  } catch (err) {
    console.error('[my-courses/test/event] failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Could not save') }, { status: 500 });
  }
}
