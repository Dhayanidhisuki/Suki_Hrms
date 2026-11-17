/**
 * E-learning courses & learning paths — shared logic.
 *
 *   Course → ordered modules: VIDEO (embed / file URL), DOCUMENT and LINK (open
 *   URL), TEXT (in-page reading), QUIZ (multiple choice, graded on the server,
 *   pass mark %). The learner marks content modules done and passes quizzes;
 *   progress % = completed modules / all modules.
 *
 *   On completion: CourseEnrollment COMPLETED, a TrainingHistory row (method
 *   E-LEARNING, hours = estimatedMinutes / 60 — counts toward the yearly
 *   learning-hours target), a TrainingCertificate when the course issues one
 *   (expiry = validityMonths), and — only when the course has at least one quiz,
 *   all passed — the linked skill is raised to skillLevelOnCompletion (and open
 *   skill-gap needs it closes are resolved).
 */

import { prisma } from '@/lib/prisma';
import { resolveTnaIfGapClosed } from './shared';
import { notifyCourseEvent } from './courseNotify';

export const PATH_INCLUDE = {
  courses: {
    orderBy: { sortOrder: 'asc' as const },
    select: { courseId: true, sortOrder: true, course: { select: { id: true, code: true, title: true, status: true, estimatedMinutes: true } } },
  },
};

export const MODULE_TYPES = ['VIDEO', 'DOCUMENT', 'LINK', 'TEXT', 'QUIZ'] as const;
export type ModuleType = (typeof MODULE_TYPES)[number];

export interface QuizQuestion { question: string; options: string[]; answer: number }

export function parseQuiz(raw: string | null | undefined): QuizQuestion[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    if (!Array.isArray(v)) return [];
    return v
      .filter((q) => q && typeof q.question === 'string' && Array.isArray(q.options) && q.options.length >= 2)
      .map((q) => ({ question: String(q.question), options: q.options.map(String), answer: Number(q.answer) }));
  } catch {
    return [];
  }
}

/** Validates a quiz for saving; returns an error message or null. */
export function validateQuiz(questions: QuizQuestion[]): string | null {
  if (questions.length === 0) return 'A quiz needs at least one question';
  for (const [i, q] of questions.entries()) {
    if (!q.question.trim()) return `Question ${i + 1} is empty`;
    if (q.options.length < 2 || q.options.some((o) => !o.trim())) return `Question ${i + 1} needs at least two non-empty options`;
    if (!Number.isInteger(q.answer) || q.answer < 0 || q.answer >= q.options.length) return `Question ${i + 1} has no valid correct answer`;
  }
  return null;
}

/** What a learner may see of a module — quiz answers are stripped. */
export function learnerModule(m: { id: number; sortOrder: number; title: string; contentType: string; url: string | null; body: string | null; quizJson: string | null; passMark: number | null; durationMinutes: number }) {
  return {
    id: m.id,
    sortOrder: m.sortOrder,
    title: m.title,
    contentType: m.contentType,
    url: m.url,
    body: m.body,
    passMark: m.passMark,
    durationMinutes: m.durationMinutes,
    questions: m.contentType === 'QUIZ' ? parseQuiz(m.quizJson).map((q) => ({ question: q.question, options: q.options })) : undefined,
  };
}

export function gradeQuiz(questions: QuizQuestion[], answers: unknown): { score: number; correct: number; total: number } {
  const given = Array.isArray(answers) ? answers.map((a) => (a == null ? -1 : Number(a))) : [];
  let correct = 0;
  questions.forEach((q, i) => { if (given[i] === q.answer) correct += 1; });
  const total = questions.length;
  return { score: total ? Math.round((correct / total) * 10000) / 100 : 0, correct, total };
}

/**
 * Enrols employees in courses (skipping existing enrolments). Returns counts.
 */
export async function enrollEmployees(
  companyId: number,
  courseIds: number[],
  employeeIds: number[],
  opts: { source: 'ASSIGNED' | 'SELF' | 'PATH'; pathId?: number | null; dueDate?: Date | null; assignedByUserId?: number | null },
) {
  let created = 0;
  let existing = 0;
  // Employees who got at least one new enrolment — they are the ones to notify.
  const newEmployeeIds = new Set<number>();
  for (const courseId of courseIds) {
    for (const employeeId of employeeIds) {
      const found = await prisma.courseEnrollment.findUnique({ where: { courseId_employeeId: { courseId, employeeId } }, select: { id: true, status: true } });
      if (found && found.status !== 'CANCELLED') { existing += 1; continue; }
      if (found) {
        await prisma.courseEnrollment.update({
          where: { id: found.id },
          data: { status: 'ENROLLED', source: opts.source, pathId: opts.pathId ?? null, dueDate: opts.dueDate ?? null, assignedByUserId: opts.assignedByUserId ?? null },
        });
      } else {
        await prisma.courseEnrollment.create({
          data: {
            companyId, courseId, employeeId, source: opts.source, pathId: opts.pathId ?? null,
            dueDate: opts.dueDate ?? null, assignedByUserId: opts.assignedByUserId ?? null,
          },
        });
      }
      created += 1;
      newEmployeeIds.add(employeeId);
    }
  }
  return { created, existing, newEmployeeIds: [...newEmployeeIds] };
}

