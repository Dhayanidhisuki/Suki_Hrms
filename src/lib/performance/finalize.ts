/**
 * Shared final-score computation — called wherever a goal set reaches
 * COMPLETED (manager-assessment submit on the SELF_MANAGER chain, or
 * HR finalisation on the other two chains), so both paths score identically.
 */

import { prisma } from '@/lib/prisma';
import { rollupGoalSet, resolveRating } from './scoring';

export interface FinalScore {
  overallAchievementPct: number | null;
  overallScore: number | null;
  ratingScaleId: number | null;
}

export async function computeFinalScore(companyId: number, goalSetId: number): Promise<FinalScore> {
  const kras = await prisma.employeeGoalKra.findMany({
    where: { goalSetId },
    select: { weightage: true, kpis: { select: { weightedScore: true } } },
  });
  const overall = rollupGoalSet(kras.map((k) => ({ weightage: Number(k.weightage), kpis: k.kpis.map((p) => ({ weightedScore: p.weightedScore != null ? Number(p.weightedScore) : null })) })));
  if (overall == null) return { overallAchievementPct: null, overallScore: null, ratingScaleId: null };

  const scales = await prisma.ratingScale.findMany({
    where: { companyId, isActive: true },
    select: { id: true, minScore: true, maxScore: true },
    orderBy: { sortOrder: 'asc' },
  });
  const rating = resolveRating(
    overall,
    scales.map((s) => ({ id: s.id, minScore: Number(s.minScore), maxScore: Number(s.maxScore) }))
  );
  // overallScore and overallAchievementPct are the same figure today (no
  // separate weighting scheme beyond KRA/KPI weightage exists yet) — kept as
  // two columns because BRD §24 treats "score" and "achievement" as
  // conceptually distinct and a future rule may diverge them.
  return { overallAchievementPct: overall, overallScore: overall, ratingScaleId: rating?.id ?? null };
}
