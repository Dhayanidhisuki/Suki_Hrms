import { describe, expect, it } from 'vitest';
import { aggregateActuals, INDUSTRY_PRESETS, ROLE_PACKS } from '@/lib/performance/industryLibrary';
import { monthScore } from '@/lib/performance/tracking';
import { blendScore, competencyScore } from '@/lib/performance/finalize';

const CAPS = { minAchievementPct: 0, maxAchievementPct: 120 };

describe('industry library', () => {
  it('every role pack keeps Model A weightage (KRAs 100, KPIs 100 per KRA)', () => {
    for (const p of ROLE_PACKS) {
      expect(p.kras.reduce((s, k) => s + k.weightage, 0), p.key).toBe(100);
      for (const k of p.kras) expect(k.kpis.reduce((s, x) => s + x.weightage, 0), `${p.key} ${k.code}`).toBe(100);
    }
  });

  it('codes are unique across the whole library', () => {
    const kpi = ROLE_PACKS.flatMap((p) => p.kras.flatMap((k) => k.kpis.map((x) => x.code)));
    const kra = ROLE_PACKS.flatMap((p) => p.kras.map((k) => k.code));
    const tpl = ROLE_PACKS.map((p) => p.templateCode);
    expect(new Set(kpi).size).toBe(kpi.length);
    expect(new Set(kra).size).toBe(kra.length);
    expect(new Set(tpl).size).toBe(tpl.length);
  });

  it('presets blend to 100 and competency weights total 100', () => {
    for (const p of Object.values(INDUSTRY_PRESETS)) {
      expect(p.kpiWeightPct + p.competencyWeightPct).toBe(100);
      expect(p.competencies.reduce((s, c) => s + c.weightage, 0)).toBe(100);
    }
  });
});

describe('aggregateActuals', () => {
  const months = [
    { year: 2026, month: 4, actualValue: 80 },
    { year: 2026, month: 6, actualValue: 90 },
    { year: 2026, month: 5, actualValue: 70 },
  ];
  it('averages, totals or takes the latest month', () => {
    expect(aggregateActuals(months, 'AVERAGE')).toBe(80);
    expect(aggregateActuals(months, 'SUM')).toBe(240);
    expect(aggregateActuals(months, 'LATEST')).toBe(90);
    expect(aggregateActuals([], 'AVERAGE')).toBeNull();
  });
});

describe('monthScore', () => {
  const base = { measurementType: 'HIGHER_IS_BETTER', aggregation: 'AVERAGE' };
  it('weights KPIs inside a KRA and KRAs inside the set', () => {
    const score = monthScore([
      { ...base, kraKey: 'A', kraWeight: 60, kpiWeight: 50, target: 100, actual: 100 }, // 100%
      { ...base, kraKey: 'A', kraWeight: 60, kpiWeight: 50, target: 100, actual: 80 }, //  80%  → KRA A 90
      { ...base, kraKey: 'B', kraWeight: 40, kpiWeight: 100, target: 10, actual: 5 }, //   50%  → KRA B 50
    ], CAPS);
    expect(score).toBe(74); // 90×0.6 + 50×0.4
  });

  it('re-normalises over the KPIs entered, and leaves out SUM KPIs', () => {
    const score = monthScore([
      { ...base, kraKey: 'A', kraWeight: 50, kpiWeight: 50, target: 100, actual: 90 },
      { ...base, kraKey: 'A', kraWeight: 50, kpiWeight: 50, target: 100, actual: null },
      { ...base, aggregation: 'SUM', kraKey: 'B', kraWeight: 50, kpiWeight: 100, target: 4, actual: 1 },
    ], CAPS);
    expect(score).toBe(90);
  });

  it('scores zero scrap as the cap and returns null with nothing entered', () => {
    expect(monthScore([{ kraKey: 'A', kraWeight: 100, kpiWeight: 100, measurementType: 'LOWER_IS_BETTER', aggregation: 'AVERAGE', target: 1, actual: 0 }], CAPS)).toBe(120);
    expect(monthScore([{ ...base, kraKey: 'A', kraWeight: 100, kpiWeight: 100, target: 1, actual: null }], CAPS)).toBeNull();
  });
});

describe('competency score and blend', () => {
  it('uses the latest stage rating, weighted, on a 0-100 scale', () => {
    expect(competencyScore([
      { weightage: 50, selfRating: 5, managerRating: 4, reviewerRating: null }, // manager 4 → 80
      { weightage: 50, selfRating: 3, managerRating: null, reviewerRating: null }, // self 3 → 60
    ])).toBe(70);
    expect(competencyScore([])).toBeNull();
  });

  it('blends KPI and competency scores by the cycle weights', () => {
    expect(blendScore(100, 60, 80, 20)).toBe(92);
    expect(blendScore(100, null, 80, 20)).toBe(100); // no competencies → KPI only
    expect(blendScore(100, 60, 100, 0)).toBe(100);
    expect(blendScore(null, 60, 70, 30)).toBeNull();
  });
});
