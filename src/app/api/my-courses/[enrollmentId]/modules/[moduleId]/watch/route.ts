/**
 * POST /api/my-courses/[enrollmentId]/modules/[moduleId]/watch
 *   { segments: [[start, end], …], positionSeconds, durationSeconds }
 * The video player reports what was actually played (Online Learning BRD
 * FR-6–8). Ranges merge with what is stored, so skips never count and replays
 * never count twice; growth faster than real time allows is not stored (see
 * src/lib/learning/videoWatch.ts). The resume position is always saved. When
 * the watch % reaches the lesson's required % the lesson's test opens; a video
 * without a test completes there and the next lesson opens.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { learningAuth, callerEmployeeId } from '@/lib/learning/shared';
import { moduleLock, refreshEnrollment } from '@/lib/learning/courses';
import { applyWatchReport, parseSegments, watchedSeconds } from '@/lib/learning/videoWatch';
import { addLearningSeconds, lessonVideoUrl } from '@/lib/learning/courseRepeat';
import { companyTestDefaults, moduleSettings } from '@/lib/learning/lessonTest';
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
      select: { id: true, courseId: true, status: true, cycle: true },
    });
    if (!enrollment) return NextResponse.json({ error: 'Enrolment not found' }, { status: 404 });
    const mod = await prisma.courseModule.findFirst({ where: { id: moduleId, courseId: enrollment.courseId }, select: { id: true, contentType: true, requiredWatchPct: true, testGroupId: true, testSettingsJson: true, url: true, repeatUrl: true } });
    if (!mod || mod.contentType !== 'VIDEO') return NextResponse.json({ error: 'Video lesson not found in this course' }, { status: 404 });
    const locked = await moduleLock(enrollmentId, enrollment.courseId, moduleId);
    if (locked) return NextResponse.json({ error: locked }, { status: 409 });

    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const prior = await prisma.courseModuleProgress.findUnique({ where: { enrollmentId_moduleId: { enrollmentId, moduleId } } });
    const now = new Date();
    const out = applyWatchReport(
      { segments: parseSegments(prior?.watchedSegmentsJson), durationSeconds: prior?.videoDurationSeconds ?? null, lastWatchAt: prior?.lastWatchAt ?? null },
      { segments: body.segments, positionSeconds: body.positionSeconds, durationSeconds: body.durationSeconds },
      now,
    );
    const required = moduleSettings(await companyTestDefaults(auth.companyId), mod).requiredWatchPct;
    const reached = out.watchPct >= required;
    // With a lesson test the video only opens the test; the lesson completes when the test is
    // passed (lessonTest.ts) — or here, when a test was already passed before the watch % was reached.
    const testPassed = mod.testGroupId
      ? !!(await prisma.courseTestAttempt.findFirst({ where: { enrollmentId, moduleId, result: 'PASS' }, select: { id: true } }))
      : true;
    const completing = reached && testPassed && !prior?.completedAt;

    // Learning time for the learning home: only newly played seconds count.
    const segmentsBefore = parseSegments(prior?.watchedSegmentsJson);
    if (out.accepted) void addLearningSeconds(auth.companyId, me, watchedSeconds(out.segments) - watchedSeconds(segmentsBefore), now);
    const data = {
      videoUrl: lessonVideoUrl(mod, enrollment.cycle),
      watchedSegmentsJson: JSON.stringify(out.segments),
      watchPct: out.watchPct,
      lastPositionSeconds: out.positionSeconds,
      videoDurationSeconds: out.durationSeconds ? Math.ceil(out.durationSeconds) : null,
      lastWatchAt: out.lastWatchAt,
      ...(completing ? { completedAt: now } : {}),
    };
    await prisma.courseModuleProgress.upsert({
      where: { enrollmentId_moduleId: { enrollmentId, moduleId } },
      create: { enrollmentId, moduleId, ...data },
      update: data,
    });

    const before = enrollment.status;
    // Completion recomputes the course; the first report of a new learner only
    // starts it. Every other report is a position / percent save.
    const updated = completing ? await refreshEnrollment(enrollmentId) : null;
    if (!completing && enrollment.status === 'ENROLLED') {
      await prisma.courseEnrollment.update({ where: { id: enrollmentId }, data: { status: 'IN_PROGRESS', startedAt: now } });
    }
    return NextResponse.json({
      watchPct: out.watchPct,
      requiredWatchPct: required,
      positionSeconds: out.positionSeconds,
      accepted: out.accepted,
      completed: reached && testPassed,
      reachedWatch: reached,
      hasTest: !!mod.testGroupId,
      justCompleted: completing,
      progressPct: updated ? Number(updated.progressPct) : null,
      courseCompleted: !!updated && updated.status === 'COMPLETED' && before !== 'COMPLETED',
    });
  } catch (err) {
    console.error('[my-courses/watch] failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Could not save video progress') }, { status: 500 });
  }
}
