/**
 * Repeating online courses and learning time (Online Learning BRD FR-42, §6).
 *
 *   A course with `repeatEveryMonths` opens again that many months after the
 *   learner completed it: the run is saved to CourseCycleHistory (when, score,
 *   which video each lesson used), the lessons are cleared, attempts start
 *   afresh (a new retest round, so old attempts stay as history), and the
 *   enrolment moves to the next cycle, due 30 days later. From cycle 2 a video
 *   lesson plays its `repeatUrl` when HR set one — "the repeat may use a
 *   different video, and the history shows which one was taken".
 *   Courses that issue a certificate re-open through the certificate's expiry
 *   instead (automation.ts) and are left alone here.
 *
 *   Learning time: seconds of video actually played and time spent in tests,
 *   per employee per day (India time) — the learning home's weekly hours.
 */

import { prisma } from '@/lib/prisma';
import { notifyCourseEvent } from './courseNotify';

const REPEAT_DUE_DAYS = 30;
const IST_OFFSET_MS = 330 * 60_000;

/** The video a lesson plays in a cycle: the repeat video from cycle 2 on, when set. */
export function lessonVideoUrl(m: { url: string | null; repeatUrl?: string | null }, cycle: number): string | null {
  return cycle > 1 && m.repeatUrl ? m.repeatUrl : m.url;
}

/** The calendar day (India time) a moment falls on, as a UTC-midnight Date for a @db.Date column. */
export function istDay(now: Date): Date {
  return new Date(new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10));
}

/** Adds learning seconds to the employee's day. Fire-and-forget safe: never throws. */
export async function addLearningSeconds(companyId: number, employeeId: number, seconds: number, now = new Date()): Promise<void> {
  const s = Math.round(seconds);
  if (!(s > 0)) return;
  const day = istDay(now);
  try {
    await prisma.courseLearningDay.upsert({
      where: { companyId_employeeId_day: { companyId, employeeId, day } },
      create: { companyId, employeeId, day, seconds: Math.min(s, 86_400) },
      update: { seconds: { increment: Math.min(s, 86_400) } },
    });
  } catch (err) {
    console.warn('[learning/time] could not log learning time:', (err as Error).message);
  }
}

/** Saves the finished run (called when a course completes). Safe to call twice for the same cycle. */
export async function recordCycleHistory(enrollmentId: number, scorePct: number | null): Promise<void> {
  const e = await prisma.courseEnrollment.findUnique({
    where: { id: enrollmentId },
    select: {
      id: true, companyId: true, employeeId: true, courseId: true, cycle: true, completedAt: true,
      course: { select: { modules: { where: { contentType: 'VIDEO' }, orderBy: { sortOrder: 'asc' }, select: { id: true, title: true, url: true, repeatUrl: true } } } },
      progress: { select: { moduleId: true, videoUrl: true } },
    },
  });
  if (!e) return;
  const watched = new Map(e.progress.map((p) => [p.moduleId, p.videoUrl]));
  const videos = e.course.modules.map((m) => ({ moduleId: m.id, title: m.title, url: watched.get(m.id) ?? lessonVideoUrl(m, e.cycle) }));
  await prisma.courseCycleHistory.upsert({
    where: { enrollmentId_cycle: { enrollmentId: e.id, cycle: e.cycle } },
    create: {
      companyId: e.companyId, enrollmentId: e.id, employeeId: e.employeeId, courseId: e.courseId, cycle: e.cycle,
      completedAt: e.completedAt ?? new Date(), scorePct, videosJson: JSON.stringify(videos),
    },
    update: { completedAt: e.completedAt ?? new Date(), scorePct, videosJson: JSON.stringify(videos) },
  });
}

/** Opens repeating courses whose interval has passed. Returns how many enrolments reopened. */
export async function reopenRepeatingCourses(companyId: number, now = new Date()): Promise<number> {
  const due = await prisma.courseEnrollment.findMany({
    where: {
      companyId, status: 'COMPLETED', completedAt: { not: null }, certificateId: null,
      course: { status: 'PUBLISHED', deletedAt: null, repeatEveryMonths: { gt: 0 } },
    },
    select: { id: true, employeeId: true, courseId: true, completedAt: true, cycle: true, course: { select: { repeatEveryMonths: true } } },
  });
  let reopened = 0;
  for (const e of due) {
    const next = new Date(e.completedAt!);
    next.setMonth(next.getMonth() + (e.course.repeatEveryMonths ?? 0));
    if (next > now) continue;
    const dueDate = new Date(istDay(now).getTime() + REPEAT_DUE_DAYS * 86_400_000);
    const progress = await prisma.courseModuleProgress.findMany({ where: { enrollmentId: e.id }, select: { id: true, retestRound: true } });
    await prisma.$transaction([
      ...progress.map((p) => prisma.courseModuleProgress.update({
        where: { id: p.id },
        data: {
          completedAt: null, score: null, attempts: 0, watchPct: 0, watchedSegmentsJson: null, lastPositionSeconds: 0,
          lastWatchAt: null, videoDurationSeconds: null, videoUrl: null,
          // A new round: the earlier cycle's attempts stay in the history but no longer count.
          retestRound: p.retestRound + 1,
        },
      })),
      prisma.courseEnrollment.update({
        where: { id: e.id },
        data: { status: 'ENROLLED', progressPct: 0, startedAt: null, completedAt: null, celebratedAt: null, dueDate, cycle: e.cycle + 1 },
      }),
    ]);
    notifyCourseEvent(companyId, 'COURSE_ASSIGNED', { employeeIds: [e.employeeId], courseId: e.courseId, dueDate });
    reopened += 1;
  }
  return reopened;
}

/** Every company with a repeating course — the scheduler's hourly pass. */
export async function reopenRepeatingCoursesAll(now = new Date()): Promise<number> {
  const companies = await prisma.course.findMany({ where: { repeatEveryMonths: { gt: 0 }, deletedAt: null }, select: { companyId: true }, distinct: ['companyId'] });
  let n = 0;
  for (const c of companies) n += await reopenRepeatingCourses(c.companyId, now);
  return n;
}
