/**
 * Effectiveness of online courses.
 *   GET   completed courses with their manager evaluation, if any.
 *         HR / L&D admin sees everyone; a reporting manager their direct reports.
 *         ?team=1 limits anyone to their own direct reports.
 *   POST  { enrollmentId, ratings 1–5, remarks } — HR / L&D admin or the
 *         employee's reporting manager; nobody evaluates themselves.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { auditLearning, callerEmployeeId, isLearningHrOrAdmin, learningAuth, selfAndTeamEmployeeIds } from '@/lib/learning/shared';
import { applyCourseEvaluation } from '@/lib/learning/courseEffectiveness';
import { MANAGER_RATING_FIELDS, managerAverage } from '@/lib/learning/sessionOutcome';
import { safeErrorMessage } from '@/lib/safeError';

const rating = z.coerce.number().int().min(1).max(5).nullable().optional();
const schema = z.object({
  enrollmentId: z.coerce.number().int().positive(),
  applicationOfLearning: rating,
  behavioralChange: rating,
  skillImprovement: rating,
  productivityImprovement: rating,
  qualityImprovement: rating,
  remarks: z.string().max(500).nullable().optional(),
});

export async function GET(request: NextRequest) {
  try {
    const auth = learningAuth(request);
    if ('error' in auth) return auth.error;
    const { companyId, actor } = auth;
    const hr = request.nextUrl.searchParams.get('team') !== '1' && (await isLearningHrOrAdmin(request));
    const me = await callerEmployeeId(companyId, actor);
    const team = hr ? null : [...(await selfAndTeamEmployeeIds(companyId, actor))].filter((id) => id !== me);

    const enrollments = await prisma.courseEnrollment.findMany({
      where: { companyId, status: 'COMPLETED', ...(team ? { employeeId: { in: team } } : {}) },
      select: { id: true, employeeId: true, cycle: true, completedAt: true, course: { select: { title: true } } },
      orderBy: { completedAt: 'desc' },
      take: 500,
    });
    const [employees, evaluations] = await Promise.all([
      prisma.employee.findMany({ where: { companyId, id: { in: enrollments.map((e) => e.employeeId) } }, select: { id: true, firstName: true, lastName: true, employeeCode: true } }),
      prisma.courseEffectiveness.findMany({ where: { companyId, enrollmentId: { in: enrollments.map((e) => e.id) } } }),
    ]);
    return NextResponse.json({
      data: enrollments.map((e) => {
        const who = employees.find((x) => x.id === e.employeeId);
        const ev = evaluations.find((x) => x.enrollmentId === e.id && x.cycle === e.cycle) ?? null;
        return {
          enrollmentId: e.id,
          employee: who ? [who.firstName, who.lastName].filter(Boolean).join(' ') : `#${e.employeeId}`,
          employeeCode: who?.employeeCode ?? '',
          course: e.course.title,
          completedAt: e.completedAt,
          evaluation: ev,
          average: managerAverage(ev),
          canEvaluate: e.employeeId !== me,
        };
      }),
    });
  } catch (err) {
    console.error('[training-effectiveness/online] list failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Could not load online course evaluations') }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = learningAuth(request);
    if ('error' in auth) return auth.error;
    const { companyId, actor } = auth;
    const parsed = schema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ error: 'Ratings must be between 1 and 5' }, { status: 400 });
    const { enrollmentId, remarks, ...given } = parsed.data;
    if (MANAGER_RATING_FIELDS.every((f) => given[f] == null)) return NextResponse.json({ error: 'Give at least one rating' }, { status: 400 });

    const enrollment = await prisma.courseEnrollment.findFirst({
      where: { id: enrollmentId, companyId, status: 'COMPLETED' },
      select: { id: true, employeeId: true, courseId: true, cycle: true },
    });
    if (!enrollment) return NextResponse.json({ error: 'Completed course not found' }, { status: 404 });

    const me = await callerEmployeeId(companyId, actor);
    const isManager = me
      ? !!(await prisma.employee.findFirst({ where: { id: enrollment.employeeId, companyId, reportingManagerId: me }, select: { id: true } }))
      : false;
    if (enrollment.employeeId === me || !(isManager || (await isLearningHrOrAdmin(request)))) {
      return NextResponse.json({ error: "Only HR or the employee's reporting manager can evaluate" }, { status: 403 });
    }

    const key = { companyId_enrollmentId_cycle: { companyId, enrollmentId, cycle: enrollment.cycle } };
    const previous = await prisma.courseEffectiveness.findUnique({ where: key });
    const data = { ...given, remarks: remarks ?? null, evaluatedByUserId: actor.userId };
    const record = await prisma.courseEffectiveness.upsert({
      where: key,
      create: { companyId, enrollmentId, cycle: enrollment.cycle, courseId: enrollment.courseId, employeeId: enrollment.employeeId, ...data },
      update: data,
    });
    await auditLearning(companyId, actor, 'CourseEffectiveness', record.id, previous ? 'UPDATE' : 'CREATE', previous, record);
    const result = await applyCourseEvaluation({ companyId, actor, employeeId: enrollment.employeeId, courseId: enrollment.courseId, record, previous })
      .catch((err) => { console.warn('[training-effectiveness/online] applying failed', err); return 'NONE' as const; });
    return NextResponse.json({ record, result }, { status: 201 });
  } catch (err) {
    console.error('[training-effectiveness/online] save failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Could not save the evaluation') }, { status: 500 });
  }
}
