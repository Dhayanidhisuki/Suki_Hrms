/**
 * E-learning mails / in-app notices (platform notification service):
 *
 *   COURSE_ASSIGNED          HR assigns a course              → employee
 *   LEARNING_PATH_ASSIGNED   HR assigns a learning path       → employee (one mail for the path)
 *   COURSE_COMPLETED         the learner finishes a course    → employee, manager
 *   COURSE_RECERT_DUE        a course certificate is expiring → employee, manager
 *                            and the course is reopened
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
