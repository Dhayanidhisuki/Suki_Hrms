/**
 * GET /api/reports/performance/appraisal-results?cycleId=&departmentId=&status=
 *
 * Appraisal results for one cycle (2026-12-12): one row per goal set that has
 * reached the assessment stages, with the score parts (KPI, competency,
 * attendance & conduct, 360, learning), the final score and rating, and what
 * the employee did in Learning over the cycle period — courses completed /
 * due, certificates issued, skills below the job's level, and the learning
 * KPI (courses due in the period finished on time).
 *
 * Scores are the stored ones: filled in when the appraisal is completed.
 * Scope: HR sees the company, a manager their reporting lines and themselves.
 * Read-only.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { empId } from '@/lib/employeeId';
import { getCompanyId } from '@/lib/companyScope';
import { checkPerformanceUserPermission, resolveActor } from '@/lib/performance/access';
import { learningSummaries } from '@/lib/learning/learningSummary';
import { safeErrorMessage } from '@/lib/safeError';

/** Goal-set statuses from self-assessment on — the ones that have (or will have) a result. */
const RESULT_STATUSES = [
  'SELF_ASSESSMENT', 'MANAGER_ASSESSMENT', 'REVIEWER_ASSESSMENT', 'HR_FINALIZATION', 'ASSESSMENT_RETURNED', 'COMPLETED',
];

const num = (v: unknown) => (v == null ? null : Number(v));

export async function GET(request: NextRequest) {
  const authErr = await checkPerformanceUserPermission(request);
  if (authErr) return authErr;
  try {
    const scope = getCompanyId(request);
    if ('error' in scope) return scope.error;
    const actor = await resolveActor(request, scope.companyId);
    if (!actor) return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });

    const sp = request.nextUrl.searchParams;
    const cycleId = Number(sp.get('cycleId'));
    if (!Number.isInteger(cycleId) || cycleId <= 0) return NextResponse.json({ error: 'cycleId is required' }, { status: 400 });
    const cycle = await prisma.performanceCycle.findFirst({
      where: { id: cycleId, companyId: scope.companyId },
      select: {
        id: true, code: true, name: true, startDate: true, endDate: true, status: true,
        kpiWeightPct: true, competencyWeightPct: true, attendanceWeightPct: true, feedbackWeightPct: true, learningWeightPct: true,
      },
    });
    if (!cycle) return NextResponse.json({ error: 'Cycle not found' }, { status: 404 });

    const departmentId = Number(sp.get('departmentId')) || null;
    const status = sp.get('status');

    let reportingScope: object = {};
    if (!actor.isHr) {
      if (actor.employeeId == null) return NextResponse.json({ error: 'Forbidden — no employee record linked to this login' }, { status: 403 });
      reportingScope = { OR: [{ reportingManagerId: actor.employeeId }, { secondReportingManagerId: actor.employeeId }, { id: actor.employeeId }] };
    }

    // Employees in scope (department filter on the current job), then their goal sets.
    const employees = await prisma.employee.findMany({
      where: {
        companyId: scope.companyId,
        deletedAt: null,
        ...(departmentId ? { jobInfos: { some: { effectiveTo: null, departmentId } } } : {}),
        AND: [reportingScope],
      },
      select: {
        id: true, employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true,
        jobInfos: { where: { effectiveTo: null }, take: 1, select: { department: { select: { name: true } }, designation: { select: { name: true } } } },
      },
    });
    const empById = new Map(employees.map((e) => [e.id, e]));
    const sets = (await prisma.employeeGoalSet.findMany({
      where: {
        companyId: scope.companyId,
        cycleId,
        employeeId: { in: employees.map((e) => e.id) },
        status: status && RESULT_STATUSES.includes(status) ? status : { in: RESULT_STATUSES },
      },
      select: {
        id: true, employeeId: true, status: true, ratingScaleId: true,
        kpiScorePct: true, competencyScorePct: true, attendanceScorePct: true, feedbackScorePct: true, learningScorePct: true, overallScore: true,
        hrFinalizedAt: true,
      },
    })).filter((s) => empById.has(s.employeeId));
    const scales = await prisma.ratingScale.findMany({
      where: { companyId: scope.companyId, id: { in: [...new Set(sets.map((s) => s.ratingScaleId).filter((x): x is number => x != null))] } },
      select: { id: true, grade: true, label: true },
    });
    const scaleById = new Map(scales.map((r) => [r.id, r]));

    const to = new Date(cycle.endDate);
    to.setUTCHours(23, 59, 59, 999);
    const from = cycle.startDate;
    const summaries = sets.length ? await learningSummaries(scope.companyId, [...new Set(sets.map((s) => s.employeeId))], from, to, { detail: true }) : [];
    const byEmployee = new Map(summaries.map((s) => [s.employeeId, s]));
    const inPeriod = (d: Date | null) => !!d && d >= from && d <= to;

    const data = sets.map((s) => {
      const emp = empById.get(s.employeeId)!;
      const job = emp.jobInfos[0];
      const scale = s.ratingScaleId != null ? scaleById.get(s.ratingScaleId) : undefined;
      const l = byEmployee.get(s.employeeId);
      const due = l?.courses.filter((c) => inPeriod(c.dueDate)) ?? [];
      return {
        id: s.id,
        employeeId: s.employeeId,
        empId: empId(emp),
        employeeName: `${emp.firstName} ${emp.lastName}`.trim(),
        department: job?.department?.name ?? null,
        designation: job?.designation?.name ?? null,
        status: s.status,
        kpi: num(s.kpiScorePct),
        competency: num(s.competencyScorePct),
        attendance: num(s.attendanceScorePct),
        feedback: num(s.feedbackScorePct),
        learning: num(s.learningScorePct),
        final: num(s.overallScore),
        rating: scale ? `${scale.grade} — ${scale.label}` : null,
        finalizedOn: s.hrFinalizedAt,
        coursesCompleted: l?.courses.filter((c) => inPeriod(c.completedAt)).length ?? 0,
        coursesDue: due.length,
        certificates: l?.certificates.filter((c) => inPeriod(c.issueDate)).length ?? 0,
        skillGaps: l?.skills.filter((k) => k.gap > 0 || k.expired).length ?? 0,
        learningKpi: l?.learningKpi ?? null,
      };
    }).sort((a, b) => a.empId.localeCompare(b.empId, undefined, { numeric: true }));

    const completed = data.filter((r) => r.status === 'COMPLETED');
    const avg = (xs: Array<number | null>) => {
      const v = xs.filter((x): x is number => x != null);
      return v.length ? Number((v.reduce((a, b) => a + b, 0) / v.length).toFixed(1)) : null;
    };
    return NextResponse.json({
      cycle: { ...cycle, kpiWeightPct: num(cycle.kpiWeightPct), competencyWeightPct: num(cycle.competencyWeightPct), attendanceWeightPct: num(cycle.attendanceWeightPct), feedbackWeightPct: num(cycle.feedbackWeightPct), learningWeightPct: num(cycle.learningWeightPct) },
      data,
      summary: {
        total: data.length,
        completed: completed.length,
        avgFinal: avg(completed.map((r) => r.final)),
        avgLearning: avg(completed.map((r) => r.learning)),
        avgLearningKpi: avg(data.map((r) => r.learningKpi)),
        withSkillGaps: data.filter((r) => r.skillGaps > 0).length,
      },
    });
  } catch (err) {
    console.error('[reports/performance/appraisal-results] GET failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Failed to build the appraisal results report') }, { status: 500 });
  }
}
