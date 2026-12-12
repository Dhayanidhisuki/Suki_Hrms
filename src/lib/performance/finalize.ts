/**
 * Shared final-score computation — called wherever a goal set reaches
 * COMPLETED (manager-assessment submit on the SELF_MANAGER chain, or
 * HR finalisation on the other two chains), so both paths score identically.
 * Also used read-only for the calibration preview.
 *
 *   kpiScorePct        = weighted KPI achievement % (KRA → KPI weightage)
 *   competencyScorePct = Σ(competency weight × final 1-5 rating) / Σ weight / 5 × 100
 *                        (final rating = reviewer, else manager, else self)
 *   attendanceScorePct = Attendance & Conduct part (Time Office + discipline, attendanceConduct.ts)
 *   feedbackScorePct   = 360 part (average peer rating / 5 × 100, feedback360.ts)
 *   learningScorePct   = Learning part (courses on time, test scores, skills met — learningScore.ts)
 *   overallScore       = Σ part × weight / Σ weight over the parts that have a score
 *                        (a part with weight 0 or no data drops out; the KPI part is required)
 *
 * With no competencies on the set (or a 100/0 blend) overallScore is the KPI
 * score alone — exactly the behaviour before the blend existed.
 */

import { prisma } from '@/lib/prisma';
import { rollupGoalSet, resolveRating } from './scoring';
import { attendanceForGoalSet } from './attendanceConduct';
import { feedbackScoreForGoalSet } from './feedback360';
import { learningForGoalSet } from './learningScore';

export interface FinalScore {
  overallAchievementPct: number | null;
  overallScore: number | null;
  ratingScaleId: number | null;
  kpiScorePct: number | null;
  competencyScorePct: number | null;
  attendanceScorePct: number | null;
  feedbackScorePct: number | null;
  learningScorePct: number | null;
  /** Attendance facts + deduction lines frozen with the score (JSON), null when the part is off. */
  attendanceSnapshotJson: string | null;
  /** Learning facts + piece scores frozen with the score (JSON), null when the part is off. */
  learningSnapshotJson: string | null;
}

/** The EmployeeGoalSet columns a final score is saved into. */
export function finalScoreData(f: FinalScore) {
  return {
    overallAchievementPct: f.overallAchievementPct,
    overallScore: f.overallScore,
    ratingScaleId: f.ratingScaleId,
    kpiScorePct: f.kpiScorePct,
    competencyScorePct: f.competencyScorePct,
    attendanceScorePct: f.attendanceScorePct,
    feedbackScorePct: f.feedbackScorePct,
    learningScorePct: f.learningScorePct,
    attendanceSnapshotJson: f.attendanceSnapshotJson,
    learningSnapshotJson: f.learningSnapshotJson,
  };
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

/**
 * Weighted average of the parts that have a score and a weight above 0. The
 * first part (KPI) is required: without it there is no overall score.
 */
export function blendParts(parts: Array<{ score: number | null; weightPct: number }>): number | null {
  if (!parts.length || parts[0].score == null) return null;
  let total = 0;
  let weight = 0;
  for (const p of parts) {
    if (p.score == null || !(p.weightPct > 0)) continue;
    total += p.score * p.weightPct;
    weight += p.weightPct;
  }
  if (weight <= 0) return parts[0].score;
  return Number((total / weight).toFixed(2));
}

export function blendScore(kpi: number | null, comp: number | null, kpiWeightPct: number, competencyWeightPct: number): number | null {
  return blendParts([{ score: kpi, weightPct: kpiWeightPct }, { score: comp, weightPct: competencyWeightPct }]);
}

export async function computeFinalScore(companyId: number, goalSetId: number): Promise<FinalScore> {
  const [set, kras, comps] = await Promise.all([
    prisma.employeeGoalSet.findUnique({
      where: { id: goalSetId },
      select: {
        kpiWeightPct: true, competencyWeightPct: true, attendanceWeightPct: true, feedbackWeightPct: true, learningWeightPct: true,
        cycle: { select: { kpiWeightPct: true, competencyWeightPct: true, attendanceWeightPct: true, feedbackWeightPct: true, learningWeightPct: true } },
      },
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
  const empty: FinalScore = {
    overallAchievementPct: null, overallScore: null, ratingScaleId: null, kpiScorePct: null, competencyScorePct: null,
    attendanceScorePct: null, feedbackScorePct: null, learningScorePct: null, attendanceSnapshotJson: null, learningSnapshotJson: null,
  };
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
  const aw = Number(set?.attendanceWeightPct ?? set?.cycle.attendanceWeightPct ?? 0);
  const fw = Number(set?.feedbackWeightPct ?? set?.cycle.feedbackWeightPct ?? 0);
  const lw = Number(set?.learningWeightPct ?? set?.cycle.learningWeightPct ?? 0);
  const [att, fb, learn] = await Promise.all([
    aw > 0 ? attendanceForGoalSet(companyId, goalSetId) : Promise.resolve(null),
    fw > 0 ? feedbackScoreForGoalSet(companyId, goalSetId) : Promise.resolve(null),
    lw > 0 ? learningForGoalSet(companyId, goalSetId) : Promise.resolve(null),
  ]);
  const attScore = att?.score ?? null;
  const fbScore = fb?.score ?? null;
  const learnScore = learn?.score ?? null;
  const overall = blendParts([
    { score: kpiScore, weightPct: kw },
    { score: compScore, weightPct: cw },
    { score: attScore, weightPct: aw },
    { score: fbScore, weightPct: fw },
    { score: learnScore, weightPct: lw },
  ]);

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
    attendanceScorePct: attScore,
    feedbackScorePct: fbScore,
    learningScorePct: learnScore,
    attendanceSnapshotJson: att ? JSON.stringify({ facts: att.facts, lines: att.lines, rule: att.rule }) : null,
    learningSnapshotJson: learn ? JSON.stringify({ facts: learn.facts, lines: learn.lines, rule: learn.rule }) : null,
  };
}