/**
 * Re-computes an enrolment's progress after a module changes, and runs the
 * completion side effects the first time it reaches 100 %.
 */
export async function refreshEnrollment(enrollmentId: number) {
  const e = await prisma.courseEnrollment.findUnique({
    where: { id: enrollmentId },
    include: {
      course: { include: { modules: { select: { id: true, contentType: true } } } },
      progress: { select: { moduleId: true, completedAt: true } },
    },
  });
  if (!e) return null;
  const moduleIds = new Set(e.course.modules.map((m) => m.id));
  const done = e.progress.filter((p) => p.completedAt && moduleIds.has(p.moduleId)).length;
  const total = moduleIds.size;
  const pct = total ? Math.round((done / total) * 10000) / 100 : 0;
  const completing = total > 0 && done === total && e.status !== 'COMPLETED';

  const updated = await prisma.courseEnrollment.update({
    where: { id: e.id },
    data: {
      progressPct: pct,
      status: completing ? 'COMPLETED' : e.status === 'COMPLETED' ? 'COMPLETED' : done > 0 ? 'IN_PROGRESS' : e.status,
      startedAt: e.startedAt ?? (done > 0 ? new Date() : null),
      completedAt: completing ? new Date() : e.completedAt,
    },
  });
  if (completing) await onCourseCompleted(e.companyId, e.id);
  return updated;
}

async function onCourseCompleted(companyId: number, enrollmentId: number) {
  const e = await prisma.courseEnrollment.findUnique({
    where: { id: enrollmentId },
    include: { course: { include: { modules: { select: { id: true, contentType: true } } } }, progress: true },
  });
  if (!e) return;
  const c = e.course;
  const now = new Date();
  const quizIds = c.modules.filter((m) => m.contentType === 'QUIZ').map((m) => m.id);
  const quizScores = e.progress.filter((p) => quizIds.includes(p.moduleId) && p.score != null).map((p) => Number(p.score));
  const avgScore = quizScores.length ? quizScores.reduce((s, x) => s + x, 0) / quizScores.length : null;

  // Certificate (optional).
  let certificateNumber: string | null = null;
  if (c.issueCertificate) {
    const last = await prisma.trainingCertificate.findFirst({ where: { companyId }, orderBy: { id: 'desc' }, select: { certificateNumber: true } });
    const seq = (parseInt(last?.certificateNumber?.replace(/\D/g, '') ?? '0', 10) || 0) + 1;
    certificateNumber = `CERT${String(seq).padStart(4, '0')}`;
    const expiry = c.validityMonths ? new Date(new Date(now).setMonth(now.getMonth() + c.validityMonths)) : null;
    const cert = await prisma.trainingCertificate.create({
      data: { companyId, employeeId: e.employeeId, certificateNumber, issueDate: now, expiryDate: expiry },
    });
    await prisma.courseEnrollment.update({ where: { id: e.id }, data: { certificateId: cert.id } });
  }

  // Training history — counts toward learning hours and shows on the profile.
  await prisma.trainingHistory.create({
    data: {
      companyId,
      employeeId: e.employeeId,
      programName: `E-learning: ${c.title}`.slice(0, 200),
      scheduledDate: now,
      method: 'E-LEARNING',
      attendanceStatus: 'PRESENT',
      attendancePercent: 100,
      score: avgScore != null ? Math.round(avgScore * 100) / 100 : null,
      result: 'COMPLETED',
      certificateNumber,
      certifiedDate: certificateNumber ? now : null,
      duration: Math.round((c.estimatedMinutes / 60) * 100) / 100,
      status: 'COMPLETED',
    },
  });

  // Learner + manager hear about it (with the certificate number when one was issued).
  notifyCourseEvent(companyId, 'COURSE_COMPLETED', { employeeIds: [e.employeeId], courseId: c.id, certificateNumber });

  // Skill level — only on a course that tested the learner (every quiz passed).
  if (c.skillId && c.skillLevelOnCompletionId && quizIds.length > 0) {
    const [target, current] = await Promise.all([
      prisma.skillLevel.findFirst({ where: { id: c.skillLevelOnCompletionId, companyId }, select: { id: true, levelNumber: true } }),
      prisma.employeeSkillLevel.findUnique({
        where: { companyId_employeeId_skillId: { companyId, employeeId: e.employeeId, skillId: c.skillId } },
        include: { currentLevel: { select: { levelNumber: true } } },
      }),
    ]);
    if (target && (!current || current.currentLevel.levelNumber < target.levelNumber)) {
      await prisma.employeeSkillLevel.upsert({
        where: { companyId_employeeId_skillId: { companyId, employeeId: e.employeeId, skillId: c.skillId } },
        update: { currentLevelId: target.id },
        create: { companyId, employeeId: e.employeeId, skillId: c.skillId, currentLevelId: target.id },
      });
      await resolveTnaIfGapClosed(companyId, e.employeeId, 'SKILL', c.skillId).catch(() => 0);
    }
  }
}
