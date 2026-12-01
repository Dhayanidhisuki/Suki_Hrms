/**
 * Online course progress report (Online Learning BRD FR-34, FR-40): one row
 * per employee and course, opening into its lessons — video %, best score,
 * attempts, pass or fail, screen exits and last visit. HR sees everyone; a
 * reporting manager sees their team (same scope as Test Review).
 */

import { prisma } from '@/lib/prisma';
import type { ReviewScope } from './testReview';

export async function courseProgressReport(companyId: number, scope: ReviewScope, f: { courseId?: number | null; status?: string | null }) {
  if (!scope.all && scope.employeeIds.length === 0) return [];
  const enrollments = await prisma.courseEnrollment.findMany({
    where: {
      companyId,
      status: f.status ? f.status : { not: 'CANCELLED' },
      ...(f.courseId ? { courseId: f.courseId } : {}),
      ...(scope.all ? {} : { employeeId: { in: scope.employeeIds } }),
    },
    orderBy: [{ courseId: 'asc' }, { employeeId: 'asc' }],
    take: 5000,
    select: {
      id: true, employeeId: true, status: true, progressPct: true, dueDate: true, completedAt: true, cycle: true, updatedAt: true,
      course: { select: { id: true, title: true, isMandatory: true, modules: { orderBy: { sortOrder: 'asc' }, select: { id: true, title: true, contentType: true, testGroupId: true } } } },
      progress: { select: { moduleId: true, completedAt: true, watchPct: true, score: true, retestRound: true, lastWatchAt: true, updatedAt: true } },
    },
  });
  if (!enrollments.length) return [];
  const ids = enrollments.map((e) => e.id);
  const [employees, attempts, earlier] = await Promise.all([
    prisma.employee.findMany({
      where: { companyId, id: { in: [...new Set(enrollments.map((e) => e.employeeId))] } },
      select: { id: true, employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true },
    }),
    prisma.courseTestAttempt.findMany({
      where: { enrollmentId: { in: ids }, result: { in: ['PASS', 'FAIL'] } },
      select: { enrollmentId: true, moduleId: true, round: true, result: true, scorePct: true, screenExits: true, submittedAt: true },
    }),
    // Rounds already finished on repeating courses.
    prisma.courseCycleHistory.findMany({
      where: { companyId, enrollmentId: { in: ids } },
      select: { enrollmentId: true, cycle: true, completedAt: true, scorePct: true },
      orderBy: { cycle: 'asc' },
    }).catch(() => []),
  ]);
  const emp = new Map(employees.map((e) => [e.id, e]));
  const today = new Date(new Date().toISOString().slice(0, 10));

  return enrollments.map((e) => {
    const lessons = e.course.modules.map((m) => {
      const p = e.progress.find((x) => x.moduleId === m.id);
      const tries = attempts.filter((a) => a.enrollmentId === e.id && a.moduleId === m.id);
      const current = tries.filter((a) => a.round === (p?.retestRound ?? 0));
      const last = [p?.lastWatchAt, p?.updatedAt, ...tries.map((a) => a.submittedAt)].filter((d): d is Date => !!d).sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
      const hasTest = !!m.testGroupId || m.contentType === 'QUIZ' || m.contentType === 'FINAL_TEST';
      return {
        moduleId: m.id,
        title: m.title,
        type: m.contentType,
        videoPct: m.contentType === 'VIDEO' ? Math.floor(Number(p?.watchPct ?? 0)) : null,
        bestScore: tries.length ? Math.max(...tries.map((a) => Number(a.scorePct))) : p?.score != null ? Number(p.score) : null,
        attempts: tries.length,
        retests: p?.retestRound ?? 0,
        result: p?.completedAt ? (hasTest ? 'PASS' : 'DONE') : current.length ? 'FAIL' : null,
        screenExits: tries.reduce((s, a) => s + a.screenExits, 0),
        lastVisit: last,
      };
    });
    const e2 = emp.get(e.employeeId);
    const lastVisit = lessons.map((l) => l.lastVisit).filter((d): d is Date => !!d).sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
    return {
      enrollmentId: e.id,
      employee: e2 ? { id: e2.id, employeeCode: e2.employeeCode, oldEmployeeCode: e2.oldEmployeeCode, name: `${e2.firstName} ${e2.lastName ?? ''}`.trim() } : null,
      course: { id: e.course.id, title: e.course.title, mandatory: e.course.isMandatory },
      cycle: e.cycle,
      status: e.status,
      progressPct: Number(e.progressPct),
      dueDate: e.dueDate,
      overdue: !!e.dueDate && e.status !== 'COMPLETED' && e.dueDate < today,
      completedAt: e.completedAt,
      bestScore: lessons.filter((l) => l.bestScore != null).length ? Math.round((lessons.filter((l) => l.bestScore != null).reduce((s, l) => s + (l.bestScore ?? 0), 0) / lessons.filter((l) => l.bestScore != null).length) * 100) / 100 : null,
      attempts: lessons.reduce((s, l) => s + l.attempts, 0),
      screenExits: lessons.reduce((s, l) => s + l.screenExits, 0),
      lastVisit,
      lessons,
      earlierRounds: earlier
        .filter((h) => h.enrollmentId === e.id)
        .map((h) => ({ cycle: h.cycle, completedAt: h.completedAt, scorePct: h.scorePct != null ? Number(h.scorePct) : null })),
    };
  });
}
