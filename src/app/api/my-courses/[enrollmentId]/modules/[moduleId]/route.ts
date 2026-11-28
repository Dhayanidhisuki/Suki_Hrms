/**
 * POST /api/my-courses/[enrollmentId]/modules/[moduleId] { answers?: number[] }
 * The learner finishes a module: a content module is marked done; a quiz is
 * graded on the server and only counts as done at or above its pass mark.
 * Modules open in order (an earlier unfinished module → 409). A video is not
 * marked done here — it completes through …/watch at its required watch %.
 * Returns the new progress, and whether the course just completed.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { learningAuth, callerEmployeeId } from '@/lib/learning/shared';
import { gradeQuiz, moduleLock, parseQuiz, refreshEnrollment } from '@/lib/learning/courses';
import { safeErrorMessage } from '@/lib/safeError';

type Ctx = { params: Promise<{ enrollmentId: string; moduleId: string }> };

export async function POST(request: NextRequest, { params }: Ctx) {
  try {
    const auth = learningAuth(request);
    if ('error' in auth) return auth.error;
    const me = await callerEmployeeId(auth.companyId, auth.actor);
    if (!me) return NextResponse.json({ error: 'This login has no linked employee record' }, { status: 403 });
    const p = await params;
    const enrollmentId = Number(p.enrollmentId);
    const moduleId = Number(p.moduleId);

    const enrollment = await prisma.courseEnrollment.findFirst({
      where: { id: enrollmentId, companyId: auth.companyId, employeeId: me, status: { not: 'CANCELLED' } },
      select: { id: true, courseId: true, status: true },
    });
    if (!enrollment) return NextResponse.json({ error: 'Enrolment not found' }, { status: 404 });
    const mod = await prisma.courseModule.findFirst({ where: { id: moduleId, courseId: enrollment.courseId } });
    if (!mod) return NextResponse.json({ error: 'Module not found in this course' }, { status: 404 });
    const locked = await moduleLock(enrollmentId, enrollment.courseId, moduleId);
    if (locked) return NextResponse.json({ error: locked }, { status: 409 });
    if (mod.testGroupId) {
      return NextResponse.json({ error: 'This lesson has a test — take it from the lesson screen' }, { status: 409 });
    }
    if (mod.contentType === 'VIDEO') {
      return NextResponse.json({ error: 'A video lesson completes on its own once enough of it has been watched' }, { status: 409 });
    }

    const body = (await request.json().catch(() => ({}))) as { answers?: unknown };
    const prior = await prisma.courseModuleProgress.findUnique({ where: { enrollmentId_moduleId: { enrollmentId, moduleId } } });

    let result: { passed: boolean; score: number | null; correct?: number; total?: number } = { passed: true, score: null };
    if (mod.contentType === 'QUIZ') {
      const g = gradeQuiz(parseQuiz(mod.quizJson), body.answers);
      result = { passed: g.score >= (mod.passMark ?? 70), score: g.score, correct: g.correct, total: g.total };
    }
    const alreadyDone = !!prior?.completedAt;
    await prisma.courseModuleProgress.upsert({
      where: { enrollmentId_moduleId: { enrollmentId, moduleId } },
      create: {
        enrollmentId, moduleId, attempts: 1,
        completedAt: result.passed ? new Date() : null,
        score: result.score,
      },
      update: {
        attempts: { increment: 1 },
        // A pass is kept; a later failed retry does not undo it. Best score wins.
        ...(result.passed && !alreadyDone ? { completedAt: new Date() } : {}),
        ...(result.score != null && (prior?.score == null || result.score > Number(prior.score)) ? { score: result.score } : {}),
      },
    });
    const before = enrollment.status;
    const updated = await refreshEnrollment(enrollmentId);
    return NextResponse.json({
      ...result,
      passMark: mod.contentType === 'QUIZ' ? mod.passMark ?? 70 : null,
      progressPct: updated ? Number(updated.progressPct) : null,
      courseCompleted: updated?.status === 'COMPLETED' && before !== 'COMPLETED',
    });
  } catch (err) {
    console.error('[my-courses/module] failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Could not save progress') }, { status: 500 });
  }
}

