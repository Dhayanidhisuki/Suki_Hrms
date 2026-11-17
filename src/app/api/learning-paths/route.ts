/**
 * GET  /api/learning-paths — HR / L&D: all paths with their courses; others: published ones.
 * POST /api/learning-paths { code?, title, description?, audience?, courseIds?: number[] } — create (HR / L&D).
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { learningAuth, isLearningHrOrAdmin, auditLearning } from '@/lib/learning/shared';
import { safeErrorMessage } from '@/lib/safeError';
import { PATH_INCLUDE } from '@/lib/learning/courses';


export async function GET(request: NextRequest) {
  const auth = learningAuth(request);
  if ('error' in auth) return auth.error;
  const isHr = await isLearningHrOrAdmin(request);
  const rows = await prisma.learningPath.findMany({
    where: { companyId: auth.companyId, deletedAt: null, ...(isHr ? {} : { status: 'PUBLISHED' }) },
    orderBy: { title: 'asc' },
    include: PATH_INCLUDE,
  });
  return NextResponse.json({ data: rows });
}

export async function POST(request: NextRequest) {
  try {
    const auth = learningAuth(request);
    if ('error' in auth) return auth.error;
    if (!(await isLearningHrOrAdmin(request))) return NextResponse.json({ error: 'HR / L&D admin only' }, { status: 403 });
    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const title = typeof b.title === 'string' ? b.title.trim().slice(0, 200) : '';
    if (!title) return NextResponse.json({ error: 'Title is required' }, { status: 400 });
    let code = typeof b.code === 'string' && b.code.trim() ? b.code.trim().toUpperCase().slice(0, 30) : '';
    if (!code) code = `LP-${String((await prisma.learningPath.count({ where: { companyId: auth.companyId } })) + 1).padStart(3, '0')}`;
    if (await prisma.learningPath.findFirst({ where: { companyId: auth.companyId, code }, select: { id: true } })) {
      return NextResponse.json({ error: `A path with code ${code} already exists` }, { status: 409 });
    }
    const courseIds = Array.isArray(b.courseIds) ? [...new Set(b.courseIds.map(Number).filter(Number.isInteger))] : [];
    if (courseIds.length) {
      const ok = await prisma.course.count({ where: { companyId: auth.companyId, deletedAt: null, id: { in: courseIds } } });
      if (ok !== courseIds.length) return NextResponse.json({ error: 'Unknown course in the list' }, { status: 400 });
    }
    const row = await prisma.learningPath.create({
      data: {
        companyId: auth.companyId, code, title,
        description: typeof b.description === 'string' ? b.description.slice(0, 2000) : null,
        audience: typeof b.audience === 'string' ? b.audience.slice(0, 200) : null,
        courses: { create: courseIds.map((courseId, i) => ({ courseId, sortOrder: i })) },
      },
      include: PATH_INCLUDE,
    });
    await auditLearning(auth.companyId, auth.actor, 'LearningPath', row.id, 'CREATE', null, row);
    return NextResponse.json(row, { status: 201 });
  } catch (err) {
    console.error('[learning-paths] POST failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Failed to create learning path') }, { status: 500 });
  }
}
