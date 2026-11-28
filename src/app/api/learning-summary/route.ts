/**
 * Learning summary for appraisal screens and the manager's team view (Phase 7).
 *
 * GET ?employeeId=N[&from=YYYY-MM-DD&to=YYYY-MM-DD]
 *   → { employee, learningKpi, courses, classroom, skills, openNeeds } for one person.
 *   Allowed: HR-side logins (any employee of the company), the employee, their
 *   reporting manager, and the manager's manager (appraisal reviewer).
 * GET ?team=1[&from&to]
 *   → { members: [{ employee, skillsShort, skillsTotal, coursesInProgress, coursesOverdue,
 *       coursesDone, openNeeds, learningKpi }] } for the caller's direct reports.
 * Period defaults to the last 12 months. Read-only.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { learningAuth, isLearningHrSide, callerEmployeeId } from '@/lib/learning/shared';
import { skillRowsFor } from '@/lib/learning/skillGaps';
import { onTimeCompletionPct } from '@/lib/learning/performanceLink';

const OPEN_NEED = ['DRAFT', 'SUBMITTED', 'PENDING', 'APPROVED', 'RETURNED', 'PLANNED'];
const DAY = 86_400_000;

function period(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  const to = p.get('to') ? new Date(`${p.get('to')}T23:59:59`) : new Date();
  const from = p.get('from') ? new Date(`${p.get('from')}T00:00:00`) : new Date(to.getTime() - 365 * DAY);
  return { from: Number.isNaN(from.getTime()) ? new Date(Date.now() - 365 * DAY) : from, to: Number.isNaN(to.getTime()) ? new Date() : to };
}

async function summaries(companyId: number, employeeIds: number[], from: Date, to: Date) {
  const now = new Date();
  const [enrolments, history, needs, skills] = await Promise.all([
    prisma.courseEnrollment.findMany({
      where: { companyId, employeeId: { in: employeeIds }, status: { not: 'CANCELLED' } },
      orderBy: { createdAt: 'desc' },
      select: {
        employeeId: true, status: true, progressPct: true, dueDate: true, completedAt: true,
        course: { select: { id: true, title: true, modules: { where: { contentType: 'FINAL_TEST' }, select: { id: true } } } },
        progress: { select: { moduleId: true, score: true } },
      },
    }),
    prisma.trainingHistory.findMany({
      where: { companyId, employeeId: { in: employeeIds }, deletedAt: null, isActive: true, OR: [{ scheduledDate: { gte: from, lte: to } }, { scheduledDate: null, createdAt: { gte: from, lte: to } }] },
      orderBy: { scheduledDate: 'desc' },
      select: { employeeId: true, programName: true, scheduledDate: true, result: true, score: true, attendanceStatus: true },
    }),
    prisma.trainingNeedRequest.findMany({
      where: { companyId, employeeId: { in: employeeIds }, deletedAt: null, status: { in: OPEN_NEED } },
      orderBy: { createdAt: 'desc' },
      select: { employeeId: true, id: true, source: true, status: true, reason: true, skillId: true },
    }),
    skillRowsFor(companyId, employeeIds),
  ]);
  return employeeIds.map((id) => {
    const mine = enrolments.filter((e) => e.employeeId === id);
    const courses = mine.map((e) => {
      const finalIds = new Set(e.course.modules.map((m) => m.id));
      const finalScore = e.progress.find((p) => finalIds.has(p.moduleId) && p.score != null)?.score;
      const overdue = !!e.dueDate && e.status !== 'COMPLETED' && e.dueDate < now;
      return {
        courseId: e.course.id, title: e.course.title, status: e.status, progressPct: Number(e.progressPct),
        dueDate: e.dueDate, completedAt: e.completedAt, finalScore: finalScore == null ? null : Number(finalScore), overdue,
      };
    });
    const skillRows = skills.filter((s) => s.employeeId === id).map((s) => ({
      skillId: s.skillId, skill: s.skillName, current: s.currentLevel, currentName: s.currentName, required: s.requiredLevel, requiredName: s.requiredName, gap: s.gap, expired: !!s.expiredAt,
    }));
    return {
      employeeId: id,
      learningKpi: onTimeCompletionPct(mine, from, to),
      courses,
      classroom: history.filter((h) => h.employeeId === id).map((h) => ({ program: h.programName, date: h.scheduledDate, result: h.result, score: h.score == null ? null : Number(h.score), attendance: h.attendanceStatus })),
      skills: skillRows,
      openNeeds: needs.filter((n) => n.employeeId === id).map((n) => ({ id: n.id, source: n.source, status: n.status, reason: n.reason })),
    };
  });
}

export async function GET(request: NextRequest) {
  const auth = learningAuth(request);
  if ('error' in auth) return auth.error;
  const companyId = auth.companyId;
  const { from, to } = period(request);
  const hrSide = await isLearningHrSide(request);
  const me = await callerEmployeeId(companyId, auth.actor);

  if (request.nextUrl.searchParams.get('team')) {
    if (!me) return NextResponse.json({ members: [] });
    const team = await prisma.employee.findMany({
      where: { companyId, reportingManagerId: me, deletedAt: null, status: 'active' },
      orderBy: { firstName: 'asc' },
      select: { id: true, employeeCode: true, firstName: true, lastName: true },
    });
    if (!team.length) return NextResponse.json({ members: [], period: { from, to } });
    const rows = await summaries(companyId, team.map((t) => t.id), from, to);
    const byId = new Map(rows.map((r) => [r.employeeId, r]));
    return NextResponse.json({
      period: { from, to },
      members: team.map((t) => {
        const r = byId.get(t.id)!;
        return {
          employee: t,
          skillsTotal: r.skills.length,
          skillsShort: r.skills.filter((s) => s.gap > 0).length,
          shortSkills: r.skills.filter((s) => s.gap > 0).map((s) => `${s.skill} ${s.current}/${s.required}`),
          coursesInProgress: r.courses.filter((c) => c.status !== 'COMPLETED').length,
          coursesOverdue: r.courses.filter((c) => c.overdue).length,
          coursesDone: r.courses.filter((c) => c.status === 'COMPLETED').length,
          classroomDone: r.classroom.length,
          openNeeds: r.openNeeds.length,
          learningKpi: r.learningKpi,
        };
      }),
    });
  }

  const employeeId = Number(request.nextUrl.searchParams.get('employeeId'));
  if (!Number.isInteger(employeeId) || employeeId <= 0) return NextResponse.json({ error: 'employeeId is required' }, { status: 400 });
  const emp = await prisma.employee.findFirst({
    where: { id: employeeId, companyId, deletedAt: null },
    select: { id: true, employeeCode: true, firstName: true, lastName: true, reportingManagerId: true, reportingManager: { select: { reportingManagerId: true } } },
  });
  if (!emp) return NextResponse.json({ error: 'Employee not found' }, { status: 404 });
  const allowed = hrSide || (me != null && (me === emp.id || me === emp.reportingManagerId || me === emp.reportingManager?.reportingManagerId));
  if (!allowed) return NextResponse.json({ error: 'You can see the learning of yourself and your team only' }, { status: 403 });
  const [row] = await summaries(companyId, [emp.id], from, to);
  const { reportingManagerId: _rm, reportingManager: _m, ...employee } = emp;
  return NextResponse.json({ employee, period: { from, to }, ...row });
}
