/**
 * PUT    /api/learning-paths/[id] { title?, description?, audience?, status?, courseIds?: number[] (ordered) } (HR / L&D)
 * DELETE /api/learning-paths/[id] — archive (HR / L&D).
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { learningAuth, isLearningHrOrAdmin, auditLearning } from '@/lib/learning/shared';
import { safeErrorMessage } from '@/lib/safeError';
import { PATH_INCLUDE } from '@/lib/learning/courses';

type Ctx = { params: Promise<{ id: string }> };

export async function PUT(request: NextRequest, { params }: Ctx) {
  try {
    const auth = learningAuth(request);
    if ('error' in auth) return auth.error;
    if (!(await isLearningHrOrAdmin(request))) return NextResponse.json({ error: 'HR / L&D admin only' }, { status: 403 });
    const id = Number((await params).id);
    const existing = await prisma.learningPath.findFirst({ where: { id, companyId: auth.companyId, deletedAt: null }, include: { courses: true } });
    if (!existing) return NextResponse.json({ error: 'Learning path not found' }, { status: 404 });
    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const status = typeof b.status === 'string' ? b.status : existing.status;
    if (!['DRAFT', 'PUBLISHED', 'ARCHIVED'].includes(status)) return NextResponse.json({ error: 'Unknown status' }, { status: 400 });

    let courseIds: number[] | null = null;
    if (Array.isArray(b.courseIds)) {
      courseIds = [...new Set(b.courseIds.map(Number).filter(Number.isInteger))];
      const ok = await prisma.course.count({ where: { companyId: auth.companyId, deletedAt: null, id: { in: courseIds } } });
      if (ok !== courseIds.length) return NextResponse.json({ error: 'Unknown course in the list' }, { status: 400 });
    }
    const finalCourses = courseIds ?? existing.courses.map((c) => c.courseId);
    if (status === 'PUBLISHED') {
      if (finalCourses.length === 0) return NextResponse.json({ error: 'Add at least one course before publishing' }, { status: 400 });
      const unpublished = await prisma.course.count({ where: { id: { in: finalCourses }, status: { not: 'PUBLISHED' } } });
      if (unpublished) return NextResponse.json({ error: 'Publish every course in the path first' }, { status: 409 });
    }

    await prisma.$transaction([
      ...(courseIds ? [
        prisma.learningPathCourse.deleteMany({ where: { pathId: id } }),
        prisma.learningPathCourse.createMany({ data: courseIds.map((courseId, i) => ({ pathId: id, courseId, sortOrder: i })) }),
      ] : []),
      prisma.learningPath.update({
        where: { id },
        data: {
          ...(typeof b.title === 'string' && b.title.trim() ? { title: b.title.trim().slice(0, 200) } : {}),
          ...(b.description !== undefined ? { description: typeof b.description === 'string' ? b.description.slice(0, 2000) : null } : {}),
          ...(b.audience !== undefined ? { audience: typeof b.audience === 'string' ? b.audience.slice(0, 200) : null } : {}),
          status,
        },
      }),
    ]);
    const row = await prisma.learningPath.findUnique({ where: { id }, include: PATH_INCLUDE });
    await auditLearning(auth.companyId, auth.actor, 'LearningPath', id, 'UPDATE', existing, row);
    return NextResponse.json(row);
  } catch (err) {
    console.error('[learning-paths/:id] PUT failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Failed to save learning path') }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest, { params }: Ctx) {
  const auth = learningAuth(request);
  if ('error' in auth) return auth.error;
  if (!(await isLearningHrOrAdmin(request))) return NextResponse.json({ error: 'HR / L&D admin only' }, { status: 403 });
  const id = Number((await params).id);
  const existing = await prisma.learningPath.findFirst({ where: { id, companyId: auth.companyId, deletedAt: null } });
  if (!existing) return NextResponse.json({ error: 'Learning path not found' }, { status: 404 });
  await prisma.learningPath.update({ where: { id }, data: { deletedAt: new Date(), status: 'ARCHIVED' } });
  await auditLearning(auth.companyId, auth.actor, 'LearningPath', id, 'ARCHIVE', existing, null);
  return NextResponse.json({ ok: true });
}
