/**
 * Learning summary for appraisal screens and the manager's team view (Phase 7).
 *
 * GET ?employeeId=N|self[&from=YYYY-MM-DD&to=YYYY-MM-DD]
 *   → { employee, learningKpi, courses, classroom, skills, openNeeds } for one person.
 *   Allowed: HR-side logins (any employee of the company), the employee, their
 *   reporting manager, the manager's manager and the second reporting manager
 *   (appraisal reviewer). The rule: learningSubject in src/lib/learning/learningSummary.ts.
 * GET ?team=1[&from&to]
 *   → { members: [{ employee, skillsShort, skillsTotal, coursesInProgress, coursesOverdue,
 *       coursesDone, openNeeds, learningKpi }] } for the caller's direct reports.
 * Period defaults to the last 12 months. Read-only.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { learningAuth, callerEmployeeId } from '@/lib/learning/shared';
import { learningSubject, learningSummaries, summaryPeriod } from '@/lib/learning/learningSummary';

export async function GET(request: NextRequest) {
  const auth = learningAuth(request);
  if ('error' in auth) return auth.error;
  const companyId = auth.companyId;
  const { from, to } = summaryPeriod(request);

  if (request.nextUrl.searchParams.get('team')) {
    const me = await callerEmployeeId(companyId, auth.actor);
    if (!me) return NextResponse.json({ members: [] });
    const team = await prisma.employee.findMany({
      where: { companyId, reportingManagerId: me, deletedAt: null, status: 'active' },
      orderBy: { firstName: 'asc' },
      select: { id: true, employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true },
    });
    if (!team.length) return NextResponse.json({ members: [], period: { from, to } });
    const rows = await learningSummaries(companyId, team.map((t) => t.id), from, to);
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

  const subject = await learningSubject(request, companyId, auth.actor, request.nextUrl.searchParams.get('employeeId'));
  if ('error' in subject) return NextResponse.json({ error: subject.error }, { status: subject.status });
  const [row] = await learningSummaries(companyId, [subject.employee.id], from, to);
  return NextResponse.json({ employee: subject.employee, period: { from, to }, ...row });
}
