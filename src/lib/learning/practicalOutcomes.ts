/**
 * What external training and on-the-job training lead to when completed:
 * a training history row, and the level the linked skill / competency reaches.
 * A skill that needs a practical sign-off waits for the supervisor. Safe to run
 * again — an existing history row means it was already applied.
 */

import { prisma } from '@/lib/prisma';
import type { PlatformActor } from '@/lib/platform/contracts';
import { auditLearning, resolveTnaIfGapClosed } from '@/lib/learning/shared';
import { programTargets, type ProgramItem } from './programTargets';
import { applyTrainingResult } from './skillFlow';

/** Raises one skill / competency to `toLevelId`, or one level up when none is given. Never lowers. */
export async function raiseFromTraining(input: {
  companyId: number; actor: PlatformActor; employeeId: number; item: ProgramItem;
  toLevelId: number | null; sourceId: number; sourceTitle: string;
}): Promise<'RAISED' | 'SIGN_OFF' | 'NONE'> {
  const { companyId, actor, employeeId, item, sourceId, sourceTitle } = input;
  const held = item.itemType === 'SKILL'
    ? await prisma.employeeSkillLevel.findFirst({ where: { companyId, employeeId, skillId: item.itemId, deletedAt: null }, include: { currentLevel: { select: { levelNumber: true } } } })
    : await prisma.employeeCompetency.findFirst({ where: { companyId, employeeId, competencyId: item.itemId, deletedAt: null }, include: { currentLevel: { select: { levelNumber: true } } } });
  const current = held?.currentLevel?.levelNumber ?? 0;
  const level = input.toLevelId
    ? await prisma.skillLevel.findFirst({ where: { id: input.toLevelId, companyId, deletedAt: null }, select: { id: true, levelNumber: true } })
    : await prisma.skillLevel.findFirst({ where: { companyId, deletedAt: null, levelNumber: { gt: current } }, orderBy: { levelNumber: 'asc' }, select: { id: true, levelNumber: true } });
  if (!level || current >= level.levelNumber) return 'NONE';

  let outcome: 'RAISED' | 'SIGN_OFF' | 'NONE' = 'RAISED';
  if (item.itemType === 'SKILL') {
    outcome = (await applyTrainingResult({ companyId, employeeId, skillId: item.itemId, scorePct: null, toLevelId: level.id, source: 'CLASSROOM', sourceId, sourceTitle })).action;
  } else {
    await prisma.employeeCompetency.upsert({
      where: { companyId_employeeId_competencyId: { companyId, employeeId, competencyId: item.itemId } },
      update: { currentLevelId: level.id },
      create: { companyId, employeeId, competencyId: item.itemId, currentLevelId: level.id },
    });
    await resolveTnaIfGapClosed(companyId, employeeId, 'COMPETENCY', item.itemId);
  }
  if (outcome !== 'NONE') {
    await auditLearning(companyId, actor, 'EmployeeSkillLevel', employeeId, 'PROMOTE', null,
      { employeeId, itemType: item.itemType, itemId: item.itemId, levelId: level.id }, sourceTitle);
  }
  return outcome;
}

async function programOf(companyId: number, id: number | null) {
  return id
    ? prisma.trainingProgram.findFirst({ where: { id, companyId }, select: { id: true, name: true, skillId: true, competencyId: true, toLevelId: true } })
    : null;
}

/** The history name; the record's id keeps two trainings with the same title apart. */
const historyName = (label: string, id: number) => `${label.slice(0, 180)} (#${id})`;

/** True when this completion is already in the employee's history. */
async function alreadyRecorded(companyId: number, employeeId: number, programName: string, method: string) {
  return !!(await prisma.trainingHistory.findFirst({ where: { companyId, employeeId, programName, method, deletedAt: null }, select: { id: true } }));
}

/**
 * A completed external training: history for each participant marked completed,
 * and the level of the linked program (only when the program names a "to" level).
 */
export async function applyExternalCompletion(companyId: number, actor: PlatformActor, externalTrainingId: number, employeeIds?: number[]): Promise<number> {
  const training = await prisma.externalTraining.findFirst({ where: { id: externalTrainingId, companyId, deletedAt: null } });
  if (!training || training.status !== 'COMPLETED') return 0;
  const participants = await prisma.externalTrainingParticipant.findMany({
    where: { companyId, externalTrainingId, status: 'COMPLETED', deletedAt: null, ...(employeeIds ? { employeeId: { in: employeeIds } } : {}) },
    select: { employeeId: true },
  });
  const program = await programOf(companyId, training.trainingProgramId);
  const name = historyName(`External: ${training.title}`, training.id);
  let applied = 0;
  for (const p of participants) {
    if (await alreadyRecorded(companyId, p.employeeId, name, 'EXTERNAL')) continue;
    await prisma.trainingHistory.create({
      data: {
        companyId, employeeId: p.employeeId, trainingProgramId: program?.id ?? null, programName: name, method: 'EXTERNAL',
        scheduledDate: training.startDate ?? new Date(), attendanceStatus: 'PRESENT', result: 'COMPLETED', status: 'COMPLETED',
      },
    });
    applied += 1;
    if (!program?.toLevelId) continue;
    for (const item of programTargets(program)) {
      await raiseFromTraining({ companyId, actor, employeeId: p.employeeId, item, toLevelId: program.toLevelId, sourceId: training.id, sourceTitle: name });
    }
  }
  return applied;
}

/**
 * A signed-off on-the-job training: history, and the level of its program's
 * skill / competency (else its competency), to the program's "to" level or one up.
 */
export async function applyOjtCompletion(companyId: number, actor: PlatformActor, assignmentId: number): Promise<boolean> {
  const ojt = await prisma.ojtAssignment.findFirst({ where: { id: assignmentId, companyId, deletedAt: null } });
  if (!ojt || ojt.status !== 'COMPLETED') return false;
  const program = await programOf(companyId, ojt.trainingProgramId);
  const competency = ojt.competencyId ? await prisma.competency.findFirst({ where: { id: ojt.competencyId, companyId }, select: { name: true } }) : null;
  const name = historyName(`OJT: ${program?.name ?? competency?.name ?? ojt.skillsCovered ?? 'On-the-job training'}`, ojt.id);
  if (await alreadyRecorded(companyId, ojt.employeeId, name, 'OJT')) return false;
  await prisma.trainingHistory.create({
    data: {
      companyId, employeeId: ojt.employeeId, trainingProgramId: program?.id ?? null, competencyId: ojt.competencyId, programName: name, method: 'OJT',
      scheduledDate: ojt.endDate ?? ojt.signOffDate ?? new Date(), attendanceStatus: 'PRESENT', result: 'COMPLETED', status: 'COMPLETED',
    },
  });
  const targets: ProgramItem[] = programTargets(program);
  if (ojt.competencyId && !targets.some((t) => t.itemType === 'COMPETENCY' && t.itemId === ojt.competencyId)) {
    targets.push({ itemType: 'COMPETENCY', itemId: ojt.competencyId });
  }
  for (const item of targets) {
    await raiseFromTraining({ companyId, actor, employeeId: ojt.employeeId, item, toLevelId: program?.toLevelId ?? null, sourceId: ojt.id, sourceTitle: name });
  }
  return true;
}
