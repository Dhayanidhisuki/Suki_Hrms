/**
 * GET  /api/my-courses/[enrollmentId]/modules/[moduleId]/test — the lesson
 *      test's rules, attempts so far, and whether a new attempt can start.
 * POST — start an attempt, or resume the one in progress (same questions,
 *      same deadline). Questions come without answers.
 * Online Learning BRD FR-8, FR-16–18, FR-22. Logic: src/lib/learning/lessonTest.ts.
 */

import { NextRequest, NextResponse } from 'next/server';
import { learningAuth, callerEmployeeId } from '@/lib/learning/shared';
import { loadTestContext, startOrResume, testStatus } from '@/lib/learning/lessonTest';
import { cleanDraftAnswers } from '@/lib/learning/courseTest';
import { safeErrorMessage } from '@/lib/safeError';

type Ctx = { params: Promise<{ enrollmentId: string; moduleId: string }> };

async function context(request: NextRequest, params: Ctx['params']) {
  const auth = learningAuth(request);
  if ('error' in auth) return { response: auth.error };
  const me = await callerEmployeeId(auth.companyId, auth.actor);
  if (!me) return { response: NextResponse.json({ error: 'This login has no linked employee record' }, { status: 403 }) };
  const p = await params;
  const ctx = await loadTestContext(auth.companyId, me, Number(p.enrollmentId), Number(p.moduleId));
  if ('error' in ctx) return { response: NextResponse.json({ error: ctx.error }, { status: ctx.status }) };
  return { ctx };
}

export async function GET(request: NextRequest, { params }: Ctx) {
  try {
    const c = await context(request, params);
    if ('response' in c) return c.response;
    return NextResponse.json(await testStatus(c.ctx));
  } catch (err) {
    console.error('[my-courses/test] GET failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Could not load the test') }, { status: 500 });
  }
}

export async function POST(request: NextRequest, { params }: Ctx) {
  try {
    const c = await context(request, params);
    if ('response' in c) return c.response;
    const out = await startOrResume(c.ctx);
    if ('error' in out) return NextResponse.json({ error: out.error }, { status: out.status });
    return NextResponse.json({
      attemptId: out.attempt.id,
      attemptNumber: out.attempt.attemptNumber,
      startedAt: out.attempt.startedAt,
      deadlineAt: out.attempt.deadlineAt,
      serverNow: new Date(),
      passMarkPct: out.settings.passMarkPct,
      screenExitLimit: out.settings.screenExitLimit,
      // A resumed attempt keeps its exits and the answers saved so far.
      screenExits: out.attempt.screenExits,
      savedAnswers: cleanDraftAnswers(out.attempt.draftAnswersJson ? JSON.parse(out.attempt.draftAnswersJson) : {}),
      questions: out.questions,
    }, { status: 201 });
  } catch (err) {
    console.error('[my-courses/test] POST failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Could not start the test') }, { status: 500 });
  }
}
