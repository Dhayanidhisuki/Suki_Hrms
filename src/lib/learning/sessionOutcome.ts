/**
 * What a classroom session's results do (rules agreed 30 Nov 2026):
 *
 *   Close session → people who attended AND passed the session test go up
 *     (skills through Score Bands / practical sign-off; competencies to the
 *     program's "to" level). A session with no test changes nothing.
 *   Failed test (no pass by close, or graded after close) → a retraining need
 *     waiting for HR approval. The same for a low manager evaluation.
 *
 * A test set to "promote on pass" has already raised the level when it was
 * submitted, so closing does not raise again.
 */

import { prisma } from '@/lib/prisma';
import type { PlatformActor } from '@/lib/platform/contracts';
import { auditLearning, callerEmployeeId, notifyLearning, promoteOnEffectiveness, resolveTnaIfGapClosed } from '@/lib/learning/shared';
import { programTargets, type ProgramItem } from './programTargets';
import { applyTrainingResult } from './skillFlow';

/** Manager ratings averaging below this ask for retraining. */
export const LOW_EVALUATION_BELOW = 3;

const CLOSED_NEEDS = ['RESOLVED', 'REJECTED', 'CANCELLED'];

export interface SessionAttempt {
  result: string;
  scorePercent: number;
  promotedAtSubmit: boolean;
  promoteToLevelId: number | null;
}

/** Pure rule: what the attempts of one person at one session call for (tested). */
export function sessionDecision(attempts: SessionAttempt[]): { kind: 'NO_TEST' | 'ALREADY_RAISED' | 'RAISE' | 'RETRAIN'; score: number | null; promoteToLevelId: number | null } {
  if (!attempts.length) return { kind: 'NO_TEST', score: null, promoteToLevelId: null };
  const passes = attempts.filter((a) => a.result === 'PASS').sort((a, b) => b.scorePercent - a.scorePercent);
  if (!passes.length) {
    // Waiting for manual grading: nothing is decided yet.
    return { kind: attempts.some((a) => a.result === 'FAIL') ? 'RETRAIN' : 'NO_TEST', score: null, promoteToLevelId: null };
  }
  if (passes.some((a) => a.promotedAtSubmit)) return { kind: 'ALREADY_RAISED', score: passes[0].scorePercent, promoteToLevelId: null };
  return { kind: 'RAISE', score: passes[0].scorePercent, promoteToLevelId: passes.find((a) => a.promoteToLevelId)?.promoteToLevelId ?? null };
}

/** One person's attempts at the tests of this session (its own, or the program's taken from the session date on). */
export async function sessionAttempts(companyId: number, scheduleId: number, employeeId: number): Promise<SessionAttempt[]> {
  const schedule = await prisma.trainingSchedule.findFirst({ where: { id: scheduleId, companyId }, select: { trainingProgramId: true, scheduledDate: true } });
  if (!schedule) return [];
  const rows = await prisma.assessmentAttempt.findMany({
    where: {
      companyId, employeeId, deletedAt: null, submittedAt: { not: null },
      assessment: {
        deletedAt: null,
        OR: [{ trainingScheduleId: scheduleId }, { trainingScheduleId: null, trainingProgramId: schedule.trainingProgramId }],
      },
    },
    select: { result: true, scorePercent: true, submittedAt: true, assessment: { select: { trainingScheduleId: true, promoteOnPass: true, promoteToLevelId: true } } },
  });
  return rows
    .filter((r) => r.assessment.trainingScheduleId === scheduleId || !schedule.scheduledDate || (r.submittedAt && r.submittedAt >= schedule.scheduledDate))
    .map((r) => ({
      result: r.result,
      scorePercent: Number(r.scorePercent),
      promotedAtSubmit: !!(r.assessment.promoteOnPass && r.assessment.promoteToLevelId),
      promoteToLevelId: r.assessment.promoteToLevelId,
    }));
}

async function currentLevelNumber(companyId: number, employeeId: number, item: ProgramItem): Promise<{ id: number | null; number: number }> {
  const row = item.itemType === 'SKILL'
    ? await prisma.employeeSkillLevel.findFirst({ where: { companyId, employeeId, skillId: item.itemId, deletedAt: null }, include: { currentLevel: { select: { id: true, levelNumber: true } } } })
    : await prisma.employeeCompetency.findFirst({ where: { companyId, employeeId, competencyId: item.itemId, deletedAt: null }, include: { currentLevel: { select: { id: true, levelNumber: true } } } });
  return { id: row?.currentLevel?.id ?? null, number: row?.currentLevel?.levelNumber ?? 0 };
}

