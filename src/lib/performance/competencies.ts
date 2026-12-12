/**
 * Competency / behaviour ratings on a goal set (GoalSetCompetency) — copied
 * from the cycle when assessment starts, rated 1-5 at each assessment stage,
 * and blended into the final score by src/lib/performance/finalize.ts.
 */

import { prisma } from '@/lib/prisma';

export type CompetencyStage = 'self' | 'manager' | 'reviewer';

export interface CompetencyInput {
  id: number;
  rating?: number | null;
  comments?: string | null;
}

const RATING_FIELD = { self: 'selfRating', manager: 'managerRating', reviewer: 'reviewerRating' } as const;
const COMMENT_FIELD = { self: 'selfComments', manager: 'managerComments', reviewer: 'reviewerComments' } as const;

export function parseCompetencyInputs(raw: unknown): CompetencyInput[] {
  return Array.isArray(raw) ? (raw as CompetencyInput[]).filter((c) => c && typeof c.id === 'number') : [];
}

/** Saves one stage's ratings. Returns an error message, or null when saved. */
export async function saveCompetencyRatings(goalSetId: number, stage: CompetencyStage, inputs: CompetencyInput[]): Promise<string | null> {
  if (inputs.length === 0) return null;
  const owned = await prisma.goalSetCompetency.findMany({ where: { goalSetId }, select: { id: true } });
  const ids = new Set(owned.map((o) => o.id));
  for (const input of inputs) {
    if (!ids.has(input.id)) return `Competency ${input.id} does not belong to this goal set`;
    if (input.rating != null && (!Number.isFinite(input.rating) || input.rating < 1 || input.rating > 5)) {
      return 'Competency ratings must be between 1 and 5';
    }
  }
  for (const input of inputs) {
    await prisma.goalSetCompetency.update({
      where: { id: input.id },
      data: {
        [RATING_FIELD[stage]]: input.rating ?? null,
        [COMMENT_FIELD[stage]]: input.comments?.trim() ? input.comments.trim().slice(0, 1000) : null,
      },
    });
  }
  return null;
}

/** Competencies still unrated at this stage — submit is blocked while any remain. */
export async function missingCompetencyRatings(goalSetId: number, stage: CompetencyStage): Promise<number> {
  return prisma.goalSetCompetency.count({ where: { goalSetId, [RATING_FIELD[stage]]: null } });
}

/**
 * Copies the cycle's competencies onto the goal set and snapshots the score
 * blend, at the ACCEPTED → SELF_ASSESSMENT transition. Re-running is a no-op
 * for lines already copied (unique goalSetId + code).
 */
export async function copyCycleCompetencies(goalSetId: number, cycleId: number) {
  const [cycle, existing] = await Promise.all([
    prisma.performanceCycle.findUnique({
      where: { id: cycleId },
      select: {
        kpiWeightPct: true, competencyWeightPct: true, attendanceWeightPct: true, feedbackWeightPct: true, learningWeightPct: true,
        competencies: { orderBy: { sortOrder: 'asc' } },
      },
    }),
    prisma.goalSetCompetency.findMany({ where: { goalSetId }, select: { code: true } }),
  ]);
  if (!cycle) return;
  const have = new Set(existing.map((e) => e.code));
  const toCreate = cycle.competencies.filter((c) => !have.has(c.code));
  if (toCreate.length) {
    await prisma.goalSetCompetency.createMany({
      data: toCreate.map((c) => ({
        goalSetId,
        competencyId: c.id,
        code: c.code,
        name: c.name,
        description: c.description,
        weightage: c.weightage,
      })),
    });
  }
  // With no competencies on the cycle the competency weight goes to the KPI
  // part (KPI-only when the attendance and 360 parts are off, as before).
  const hasCompetencies = cycle.competencies.length > 0;
  const kw = Number(cycle.kpiWeightPct);
  const cw = Number(cycle.competencyWeightPct);
  await prisma.employeeGoalSet.update({
    where: { id: goalSetId },
    data: {
      kpiWeightPct: hasCompetencies ? kw : kw + cw,
      competencyWeightPct: hasCompetencies ? cw : 0,
      attendanceWeightPct: cycle.attendanceWeightPct,
      feedbackWeightPct: cycle.feedbackWeightPct,
      learningWeightPct: cycle.learningWeightPct,
    },
  });
}
