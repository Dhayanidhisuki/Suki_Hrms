/**
 * Test Review — HR and the reporting manager check every online course test
 * result (Online Learning BRD §5, FR-19–26).
 *
 *   Who: the Learning Roles master's REVIEW rule (Masters → Learning → Learning
 *   Roles); with no saved rules, HR / admin see everyone and a reporting
 *   manager their direct reports. Any one of them can decide alone.
 *   Accept: closes the review. For a passed final test it is what completes
 *   the course (FR-26) — and only then is the linked skill raised (FR-29).
 *   Retest (with a reason): the lesson's attempts start afresh, its video %
 *   goes back to zero and the lesson is locked again until watched and passed.
 *   For a final test, the reviewer picks which lessons to watch again; a
 *   retest of a lesson also reopens a final test that was already passed.
 *   Earlier attempts stay in the history (FR-24).
 */

import type { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import type { PlatformActor } from '@/lib/platform/contracts';
import { learningScope } from './skillFlow';
import { refreshEnrollment } from './courses';
import { notifyRetestOrdered } from './courseNotify';

export type ReviewScope = { all: true } | { all: false; employeeIds: number[] };

/** Who the caller may review — the Learning Roles master's REVIEW rule (skillFlow.learningScope). */
export async function reviewScope(request: NextRequest, companyId: number, actor: PlatformActor): Promise<ReviewScope> {
  return learningScope(request, companyId, actor, 'REVIEW');
}

const scopeWhere = (scope: ReviewScope) => (scope.all ? {} : { employeeId: { in: scope.employeeIds } });

export interface ReviewFilters {
  status?: 'PENDING' | 'ACCEPTED' | 'RETEST_ORDERED' | 'ALL';
  courseId?: number | null;
  employeeId?: number | null;
  result?: 'PASS' | 'FAIL' | null;
  flaggedOnly?: boolean;
}

export async function listReviewRows(companyId: number, scope: ReviewScope, f: ReviewFilters) {
  if (!scope.all && scope.employeeIds.length === 0) return [];
  const modules = f.courseId ? await prisma.courseModule.findMany({ where: { courseId: f.courseId }, select: { id: true } }) : null;
  const rows = await prisma.courseTestAttempt.findMany({
    where: {
      companyId,
      ...scopeWhere(scope),
      result: f.result ? f.result : { in: ['PASS', 'FAIL'] },
      ...(f.status && f.status !== 'ALL' ? { reviewStatus: f.status } : {}),
      ...(f.employeeId ? { employeeId: f.employeeId } : {}),
      ...(modules ? { moduleId: { in: modules.map((m) => m.id) } } : {}),
      ...(f.flaggedOnly ? { flaggedForReview: true } : {}),
    },
    orderBy: [{ submittedAt: 'desc' }],
    take: 500,
    select: {
      id: true, enrollmentId: true, moduleId: true, employeeId: true, attemptNumber: true, round: true, result: true,
      scorePct: true, marksObtained: true, totalMarks: true, passMarkPct: true, watchPctAtStart: true, screenExits: true,
      screenExitsJson: true, autoSubmitted: true, flaggedForReview: true, flagReason: true, submittedAt: true,
      reviewStatus: true, reviewedAt: true, reviewNote: true, reviewedByUserId: true,
    },
  });
  const modIds = [...new Set(rows.map((r) => r.moduleId))];
  const empIds = [...new Set(rows.map((r) => r.employeeId))];
  const enrIds = [...new Set(rows.map((r) => r.enrollmentId))];
  const [mods, emps, enrs] = await Promise.all([
    prisma.courseModule.findMany({ where: { id: { in: modIds } }, select: { id: true, title: true, contentType: true, sortOrder: true, courseId: true, course: { select: { id: true, title: true, code: true } } } }),
    prisma.employee.findMany({ where: { id: { in: empIds }, companyId }, select: { id: true, employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true } }),
    prisma.courseEnrollment.findMany({ where: { id: { in: enrIds } }, select: { id: true, status: true } }),
  ]);
  const modById = new Map(mods.map((m) => [m.id, m]));
  const empById = new Map(emps.map((e) => [e.id, e]));
  const enrById = new Map(enrs.map((e) => [e.id, e]));
  // Lessons a final-test retest can send the learner back to.
  const courseIds = [...new Set(mods.filter((m) => m.contentType === 'FINAL_TEST').map((m) => m.courseId))];
  const lessons = courseIds.length
    ? await prisma.courseModule.findMany({ where: { courseId: { in: courseIds }, contentType: { not: 'FINAL_TEST' } }, orderBy: { sortOrder: 'asc' }, select: { id: true, courseId: true, title: true, contentType: true } })
    : [];
  return rows.map((r) => {
    const m = modById.get(r.moduleId);
    const e = empById.get(r.employeeId);
    let exits: Array<{ at: string; reason: string; counted: boolean }> = [];
    try { exits = JSON.parse(r.screenExitsJson ?? '[]'); } catch { /* none */ }
    return {
      id: r.id,
      enrollmentId: r.enrollmentId,
      employee: e ? { id: e.id, employeeCode: e.employeeCode, oldEmployeeCode: e.oldEmployeeCode, name: `${e.firstName} ${e.lastName ?? ''}`.trim() } : null,
      course: m ? m.course : null,
      lesson: m ? { id: m.id, title: m.title, isFinal: m.contentType === 'FINAL_TEST', isVideo: m.contentType === 'VIDEO' } : null,
      attemptNumber: r.attemptNumber,
      round: r.round,
      result: r.result,
      scorePct: Number(r.scorePct),
      marksObtained: Number(r.marksObtained),
      totalMarks: Number(r.totalMarks),
      passMarkPct: r.passMarkPct,
      watchPct: Number(r.watchPctAtStart),
      screenExits: r.screenExits,
      exitTimes: exits.filter((x) => x.counted || x.reason === 'NO_FULLSCREEN'),
      autoSubmitted: r.autoSubmitted,
      flagged: r.flaggedForReview,
      flagReason: r.flagReason,
      submittedAt: r.submittedAt,
      reviewStatus: r.reviewStatus,
      reviewedAt: r.reviewedAt,
      reviewNote: r.reviewNote,
      courseCompleted: enrById.get(r.enrollmentId)?.status === 'COMPLETED',
      retestLessons: m && m.contentType === 'FINAL_TEST' ? lessons.filter((l) => l.courseId === m.courseId).map((l) => ({ id: l.id, title: l.title })) : [],
    };
  });
}

async function attemptInScope(companyId: number, scope: ReviewScope, attemptId: number) {
  return prisma.courseTestAttempt.findFirst({
    where: { id: attemptId, companyId, ...scopeWhere(scope), result: { in: ['PASS', 'FAIL'] } },
    select: { id: true, enrollmentId: true, moduleId: true, employeeId: true, result: true, reviewStatus: true, round: true },
  });
}

/** Accepts results (one or many — FR-20). Returns how many were accepted and why others were skipped. */
export async function acceptAttempts(companyId: number, scope: ReviewScope, attemptIds: number[], userId: number | null, note: string | null) {
  let accepted = 0;
  const skipped: Array<{ id: number; reason: string }> = [];
  const refresh = new Set<number>();
  for (const id of [...new Set(attemptIds)].slice(0, 500)) {
    const a = await attemptInScope(companyId, scope, id);
    if (!a) { skipped.push({ id, reason: 'Not found or not yours to review' }); continue; }
    if (a.reviewStatus !== 'PENDING') { skipped.push({ id, reason: 'Already reviewed' }); continue; }
    const done = await prisma.courseTestAttempt.updateMany({
      where: { id, reviewStatus: 'PENDING' },
      data: { reviewStatus: 'ACCEPTED', reviewedByUserId: userId, reviewedAt: new Date(), reviewNote: note },
    });
    if (done.count) { accepted += 1; if (a.result === 'PASS') refresh.add(a.enrollmentId); }
  }
  // An accepted final-test pass is what completes the course.
  for (const enrollmentId of refresh) await refreshEnrollment(enrollmentId);
  return { accepted, skipped };
}

/** Puts a lesson back to "not done": new round, video watched again, open attempt voided. */
async function resetLesson(enrollmentId: number, moduleId: number) {
  const prior = await prisma.courseModuleProgress.findUnique({ where: { enrollmentId_moduleId: { enrollmentId, moduleId } }, select: { retestRound: true } });
  const round = (prior?.retestRound ?? 0) + 1;
  const data = { retestRound: round, completedAt: null, score: null, watchPct: 0, watchedSegmentsJson: null, lastPositionSeconds: 0, lastWatchAt: null };
  await prisma.courseModuleProgress.upsert({
    where: { enrollmentId_moduleId: { enrollmentId, moduleId } },
    create: { enrollmentId, moduleId, ...data },
    update: data,
  });
  // An attempt left open in the old round must not be resumed into the new one.
  await prisma.courseTestAttempt.updateMany({ where: { enrollmentId, moduleId, result: 'IN_PROGRESS' }, data: { result: 'FAIL', submittedAt: new Date(), reviewStatus: 'RETEST_ORDERED', flagReason: 'Closed by a retest order' } });
  return round;
}

export async function orderRetest(
  companyId: number,
  scope: ReviewScope,
  input: { attemptId: number; reason: string; lessonIds?: number[] },
  userId: number | null,
): Promise<{ error: string; status: number } | { lessonsReset: number }> {
  const reason = input.reason.trim().slice(0, 500);
  if (!reason) return { error: 'Give the reason for the retest', status: 400 };
  const a = await attemptInScope(companyId, scope, input.attemptId);
  if (!a) return { error: 'Result not found, or not yours to review', status: 404 };
  if (a.reviewStatus === 'RETEST_ORDERED') return { error: 'A retest was already ordered for this result', status: 409 };
  const enrollment = await prisma.courseEnrollment.findFirst({ where: { id: a.enrollmentId, companyId }, select: { id: true, status: true, courseId: true, employeeId: true, course: { select: { title: true } } } });
  if (!enrollment) return { error: 'Enrolment not found', status: 404 };
  if (enrollment.status === 'COMPLETED') return { error: 'The course is already completed — accept the result instead', status: 409 };
  const modules = await prisma.courseModule.findMany({ where: { courseId: enrollment.courseId }, orderBy: { sortOrder: 'asc' }, select: { id: true, title: true, contentType: true } });
  const target = modules.find((m) => m.id === a.moduleId);
  if (!target) return { error: 'Lesson not found', status: 404 };
  const finalMod = modules.find((m) => m.contentType === 'FINAL_TEST');
  // Only a retest ordered on the latest round counts — an older attempt's lesson has moved on.
  const progress = await prisma.courseModuleProgress.findUnique({ where: { enrollmentId_moduleId: { enrollmentId: a.enrollmentId, moduleId: a.moduleId } }, select: { retestRound: true } });
  if ((progress?.retestRound ?? 0) !== a.round) return { error: 'A newer retest is already open for this lesson', status: 409 };

  const lessonIds = target.contentType === 'FINAL_TEST'
    ? [...new Set(input.lessonIds ?? [])].filter((id) => modules.some((m) => m.id === id && m.contentType !== 'FINAL_TEST'))
    : [];
  // What gets reset: the tested lesson; for a final test the chosen lessons too;
  // for a lesson, a final test that was already passed (it must be passed again).
  const reset = new Set<number>([target.id, ...lessonIds]);
  if (target.contentType !== 'FINAL_TEST' && finalMod) {
    const fp = await prisma.courseModuleProgress.findUnique({ where: { enrollmentId_moduleId: { enrollmentId: a.enrollmentId, moduleId: finalMod.id } }, select: { completedAt: true } });
    if (fp?.completedAt) reset.add(finalMod.id);
  }

  const now = new Date();
  await prisma.courseTestAttempt.updateMany({
    where: { enrollmentId: a.enrollmentId, moduleId: a.moduleId, round: a.round, reviewStatus: 'PENDING', result: { in: ['PASS', 'FAIL'] } },
    data: { reviewStatus: 'RETEST_ORDERED', reviewedByUserId: userId, reviewedAt: now, reviewNote: reason },
  });
  await prisma.courseTestAttempt.updateMany({
    where: { id: a.id },
    data: { reviewStatus: 'RETEST_ORDERED', reviewedByUserId: userId, reviewedAt: now, reviewNote: reason },
  });
  for (const moduleId of reset) {
    const round = await resetLesson(a.enrollmentId, moduleId);
    await prisma.courseRetest.create({
      data: {
        companyId, enrollmentId: a.enrollmentId, moduleId, round, attemptId: moduleId === a.moduleId ? a.id : null, reason,
        lessonIdsJson: moduleId === a.moduleId && lessonIds.length ? JSON.stringify(lessonIds) : null, orderedByUserId: userId,
      },
    });
  }
  await refreshEnrollment(a.enrollmentId);
  notifyRetestOrdered(companyId, enrollment.employeeId, {
    courseTitle: enrollment.course.title,
    lessonTitle: target.title,
    reason,
    lessonTitles: modules.filter((m) => lessonIds.includes(m.id) || (m.id === target.id && target.contentType === 'VIDEO')).map((m) => m.title),
  });
  return { lessonsReset: reset.size };
}