/** One open retraining need per person and program. Returns true when one was raised. */
export async function raiseRetrainingNeed(input: {
  companyId: number; actor: PlatformActor; employeeId: number; scheduleId: number; why: string;
}): Promise<boolean> {
  const { companyId, actor, employeeId, scheduleId, why } = input;
  const schedule = await prisma.trainingSchedule.findFirst({ where: { id: scheduleId, companyId }, select: { trainingProgramId: true } });
  if (!schedule?.trainingProgramId) return false;
  const program = await prisma.trainingProgram.findFirst({
    where: { id: schedule.trainingProgramId, companyId },
    select: { id: true, name: true, skillId: true, competencyId: true, toLevelId: true },
  });
  if (!program) return false;
  const open = await prisma.trainingNeedRequest.findFirst({
    where: { companyId, employeeId, deletedAt: null, source: 'RETRAINING', trainingProgramId: program.id, status: { notIn: CLOSED_NEEDS } },
    select: { id: true },
  });
  if (open) return false;
  const target = programTargets(program)[0];
  const current = target ? await currentLevelNumber(companyId, employeeId, target) : { id: null };
  const need = await prisma.trainingNeedRequest.create({
    data: {
      companyId,
      employeeId,
      source: 'RETRAINING',
      trainingProgramId: program.id,
      ...(target ? (target.itemType === 'SKILL' ? { skillId: target.itemId } : { competencyId: target.itemId }) : {}),
      currentLevelId: current.id,
      requiredLevelId: program.toLevelId,
      priority: 'HIGH',
      status: 'SUBMITTED',
      reason: `Retraining — ${why}: ${program.name}`.slice(0, 500),
      tnaYear: new Date().getFullYear(),
      category: 'Retraining',
      proposedMethod: 'CLASSROOM',
    },
  });
  await auditLearning(companyId, actor, 'TrainingNeedRequest', need.id, 'CREATE', null, need, `Retraining need raised — ${why}`);
  notifyLearning(companyId, 'TNA_SUBMITTED', {
    moduleCode: 'TRDV', sourceEntityType: 'TrainingNeedRequest', sourceEntityId: need.id, subjectEmpId: employeeId, linkPath: '/ess/my-trainings',
  });
  return true;
}

export type SessionOutcome = 'NONE' | 'RAISED' | 'SIGN_OFF' | 'RETRAINING';

/** Applies the session rules for one attendee. Safe to run again. */
export async function applySessionResult(input: {
  companyId: number; actor: PlatformActor; scheduleId: number; employeeId: number;
}): Promise<SessionOutcome> {
  const { companyId, actor, scheduleId, employeeId } = input;
  const decision = sessionDecision(await sessionAttempts(companyId, scheduleId, employeeId));
  if (decision.kind === 'RETRAIN') {
    return (await raiseRetrainingNeed({ companyId, actor, employeeId, scheduleId, why: 'session test not passed' })) ? 'RETRAINING' : 'NONE';
  }
  if (decision.kind !== 'RAISE') return 'NONE';

  const schedule = await prisma.trainingSchedule.findFirst({ where: { id: scheduleId, companyId }, select: { trainingProgramId: true } });
  const program = schedule?.trainingProgramId
    ? await prisma.trainingProgram.findFirst({ where: { id: schedule.trainingProgramId, companyId }, select: { id: true, name: true, skillId: true, competencyId: true, toLevelId: true } })
    : null;
  if (!program) return 'NONE';

  let outcome: SessionOutcome = 'NONE';
  for (const item of programTargets(program)) {
    const current = await currentLevelNumber(companyId, employeeId, item);
    // The program's "to" level, else the test's level, else one level up.
    const wantedId = program.toLevelId ?? decision.promoteToLevelId;
    const level = wantedId
      ? await prisma.skillLevel.findFirst({ where: { id: wantedId, companyId, deletedAt: null }, select: { id: true, levelNumber: true } })
      : await prisma.skillLevel.findFirst({ where: { companyId, deletedAt: null, levelNumber: { gt: current.number } }, orderBy: { levelNumber: 'asc' }, select: { id: true, levelNumber: true } });
    if (!level) continue;

    if (item.itemType === 'SKILL') {
      const out = await applyTrainingResult({
        companyId, employeeId, skillId: item.itemId, scorePct: decision.score, toLevelId: level.id,
        source: 'CLASSROOM', sourceId: program.id, sourceTitle: program.name,
      });
      if (out.action === 'NONE') continue;
      outcome = out.action;
    } else {
      if (current.number >= level.levelNumber) continue;
      await prisma.employeeCompetency.upsert({
        where: { companyId_employeeId_competencyId: { companyId, employeeId, competencyId: item.itemId } },
        update: { currentLevelId: level.id },
        create: { companyId, employeeId, competencyId: item.itemId, currentLevelId: level.id },
      });
      await resolveTnaIfGapClosed(companyId, employeeId, 'COMPETENCY', item.itemId);
      if (outcome === 'NONE') outcome = 'RAISED';
    }
    await auditLearning(companyId, actor, 'TrainingSchedule', scheduleId, 'PROMOTE', null,
      { employeeId, itemType: item.itemType, itemId: item.itemId, levelId: level.id, score: decision.score }, 'Passed the session test');
  }
  return outcome;
}

