/**
 * GET  /api/my-courses — the signed-in employee's course enrolments with each
 *      course's modules (learner view — no quiz answers) and their progress,
 *      plus the published catalogue they can still join.
 * POST /api/my-courses { courseId } — self-enrol in a published course.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { learningAuth, callerEmployeeId } from '@/lib/learning/shared';
import { enrollEmployees, learnerModule } from '@/lib/learning/courses';
import { safeErrorMessage } from '@/lib/safeError';

export async function GET(request: NextRequest) {
  const auth = learningAuth(request);
  if ('error' in auth) return auth.error;
  const me = await callerEmployeeId(auth.companyId, auth.actor);
  if (!me) return NextResponse.json({ error: 'This login has no linked employee record' }, { status: 403 });

  const enrollments = await prisma.courseEnrollment.findMany({
    where: { companyId: auth.companyId, employeeId: me, status: { not: 'CANCELLED' } },
    orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
    include: {
      course: { include: { modules: { orderBy: { sortOrder: 'asc' } } } },
      progress: { select: { moduleId: true, completedAt: true, score: true, attempts: true } },
    },
  });
  const pathIds = [...new Set(enrollments.map((e) => e.pathId).filter((x): x is number => x != null))];
  const paths = pathIds.length ? await prisma.learningPath.findMany({ where: { id: { in: pathIds } }, select: { id: true, title: true } }) : [];
  const pathName = new Map(paths.map((p) => [p.id, p.title]));
  const enrolledIds = new Set(enrollments.map((e) => e.courseId));
  const catalogue = await prisma.course.findMany({
    where: { companyId: auth.companyId, deletedAt: null, status: 'PUBLISHED', id: { notIn: [...enrolledIds] } },
    orderBy: { title: 'asc' },
    select: { id: true, code: true, title: true, description: true, category: true, level: true, estimatedMinutes: true, isMandatory: true, issueCertificate: true, _count: { select: { modules: true } } },
  });

  return NextResponse.json({
    enrollments: enrollments.map((e) => ({
      id: e.id,
      status: e.status,
      source: e.source,
      progressPct: Number(e.progressPct),
      dueDate: e.dueDate,
      completedAt: e.completedAt,
      pathTitle: e.pathId ? pathName.get(e.pathId) ?? null : null,
      course: {
        id: e.course.id, code: e.course.code, title: e.course.title, description: e.course.description,
        category: e.course.category, level: e.course.level, estimatedMinutes: e.course.estimatedMinutes,
        issueCertificate: e.course.issueCertificate, isMandatory: e.course.isMandatory,
        modules: e.course.modules.map(learnerModule),
      },
      progress: e.progress.map((p) => ({ moduleId: p.moduleId, completed: !!p.completedAt, score: p.score != null ? Number(p.score) : null, attempts: p.attempts })),
    })),
    catalogue,
  });
}

export async function POST(request: NextRequest) {
  try {
    const auth = learningAuth(request);
    if ('error' in auth) return auth.error;
    const me = await callerEmployeeId(auth.companyId, auth.actor);
    if (!me) return NextResponse.json({ error: 'This login has no linked employee record' }, { status: 403 });
    const body = (await request.json().catch(() => ({}))) as { courseId?: unknown };
    const courseId = Number(body.courseId);
    const course = await prisma.course.findFirst({ where: { id: courseId, companyId: auth.companyId, deletedAt: null, status: 'PUBLISHED' }, select: { id: true } });
    if (!course) return NextResponse.json({ error: 'Course not found' }, { status: 404 });
    // Self-enrolment: the learner chose it, so no mail.
    const result = await enrollEmployees(auth.companyId, [courseId], [me], { source: 'SELF' });
    return NextResponse.json({ created: result.created, existing: result.existing }, { status: 201 });
  } catch (err) {
    console.error('[my-courses] POST failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Could not enrol') }, { status: 500 });
  }
}
