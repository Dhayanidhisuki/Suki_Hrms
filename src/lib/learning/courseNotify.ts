/**
 * E-learning mails / in-app notices (platform notification service):
 *
 *   COURSE_ASSIGNED          HR assigns a course              → employee
 *   LEARNING_PATH_ASSIGNED   HR assigns a learning path       → employee (one mail for the path)
 *   COURSE_COMPLETED         the learner finishes a course    → employee, manager
 *   COURSE_RECERT_DUE        a course certificate is expiring → employee, manager
 *                            and the course is reopened
 *   COURSE_TEST_REVIEW_DUE   a lesson / final test result     → reporting manager, HR, company admin
 *                            waits for review
 *   COURSE_RETEST_ORDERED    HR / the manager ordered a retest → employee
 *   SKILL_SIGNOFF_DUE        a skill needs a practical check  → reporting manager, HR
 *
 * Registered in src/lib/platform/notification/event-registry.ts; wording in
 * Masters → Mail Templates (seeded by scripts/seed-performance-learning-mail.mjs).
 * Fire-and-forget: a mail problem never fails the action.
 */

import { prisma } from '@/lib/prisma';
import { emitPlatformEvent } from '@/lib/platform/events';

export type CourseEventCode = 'COURSE_ASSIGNED' | 'LEARNING_PATH_ASSIGNED' | 'COURSE_COMPLETED' | 'COURSE_RECERT_DUE';

const ymd = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);

export function notifyCourseEvent(
  companyId: number,
  eventCode: CourseEventCode,
  input: { employeeIds: number[]; courseId?: number | null; pathId?: number | null; dueDate?: Date | null; certificateNumber?: string | null },
): void {
  if (input.employeeIds.length === 0) return;
  void (async () => {
    const [course, path] = await Promise.all([
      input.courseId
        ? prisma.course.findFirst({ where: { id: input.courseId, companyId }, select: { title: true, estimatedMinutes: true, isMandatory: true, _count: { select: { modules: true } } } })
        : null,
      input.pathId
        ? prisma.learningPath.findFirst({ where: { id: input.pathId, companyId }, select: { title: true, _count: { select: { courses: true } } } })
        : null,
    ]);
    for (const employeeId of input.employeeIds) {
      await emitPlatformEvent(companyId, eventCode, {
        moduleCode: 'TRDV',
        sourceEntityType: path ? 'LearningPath' : 'Course',
        sourceEntityId: (path ? input.pathId : input.courseId) ?? undefined,
        subjectEmpId: employeeId,
        linkPath: '/ess/my-courses',
        data: {
          Course: {
            Title: course?.title ?? null,
            Path: path?.title ?? null,
            PathCourses: path?._count.courses ?? null,
            Modules: course?._count.modules ?? null,
            Minutes: course?.estimatedMinutes ?? null,
            Mandatory: course ? (course.isMandatory ? 'Yes' : 'No') : null,
            DueDate: ymd(input.dueDate),
            Certificate: input.certificateNumber ?? null,
          },
        },
      });
    }
  })().catch((err) => console.warn(`[learning/notify] ${eventCode} failed:`, (err as Error).message));
}

/** A test result waits for HR / the reporting manager (BRD FR-19, FR-35). Fire-and-forget. */
export function notifyTestReviewDue(companyId: number, employeeId: number, attemptId: number): void {
  void (async () => {
    const a = await prisma.courseTestAttempt.findFirst({
      where: { id: attemptId, companyId },
      select: { attemptNumber: true, result: true, scorePct: true, screenExits: true, moduleId: true, enrollmentId: true },
    });
    if (!a) return;
    const mod = await prisma.courseModule.findUnique({ where: { id: a.moduleId }, select: { title: true, course: { select: { id: true, title: true } } } });
    await emitPlatformEvent(companyId, 'COURSE_TEST_REVIEW_DUE', {
      moduleCode: 'TRDV',
      sourceEntityType: 'CourseTestAttempt',
      sourceEntityId: attemptId,
      subjectEmpId: employeeId,
      linkPath: '/approvals/learning/test-review',
      data: {
        Course: {
          Title: mod?.course.title ?? null,
          Lesson: mod?.title ?? null,
          Result: a.result === 'PASS' ? 'Pass' : 'Fail',
          Score: `${Number(a.scorePct)}%`,
          Attempt: a.attemptNumber,
          ScreenExits: a.screenExits,
        },
      },
    });
  })().catch((err) => console.warn('[learning/notify] COURSE_TEST_REVIEW_DUE failed:', (err as Error).message));
}

/** A retest was ordered — tell the employee what to watch again (BRD FR-23, FR-35). Fire-and-forget. */
export function notifyRetestOrdered(companyId: number, employeeId: number, input: { courseTitle: string; lessonTitle: string; reason: string; lessonTitles: string[] }): void {
  void emitPlatformEvent(companyId, 'COURSE_RETEST_ORDERED', {
    moduleCode: 'TRDV',
    sourceEntityType: 'Course',
    subjectEmpId: employeeId,
    linkPath: '/ess/my-courses',
    data: {
      Course: {
        Title: input.courseTitle,
        Lesson: input.lessonTitle,
        RetestReason: input.reason,
        RetestLessons: input.lessonTitles.length ? input.lessonTitles.join(', ') : null,
      },
    },
  }).catch((err) => console.warn('[learning/notify] COURSE_RETEST_ORDERED failed:', (err as Error).message));
}

/** A practical skill check waits on the shop floor (learning masters 2026-11-28). Fire-and-forget. */
export function notifySignOffDue(companyId: number, employeeId: number, signOffId: number, input: { skill: string; fromLevel: string | null; toLevel: string | null; training: string; scorePct: number | null }): void {
  void emitPlatformEvent(companyId, 'SKILL_SIGNOFF_DUE', {
    moduleCode: 'TRDV',
    sourceEntityType: 'SkillSignOff',
    sourceEntityId: signOffId,
    subjectEmpId: employeeId,
    linkPath: '/approvals/learning/practical-signoff',
    data: {
      Course: {
        Title: input.training,
        Skill: input.skill,
        FromLevel: input.fromLevel,
        ToLevel: input.toLevel,
        Score: input.scorePct != null ? `${input.scorePct}%` : null,
      },
    },
  }).catch((err) => console.warn('[learning/notify] SKILL_SIGNOFF_DUE failed:', (err as Error).message));
}