/** The manager's section of an evaluation; the trainee may not fill these. */
export const MANAGER_RATING_FIELDS = ['applicationOfLearning', 'behavioralChange', 'skillImprovement', 'productivityImprovement', 'qualityImprovement'] as const;
/** A manager average of at least this raises the level one step. */
export const STRONG_EVALUATION_FROM = 4;

type Ratings = Partial<Record<(typeof MANAGER_RATING_FIELDS)[number], number | null>>;

export function managerAverage(r: Ratings | null | undefined): number | null {
  if (!r) return null;
  const given = MANAGER_RATING_FIELDS.map((f) => r[f]).filter((v): v is number => typeof v === 'number');
  return given.length ? given.reduce((s, v) => s + v, 0) / given.length : null;
}

/** An evaluation sent by the trainee keeps everything except the manager's section. */
export function withoutManagerRatings<T extends Ratings>(data: T): T {
  const out = { ...data };
  for (const f of MANAGER_RATING_FIELDS) delete out[f];
  return out;
}

/**
 * What a saved evaluation does. Strong (average 4+) raises one level, once per
 * person and session, and not when the session test already raised it. Low
 * (below 3) asks for retraining. A trainee's own evaluation does neither.
 */
export async function applyManagerEvaluation(input: {
  companyId: number;
  actor: PlatformActor;
  record: Ratings & { id: number; employeeId: number; trainingScheduleId: number };
  previous?: Ratings | null;
}): Promise<void> {
  const { companyId, actor, record, previous } = input;
  if ((await callerEmployeeId(companyId, actor)) === record.employeeId) return;
  const average = managerAverage(record);
  if (average == null) return;
  const { employeeId, trainingScheduleId: scheduleId } = record;

  if (average < LOW_EVALUATION_BELOW) {
    await raiseRetrainingNeed({ companyId, actor, employeeId, scheduleId, why: 'low manager evaluation' });
    return;
  }
  if (average < STRONG_EVALUATION_FROM || (managerAverage(previous) ?? 0) >= STRONG_EVALUATION_FROM) return;
  const others = await prisma.trainingEffectiveness.findMany({
    where: { companyId, employeeId, trainingScheduleId: scheduleId, deletedAt: null, id: { not: record.id } },
  });
  if (others.some((o) => (managerAverage(o) ?? 0) >= STRONG_EVALUATION_FROM)) return;
  const tested = sessionDecision(await sessionAttempts(companyId, scheduleId, employeeId)).kind;
  if (tested === 'RAISE' || tested === 'ALREADY_RAISED') return;

  await promoteOnEffectiveness({
    companyId, actor, employeeId, trainingScheduleId: scheduleId, effectivenessId: record.id,
    managerRatings: MANAGER_RATING_FIELDS.map((f) => record[f]),
  });
}

/** A test submitted or graded after its session was already closed still counts. */
export async function applyIfSessionClosed(companyId: number, actor: PlatformActor, assessmentId: number, employeeId: number): Promise<void> {
  const assessment = await prisma.assessment.findFirst({ where: { id: assessmentId, companyId }, select: { trainingScheduleId: true } });
  if (!assessment?.trainingScheduleId) return;
  const closed = await prisma.trainingHistory.findFirst({
    where: { companyId, employeeId, trainingScheduleId: assessment.trainingScheduleId, result: 'COMPLETED', deletedAt: null },
    select: { id: true },
  });
  if (!closed) return;
  await applySessionResult({ companyId, actor, scheduleId: assessment.trainingScheduleId, employeeId });
}
