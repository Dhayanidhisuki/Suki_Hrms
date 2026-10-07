/**
 * Performance assessment scoring — wires the already-unit-tested formulas in
 * measurement.ts into the assessment flow (docs/PERFORMANCE_ASSESSMENT_SCOPE_2026-09-22.md
 * says this explicitly: "Formulas exist and are unit-tested; nothing calls
 * them yet. Wiring is the task, not deriving them.").
 *
 * Score and rating are kept separate (Q4/§24): scoreKpi/rollupGoalSet produce
 * a numeric score, resolveRating only looks up which configured band it
 * falls into — it never derives the label itself.
 */

import { achievementPct, type AchievementCaps, type MeasurementType } from './measurement';

export interface KpiForScoring {
  measurementType: MeasurementType;
  target: number;
  actualValue: number | null;
  weightage: number; // % within its KRA, Model A: sums to 100 per KRA
}

export interface KpiScore {
  achievementPct: number | null;
  weightedScore: number | null; // achievementPct * weightage / 100
}

/** One KPI's achievement % (capped) and its weighted contribution within its KRA. */
export function scoreKpi(kpi: KpiForScoring, caps: AchievementCaps): KpiScore {
  if (kpi.actualValue == null) return { achievementPct: null, weightedScore: null };
  const pct = achievementPct(kpi.measurementType, kpi.target, kpi.actualValue, caps);
  if (pct == null) return { achievementPct: null, weightedScore: null };
  return { achievementPct: pct, weightedScore: Number(((pct * kpi.weightage) / 100).toFixed(2)) };
}

export interface KraForRollup {
  weightage: number; // % within the goal set, Model A: sums to 100
  kpis: Array<{ weightedScore: number | null }>;
}

/**
 * Overall achievement % for a goal set: each KRA's score is the sum of its
 * KPIs' weighted scores (already weighted to 100 within the KRA), then each
 * KRA's score is weighted again by its own weightage within the set.
 * A KRA with any ungraded KPI (actual not yet entered) is excluded from the
 * roll-up rather than treated as zero — an incomplete assessment should read
 * as incomplete, not as a bad score.
 */
export function rollupGoalSet(kras: KraForRollup[]): number | null {
  let total = 0;
  let countedWeight = 0;
  for (const kra of kras) {
    if (kra.kpis.length === 0 || kra.kpis.some((k) => k.weightedScore == null)) continue;
    const kraScore = kra.kpis.reduce((sum, k) => sum + (k.weightedScore ?? 0), 0);
    total += (kraScore * kra.weightage) / 100;
    countedWeight += kra.weightage;
  }
  if (countedWeight === 0) return null;
  // Re-normalise against the weight actually scored, so a goal set with one
  // KRA still pending assessment isn't silently docked for it.
  return Number(((total / countedWeight) * 100).toFixed(2));
}

export interface RatingScaleRow {
  id: number;
  minScore: number;
  maxScore: number;
}

/** Which configured band a score falls into — never derives the label itself (Q4). */
export function resolveRating<T extends RatingScaleRow>(score: number, scales: T[]): T | null {
  return scales.find((s) => score >= s.minScore && score <= s.maxScore) ?? null;
}
