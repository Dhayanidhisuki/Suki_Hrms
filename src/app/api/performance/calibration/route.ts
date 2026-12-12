/**
 * GET /api/performance/calibration?cycleId= — rating distribution for HR
 * calibration: how many employees fall in each band (finalised ones as
 * given, sets waiting at HR Finalisation as projected from their current
 * score) against each band's guideline %. Also returns the projected score /
 * band per waiting set so the finalisation list can show it.
 * The guideline is a soft check (warn only) and is only meaningful for a
 * group of roughly 15+ people.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { checkPerformanceHrPermission } from '@/lib/performance/access';
import { computeFinalScore } from '@/lib/performance/finalize';
import { safeErrorMessage } from '@/lib/safeError';

export async function GET(request: NextRequest) {
  try {
    const scope = getCompanyId(request);
    if ('error' in scope) return scope.error;
    const permErr = await checkPerformanceHrPermission(request);
    if (permErr) return permErr;

    const cycleIdParam = request.nextUrl.searchParams.get('cycleId');
    const cycle = await prisma.performanceCycle.findFirst({
      where: { companyId: scope.companyId, ...(cycleIdParam ? { id: Number(cycleIdParam) } : { status: 'ACTIVE' }) },
      orderBy: { startDate: 'desc' },
      select: { id: true, code: true, name: true },
    });
    if (!cycle) return NextResponse.json({ cycle: null, bands: [], total: 0, projections: [] });

    const [bands, sets] = await Promise.all([
      prisma.ratingScale.findMany({
        where: { companyId: scope.companyId, isActive: true },
        orderBy: [{ sortOrder: 'asc' }, { minScore: 'desc' }],
        select: { id: true, grade: true, label: true, minScore: true, maxScore: true, guidelinePct: true },
      }),
      prisma.employeeGoalSet.findMany({
        where: { companyId: scope.companyId, cycleId: cycle.id, status: { in: ['HR_FINALIZATION', 'COMPLETED'] } },
        select: { id: true, status: true, ratingScaleId: true, overallScore: true },
      }),
    ]);

    const projections: Array<{ goalSetId: number; status: string; score: number | null; kpiScorePct: number | null; competencyScorePct: number | null; attendanceScorePct: number | null; feedbackScorePct: number | null; learningScorePct: number | null; ratingScaleId: number | null }> = [];
    for (const s of sets) {
      if (s.status === 'COMPLETED') {
        projections.push({ goalSetId: s.id, status: s.status, score: s.overallScore != null ? Number(s.overallScore) : null, kpiScorePct: null, competencyScorePct: null, attendanceScorePct: null, feedbackScorePct: null, learningScorePct: null, ratingScaleId: s.ratingScaleId });
      } else {
        const f = await computeFinalScore(scope.companyId, s.id);
        projections.push({ goalSetId: s.id, status: s.status, score: f.overallScore, kpiScorePct: f.kpiScorePct, competencyScorePct: f.competencyScorePct, attendanceScorePct: f.attendanceScorePct, feedbackScorePct: f.feedbackScorePct, learningScorePct: f.learningScorePct, ratingScaleId: f.ratingScaleId });
      }
    }

    const total = projections.length;
    const counts = new Map<number | null, number>();
    for (const p of projections) counts.set(p.ratingScaleId, (counts.get(p.ratingScaleId) ?? 0) + 1);
    const out = bands.map((b) => {
      const count = counts.get(b.id) ?? 0;
      const pct = total ? Number(((count / total) * 100).toFixed(1)) : 0;
      const guideline = b.guidelinePct != null ? Number(b.guidelinePct) : null;
      return {
        id: b.id, grade: b.grade, label: b.label, minScore: Number(b.minScore), maxScore: Number(b.maxScore),
        guidelinePct: guideline, count, pct,
        // Warn when a band is more than 10 points off its guideline.
        offGuideline: guideline != null && total > 0 && Math.abs(pct - guideline) > 10,
      };
    });
    return NextResponse.json({
      cycle,
      total,
      unrated: counts.get(null) ?? 0,
      smallGroup: total < 15,
      bands: out,
      projections,
    });
  } catch (err) {
    console.error('[calibration] GET failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Failed to load calibration') }, { status: 500 });
  }
}
