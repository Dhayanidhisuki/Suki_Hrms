/**
 * Learning ↔ Performance (Phase 7, 2026-11-28).
 *
 *   Masters → Learning → Performance Link maps an appraisal KPI (by Kpi.code) or
 *   competency (by its code) to the skill level that supports it. When HR finalises
 *   an appraisal, a weak result (competency rated 2/5 or lower, KPI under 60% of
 *   target — the existing rule in automation.ts) on a linked item whose employee is
 *   below that level becomes a skill-based training need: skill, current → required
 *   level, the best classroom program, and the suggested online course; with
 *   auto-assign on, the course is assigned straight away. Unlinked weak items keep
 *   the old text-only need.
 *
 *   Learning summary (appraisal screens + manager team view): courses, classroom
 *   training, skills vs the job's levels, open needs, and the learning KPI —
 *   courses due in the period finished on time.
 */

import { prisma } from '@/lib/prisma';

export type LinkSource = 'KPI' | 'COMPETENCY';
export interface PerformanceLinkInput { sourceType: LinkSource; sourceCode: string; skillId: number; levelId: number }

/** Validates / de-duplicates the master's rows (pure, tested). One row per source item. */
export function cleanLinks(raw: unknown, skillIds: Set<number>, levelIds: Set<number>): { links: PerformanceLinkInput[] } | { error: string } {
  if (!Array.isArray(raw)) return { error: 'Send a list of links' };
  const seen = new Set<string>();
  const out: PerformanceLinkInput[] = [];
  for (const [i, r] of raw.entries()) {
    const row = (r ?? {}) as Record<string, unknown>;
    const sourceType = String(row.sourceType ?? '').toUpperCase();
    const sourceCode = String(row.sourceCode ?? '').trim();
    const skillId = Number(row.skillId);
    const levelId = Number(row.levelId);
    const n = i + 1;
    if (sourceType !== 'KPI' && sourceType !== 'COMPETENCY') return { error: `Row ${n}: choose KPI or Competency` };
    if (!sourceCode) return { error: `Row ${n}: choose the ${sourceType === 'KPI' ? 'KPI' : 'competency'}` };
    if (sourceCode.length > 30) return { error: `Row ${n}: code is too long` };
    if (!skillIds.has(skillId)) return { error: `Row ${n}: choose a skill` };
    if (!levelIds.has(levelId)) return { error: `Row ${n}: choose the level` };
    const key = `${sourceType}|${sourceCode.toLowerCase()}`;
    if (seen.has(key)) return { error: `Row ${n}: ${sourceCode} is linked twice — keep one row per ${sourceType === 'KPI' ? 'KPI' : 'competency'}` };
    seen.add(key);
    out.push({ sourceType, sourceCode, skillId, levelId });
  }
  return { links: out };
}

/** The link for a weak appraisal item, if any (pure, tested). Codes compare without case. */
export function linkFor<T extends { sourceType: string; sourceCode: string }>(links: T[], type: LinkSource, code: string): T | null {
  const c = code.trim().toLowerCase();
  return links.find((l) => l.sourceType === type && l.sourceCode.trim().toLowerCase() === c) ?? null;
}

/**
 * Learning KPI (pure, tested): of the courses due inside the period, the share
 * finished on or before the due date. null when nothing was due.
 */
export function onTimeCompletionPct(items: Array<{ dueDate: Date | null; completedAt: Date | null }>, from: Date, to: Date): number | null {
  const due = items.filter((i) => i.dueDate && i.dueDate >= from && i.dueDate <= to);
  if (!due.length) return null;
  const ok = due.filter((i) => i.completedAt && i.dueDate && i.completedAt.getTime() <= i.dueDate.getTime() + 86_399_999).length;
  return Math.round((ok / due.length) * 100);
}

export async function performanceLinks(companyId: number) {
  return prisma.learningPerformanceLink.findMany({ where: { companyId }, select: { sourceType: true, sourceCode: true, skillId: true, levelId: true } }).catch(() => []);
}
