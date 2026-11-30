/**
 * Manager evaluation after an online course — the classroom rules
 * (sessionOutcome.ts) for e-learning:
 *   average 4 or more → one level up, only for a course with no test (a course
 *   with a test already set the level when it was completed), never above the
 *   course's "to" level;
 *   average below 3 → a retraining need waiting for HR approval.
 */

import { prisma } from '@/lib/prisma';
import type { PlatformActor } from '@/lib/platform/contracts';
import { auditLearning, notifyLearning } from '@/lib/learning/shared';
import { applyTrainingResult } from './skillFlow';
import { LOW_EVALUATION_BELOW, STRONG_EVALUATION_FROM, managerAverage } from './sessionOutcome';

type Ratings = Parameters<typeof managerAverage>[0];

export async function applyCourseEvaluation(input: {
  companyId: number;
  actor: PlatformActor;
  employeeId: number;
  courseId: number;
  record: NonNullable<Ratings> & { id: number };
  previous?: Ratings;
}): Promise<'RAISED' | 'SIGN_OFF' | 'RETRAINING' | 'NONE'> {
  const { companyId, actor, employeeId, courseId, record, previous } = input;
  const average = managerAverage(record);
  if (average == null) return 'NONE';
  const course = await prisma.course.findFirst({
    where: { id: courseId, companyId },
    select: { id: true, title: true, skillId: true, skillLevelOnCompletionId: true, modules: { select: { contentType: true, testGroupId: true } } },
  });
  if (!course) return 'NONE';

  if (average < LOW_EVALUATION_BELOW) {
    const reason = `Retraining — low manager evaluation after online course: ${course.title}`.slice(0, 500);
    const open = await prisma.trainingNeedRequest.findFirst({
      where: { companyId, employeeId, deletedAt: null, source: 'RETRAINING', reason, status: { notIn: ['RESOLVED', 'REJECTED', 'CANCELLED'] } },
      select: { id: true },
    });
    if (open) return 'NONE';
    const need = await prisma.trainingNeedRequest.create({
      data: {
        companyId, employeeId, source: 'RETRAINING', skillId: course.skillId, priority: 'HIGH', status: 'SUBMITTED',
        reason, tnaYear: new Date().getFullYear(), category: 'Retraining',
      },
    });
    await auditLearning(companyId, actor, 'TrainingNeedRequest', need.id, 'CREATE', null, need, 'Retraining need raised — low evaluation after online course');
    notifyLearning(companyId, 'TNA_SUBMITTED', {
      moduleCode: 'TRDV', sourceEntityType: 'TrainingNeedRequest', sourceEntityId: need.id, subjectEmpId: employeeId, linkPath: '/ess/my-trainings',
    });
    return 'RETRAINING';
  }

  if (average < STRONG_EVALUATION_FROM || (managerAverage(previous) ?? 0) >= STRONG_EVALUATION_FROM) return 'NONE';
  const tested = course.modules.some((m) => m.contentType === 'QUIZ' || m.contentType === 'FINAL_TEST' || m.testGroupId != null);
  if (!course.skillId || tested) return 'NONE';

  const held = await prisma.employeeSkillLevel.findFirst({
    where: { companyId, employeeId, skillId: course.skillId, deletedAt: null },
    include: { currentLevel: { select: { levelNumber: true } } },
  });
  const next = await prisma.skillLevel.findFirst({
    where: { companyId, deletedAt: null, levelNumber: { gt: held?.currentLevel?.levelNumber ?? 0 } },
    orderBy: { levelNumber: 'asc' },
    select: { id: true, levelNumber: true },
  });
  if (!next) return 'NONE';
  if (course.skillLevelOnCompletionId) {
    const cap = await prisma.skillLevel.findFirst({ where: { id: course.skillLevelOnCompletionId, companyId }, select: { levelNumber: true } });
    if (cap && next.levelNumber > cap.levelNumber) return 'NONE';
  }
  const out = await applyTrainingResult({
    companyId, employeeId, skillId: course.skillId, scorePct: null, toLevelId: next.id,
    source: 'COURSE', sourceId: course.id, sourceTitle: course.title,
  });
  if (out.action !== 'NONE') {
    await auditLearning(companyId, actor, 'CourseEffectiveness', record.id, 'PROMOTE', null,
      { employeeId, skillId: course.skillId, levelId: next.id, averageRating: Math.round(average * 100) / 100 }, 'Manager evaluation after online course');
  }
  return out.action;
}
