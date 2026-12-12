/**
 * GET /api/performance/goal-assignment/[id]/evidence — appraisal evidence
 * (2026-12-08) for the Attendance & Conduct and 360 panels:
 *   weights   the set's snapshot, else the cycle's
 *   attendance  { score, lines, facts } — frozen snapshot once the score is
 *               final, else live from Time Office + the Discipline Register
 *   feedback  360 summary; rater names only for the lead / HR, never the employee
 *   learning  { score, lines, facts } — the Learning part, frozen once final, else live
 * Who: the employee, their managers, HR (same as the goal set itself).
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { canManageGoalsFor, checkPerformanceUserPermission, isGoalOwner, resolveActor } from '@/lib/performance/access';
import { attendanceForGoalSet } from '@/lib/performance/attendanceConduct';
import { feedbackSummary } from '@/lib/performance/feedback360';
import { learningForGoalSet } from '@/lib/performance/learningScore';
import { safeErrorMessage } from '@/lib/safeError';

type Ctx = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, { params }: Ctx) {
  const authErr = await checkPerformanceUserPermission(request);
  if (authErr) return authErr;
  try {
    const scope = getCompanyId(request);
    if ('error' in scope) return scope.error;
    const actor = await resolveActor(request, scope.companyId);
    if (!actor) return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
    const id = Number((await params).id);
    const set = await prisma.employeeGoalSet.findFirst({
      where: { id, companyId: scope.companyId },
      select: {
        id: true, employeeId: true, status: true,
        kpiWeightPct: true, competencyWeightPct: true, attendanceWeightPct: true, feedbackWeightPct: true, learningWeightPct: true,
        attendanceScorePct: true, attendanceSnapshotJson: true, learningScorePct: true, learningSnapshotJson: true,
        cycle: { select: { startDate: true, endDate: true, kpiWeightPct: true, competencyWeightPct: true, attendanceWeightPct: true, feedbackWeightPct: true, learningWeightPct: true } },
      },
    });
    if (!set) return NextResponse.json({ error: 'Goal set not found' }, { status: 404 });
    const owner = isGoalOwner(actor, set.employeeId);
    const manager = await canManageGoalsFor(actor, scope.companyId, set.employeeId);
    if (!owner && !manager) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const w = (a: unknown, b: unknown, d: number) => Number(a ?? b ?? d);
    const weights = {
      kpi: w(set.kpiWeightPct, set.cycle.kpiWeightPct, 100),
      competency: w(set.competencyWeightPct, set.cycle.competencyWeightPct, 0),
      attendance: w(set.attendanceWeightPct, set.cycle.attendanceWeightPct, 0),
      feedback: w(set.feedbackWeightPct, set.cycle.feedbackWeightPct, 0),
      learning: w(set.learningWeightPct, set.cycle.learningWeightPct, 0),
    };

    let attendance: unknown = null;
    if (set.status === 'COMPLETED' && set.attendanceSnapshotJson) {
      try {
        attendance = { ...JSON.parse(set.attendanceSnapshotJson), score: set.attendanceScorePct != null ? Number(set.attendanceScorePct) : null, frozen: true };
      } catch { attendance = null; }
    }
    if (!attendance) {
      const live = await attendanceForGoalSet(scope.companyId, id);
      attendance = live ? { ...live, frozen: false } : null;
    }
    const feedback = await feedbackSummary(scope.companyId, id, { names: manager && !owner });

    let learning: unknown = null;
    if (weights.learning > 0) {
      if (set.status === 'COMPLETED' && set.learningSnapshotJson) {
        try {
          learning = { ...JSON.parse(set.learningSnapshotJson), score: set.learningScorePct != null ? Number(set.learningScorePct) : null, frozen: true };
        } catch { learning = null; }
      }
      if (!learning) {
        const live = await learningForGoalSet(scope.companyId, id);
        learning = live ? { ...live, frozen: false } : null;
      }
    }

    return NextResponse.json({
      period: { from: set.cycle.startDate, to: set.cycle.endDate },
      weights, attendance, feedback, learning, canManageFeedback: manager && !owner && set.status !== 'COMPLETED',
    });
  } catch (err) {
    console.error('[goal-assignment] evidence failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Could not load the appraisal evidence') }, { status: 500 });
  }
}
