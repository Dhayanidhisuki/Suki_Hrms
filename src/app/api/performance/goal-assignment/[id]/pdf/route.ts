/**
 * GET /api/performance/goal-assignment/[id]/pdf — one employee's appraisal as a
 * PDF (2026-12-12): goals, competencies, score parts, final score and rating,
 * and the Learning section (score pieces, courses, certificates, skill gaps
 * over the cycle). Who: the employee, their managers, HR — same as the goal set.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { canManageGoalsFor, checkPerformanceUserPermission, isGoalOwner, resolveActor } from '@/lib/performance/access';
import { learningForGoalSet } from '@/lib/performance/learningScore';
import { learningSummaries } from '@/lib/learning/learningSummary';
import { generateAppraisalPdf } from '@/lib/performance/appraisalPdf';
import { empId } from '@/lib/employeeId';
import { safeErrorMessage } from '@/lib/safeError';

type Ctx = { params: Promise<{ id: string }> };
const num = (v: unknown) => (v == null ? null : Number(v));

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
      include: {
        cycle: true,
        ratingScale: { select: { grade: true, label: true } },
        kras: { include: { kra: { select: { name: true } }, kpis: { orderBy: { id: 'asc' } } }, orderBy: { id: 'asc' } },
        competencies: { orderBy: { id: 'asc' } },
      },
    });
    if (!set) return NextResponse.json({ error: 'Goal set not found' }, { status: 404 });
    if (!isGoalOwner(actor, set.employeeId) && !(await canManageGoalsFor(actor, scope.companyId, set.employeeId))) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const [employee, company] = await Promise.all([
      prisma.employee.findFirst({
        where: { id: set.employeeId, companyId: scope.companyId },
        select: {
          employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true,
          jobInfos: { where: { effectiveTo: null }, take: 1, select: { department: { select: { name: true } }, designation: { select: { name: true } } } },
        },
      }),
      prisma.company.findUnique({ where: { id: scope.companyId }, select: { name: true } }),
    ]);
    if (!employee) return NextResponse.json({ error: 'Employee not found' }, { status: 404 });

    const w = (a: unknown, b: unknown, dflt: number) => Number(a ?? b ?? dflt);
    const lw = w(set.learningWeightPct, set.cycle.learningWeightPct, 0);
    const to = new Date(set.cycle.endDate);
    to.setUTCHours(23, 59, 59, 999);

    // Learning score lines: frozen with the final score, else live.
    let learningLines: Array<{ label: string; detail: string; score: number | null; weight: number }> | null = null;
    let learningScore = num(set.learningScorePct);
    if (lw > 0) {
      if (set.status === 'COMPLETED' && set.learningSnapshotJson) {
        try { learningLines = (JSON.parse(set.learningSnapshotJson) as { lines?: typeof learningLines }).lines ?? null; } catch { learningLines = null; }
      }
      if (!learningLines) {
        const live = await learningForGoalSet(scope.companyId, id);
        learningLines = live?.lines ?? null;
        if (set.status !== 'COMPLETED') learningScore = live?.score ?? null;
      }
    }
    const [learning] = await learningSummaries(scope.companyId, [set.employeeId], set.cycle.startDate, to, { detail: true });

    const job = employee.jobInfos[0];
    const code = empId(employee);
    const pdf = await generateAppraisalPdf({
      companyId: scope.companyId,
      companyName: company?.name ?? '',
      employee: { name: `${employee.firstName} ${employee.lastName}`.trim(), empId: code, department: job?.department?.name ?? null, designation: job?.designation?.name ?? null },
      cycle: { code: set.cycle.code, name: set.cycle.name, from: set.cycle.startDate, to },
      status: set.status,
      finalizedOn: set.hrFinalizedAt,
      kras: set.kras.map((k) => ({
        name: k.kraName ?? k.kra.name,
        weightage: Number(k.weightage),
        kpis: k.kpis.map((p) => ({
          description: p.description, unit: p.unit, target: Number(p.target), actual: num(p.actualValue), achievementPct: num(p.achievementPct),
          weightage: Number(p.weightage), rating: num(p.reviewerRating ?? p.managerRating ?? p.selfRating),
        })),
      })),
      competencies: set.competencies.map((c) => ({ name: c.name, weightage: Number(c.weightage), self: num(c.selfRating), manager: num(c.managerRating), reviewer: num(c.reviewerRating) })),
      parts: [
        { label: 'KPI', weightPct: w(set.kpiWeightPct, set.cycle.kpiWeightPct, 100), score: num(set.kpiScorePct) },
        { label: 'Competency', weightPct: w(set.competencyWeightPct, set.cycle.competencyWeightPct, 0), score: num(set.competencyScorePct) },
        { label: 'Attendance & conduct', weightPct: w(set.attendanceWeightPct, set.cycle.attendanceWeightPct, 0), score: num(set.attendanceScorePct) },
        { label: '360 feedback', weightPct: w(set.feedbackWeightPct, set.cycle.feedbackWeightPct, 0), score: num(set.feedbackScorePct) },
        { label: 'Learning', weightPct: lw, score: learningScore },
      ],
      final: num(set.overallScore),
      rating: set.ratingScale ? `${set.ratingScale.grade} — ${set.ratingScale.label}` : null,
      learningLines,
      learning: learning ?? null,
    });
    return new NextResponse(Buffer.from(pdf), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="Appraisal-${code.replace(/[^A-Za-z0-9_-]+/g, '-')}-${set.cycle.code.replace(/[^A-Za-z0-9_-]+/g, '-')}.pdf"`,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (err) {
    console.error('[goal-assignment] pdf failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Could not build the appraisal PDF') }, { status: 500 });
  }
}
