/**
 * Shared final-score computation — called wherever a goal set reaches
 * COMPLETED (manager-assessment submit on the SELF_MANAGER chain, or
 * HR finalisation on the other two chains), so both paths score identically.
 * Also used read-only for the calibration preview.
 *
 *   kpiScorePct        = weighted KPI achievement % (KRA → KPI weightage)
 *   competencyScorePct = Σ(competency weight × final 1-5 rating) / Σ weight / 5 × 100
 *                        (final rating = reviewer, else manager, else self)
 *   overallScore       = kpiScorePct × kpiWeight% + competencyScorePct × competencyWeight%
 *
 * With no competencies on the set (or a 100/0 blend) overallScore is the KPI
 * score alone — exactly the behaviour before the blend existed.
 */

import { prisma } from '@/lib/prisma';
import { rollupGoalSet, resolveRating } from './scoring';

export interface FinalScore {
  overallAchievementPct: number | null;
  overallScore: number | null;
  ratingScaleId: number | null;
  kpiScorePct: number | null;
  competencyScorePct: number | null;
}

export function competencyScore(
  rows: Array<{ weightage: number; selfRating: number | null; managerRating: number | null; reviewerRating: number | null }>,
): number | null {
  let total = 0;
  let weight = 0;
  for (const r of rows) {
    const rating = r.reviewerRating ?? r.managerRating ?? r.selfRating;
    if (rating == null || r.weightage <= 0) continue;
    total += (rating / 5) * 100 * r.weightage;
    weight += r.weightage;
  }
  return weight > 0 ? Number((total / weight).toFixed(2)) : null;
}

export function blendScore(kpi: number | null, comp: number | null, kpiWeightPct: number, competencyWeightPct: number): number | null {
  if (kpi == null) return null;
  if (comp == null || competencyWeightPct <= 0) return kpi;
  const total = kpiWeightPct + competencyWeightPct;
  if (total <= 0) return kpi;
  return Number(((kpi * kpiWeightPct + comp * competencyWeightPct) / total).toFixed(2));
}

export async function computeFinalScore(companyId: number, goalSetId: number): Promise<FinalScore> {
  const [set, kras, comps] = await Promise.all([
    prisma.employeeGoalSet.findUnique({
      where: { id: goalSetId },
      select: { kpiWeightPct: true, competencyWeightPct: true, cycle: { select: { kpiWeightPct: true, competencyWeightPct: true } } },
    }),
    prisma.employeeGoalKra.findMany({
      where: { goalSetId },
      select: { weightage: true, kpis: { select: { weightedScore: true } } },
    }),
    prisma.goalSetCompetency.findMany({
      where: { goalSetId },
      select: { weightage: true, selfRating: true, managerRating: true, reviewerRating: true },
    }),
  ]);
  const kpiScore = rollupGoalSet(kras.map((k) => ({ weightage: Number(k.weightage), kpis: k.kpis.map((p) => ({ weightedScore: p.weightedScore != null ? Number(p.weightedScore) : null })) })));
  const empty: FinalScore = { overallAchievementPct: null, overallScore: null, ratingScaleId: null, kpiScorePct: null, competencyScorePct: null };
  if (kpiScore == null) return empty;

  const compScore = competencyScore(comps.map((c) => ({
    weightage: Number(c.weightage),
    selfRating: c.selfRating != null ? Number(c.selfRating) : null,
    managerRating: c.managerRating != null ? Number(c.managerRating) : null,
    reviewerRating: c.reviewerRating != null ? Number(c.reviewerRating) : null,
  })));
  // The blend snapshotted onto the set at assessment start wins; sets started
  // before the blend existed fall back to the cycle (100/0 by default).
  const kw = Number(set?.kpiWeightPct ?? set?.cycle.kpiWeightPct ?? 100);
  const cw = Number(set?.competencyWeightPct ?? set?.cycle.competencyWeightPct ?? 0);
  const overall = blendScore(kpiScore, compScore, kw, cw);

  const scales = await prisma.ratingScale.findMany({
    where: { companyId, isActive: true },
    select: { id: true, minScore: true, maxScore: true },
    orderBy: { sortOrder: 'asc' },
  });
  const rating = overall == null ? null : resolveRating(
    overall,
    scales.map((s) => ({ id: s.id, minScore: Number(s.minScore), maxScore: Number(s.maxScore) }))
  );
  return {
    overallAchievementPct: kpiScore,
    overallScore: overall,
    ratingScaleId: rating?.id ?? null,
    kpiScorePct: kpiScore,
    competencyScorePct: compScore,
  };
}
