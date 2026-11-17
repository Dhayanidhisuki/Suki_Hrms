/**
 * Monthly KPI tracking (KpiPeriodActual) — the month's score per employee and
 * the roll-up of monthly actuals into the assessment actual.
 *
 * Month score: each KPI's achievement % for that month's actual (same capped
 * formula as the assessment), weighted by KPI weight inside its KRA and KRA
 * weight inside the set — but only over the KPIs that have a value that
 * month, re-normalised, so a half-entered month still gives a fair partial
 * score. SUM-aggregated KPIs (e.g. "4 improvement projects in the year") are
 * left out of a single month's score: one month can't be judged against a
 * cycle total. That score is what the PMS screen offers as the Individual %.
 */

import { prisma } from '@/lib/prisma';
import { achievementPct, isMeasurementType, type AchievementCaps } from './measurement';
import { aggregateActuals } from './industryLibrary';

export interface MonthKpi {
  /** Identifies the KPI's KRA (any string unique per KRA in the set). */
  kraKey: string;
  kraWeight: number;
  kpiWeight: number;
  measurementType: string;
  target: number;
  aggregation: string;
  actual: number | null;
}

export function monthScore(kpis: MonthKpi[], caps: AchievementCaps): number | null {
  const byKra = new Map<string, { kraWeight: number; parts: Array<{ w: number; pct: number }> }>();
  for (const k of kpis) {
    if (k.aggregation === 'SUM' || k.actual == null || !isMeasurementType(k.measurementType)) continue;
    const pct = achievementPct(k.measurementType, k.target, k.actual, caps);
    if (pct == null) continue;
    const entry = byKra.get(k.kraKey) ?? { kraWeight: k.kraWeight, parts: [] };
    entry.parts.push({ w: k.kpiWeight, pct });
    byKra.set(k.kraKey, entry);
  }
  let total = 0;
  let weight = 0;
  for (const { kraWeight, parts } of byKra.values()) {
    const pw = parts.reduce((s, p) => s + p.w, 0);
    if (pw <= 0) continue;
    const kraPct = parts.reduce((s, p) => s + p.pct * p.w, 0) / pw;
    total += kraPct * kraWeight;
    weight += kraWeight;
  }
  return weight > 0 ? Number((total / weight).toFixed(2)) : null;
}

const SET_INCLUDE = {
  cycle: { select: { achievementCapMinPct: true, achievementCapMaxPct: true } },
  kras: {
    orderBy: { id: 'asc' as const },
    include: {
      kpis: {
        orderBy: { id: 'asc' as const },
        include: { kpi: { select: { code: true, name: true, aggregation: true } } },
      },
    },
  },
};

/** Statuses during which monthly actuals can be entered (goals agreed, not yet final). */
export const TRACKABLE_STATUSES = [
  'ACCEPTED', 'SELF_ASSESSMENT', 'MANAGER_ASSESSMENT', 'REVIEWER_ASSESSMENT', 'HR_FINALIZATION', 'ASSESSMENT_RETURNED',
];

/**
 * Month scores for a list of goal sets (by employee) — used by the tracking
 * screen and to suggest the PMS Individual %.
 */
export async function monthScoresForSets(goalSetIds: number[], year: number, month: number) {
  if (goalSetIds.length === 0) return new Map<number, { employeeId: number; scorePct: number | null; entered: number; total: number }>();
  const sets = await prisma.employeeGoalSet.findMany({ where: { id: { in: goalSetIds } }, include: SET_INCLUDE });
  const kpiIds = sets.flatMap((s) => s.kras.flatMap((k) => k.kpis.map((p) => p.id)));
  const actuals = await prisma.kpiPeriodActual.findMany({ where: { goalKpiId: { in: kpiIds }, year, month } });
  const byKpi = new Map(actuals.map((a) => [a.goalKpiId, Number(a.actualValue)]));
  const out = new Map<number, { employeeId: number; scorePct: number | null; entered: number; total: number }>();
  for (const s of sets) {
    const caps = { minAchievementPct: Number(s.cycle.achievementCapMinPct), maxAchievementPct: Number(s.cycle.achievementCapMaxPct) };
    const lines = s.kras.flatMap((kra) => kra.kpis.map((p) => ({
      kraKey: String(kra.id),
      kraWeight: Number(kra.weightage),
      kpiWeight: Number(p.weightage),
      measurementType: p.measurementType,
      target: Number(p.target),
      aggregation: p.kpi.aggregation,
      actual: byKpi.get(p.id) ?? null,
    })));
    out.set(s.id, {
      employeeId: s.employeeId,
      scorePct: monthScore(lines, caps),
      entered: lines.filter((l) => l.actual != null).length,
      total: lines.length,
    });
  }
  return out;
}

/**
 * Roll-up of every month entered so far, per goal KPI — what the assessment
 * screens pre-fill as the actual when nobody has typed one yet.
 */
export async function trackedActualsForSet(goalSetId: number): Promise<Map<number, { value: number; months: number }>> {
  const kpis = await prisma.employeeGoalKpi.findMany({
    where: { goalKra: { goalSetId } },
    select: { id: true, kpi: { select: { aggregation: true } }, periodActuals: { select: { year: true, month: true, actualValue: true } } },
  });
  const out = new Map<number, { value: number; months: number }>();
  for (const k of kpis) {
    const values = k.periodActuals.map((a) => ({ year: a.year, month: a.month, actualValue: Number(a.actualValue) }));
    const value = aggregateActuals(values, k.kpi.aggregation);
    if (value != null) out.set(k.id, { value, months: values.length });
  }
  return out;
}

export { SET_INCLUDE as TRACKING_SET_INCLUDE };
