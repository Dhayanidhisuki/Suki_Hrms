/**
 * GET  /api/courses — HR / L&D: every course with module + enrolment counts.
 *      Anyone else: the published catalogue (no quiz answers).
 * POST /api/courses — create a course (HR / L&D). Body: { code?, title, description?, category?,
 *      level?, skillId?, skillLevelOnCompletionId?, estimatedMinutes?, isMandatory?, validityMonths?, issueCertificate? }
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { learningAuth, isLearningHrOrAdmin, auditLearning } from '@/lib/learning/shared';
import { safeErrorMessage } from '@/lib/safeError';
import { parseCourseHeader } from '@/lib/learning/courseInput';

export async function GET(request: NextRequest) {
  const auth = learningAuth(request);
  if ('error' in auth) return auth.error;
  const isHr = await isLearningHrOrAdmin(request);
  const rows = await prisma.course.findMany({
    where: { companyId: auth.companyId, deletedAt: null, ...(isHr ? {} : { status: 'PUBLISHED' }) },
    orderBy: [{ status: 'asc' }, { title: 'asc' }],
    include: { _count: { select: { modules: true, enrollments: true } } },
  });
  const completed = isHr
    ? await prisma.courseEnrollment.groupBy({ by: ['courseId'], where: { companyId: auth.companyId, status: 'COMPLETED' }, _count: { _all: true } })
    : [];
  const doneBy = new Map(completed.map((c) => [c.courseId, c._count._all]));
  return NextResponse.json({ data: rows.map((r) => ({ ...r, completedCount: doneBy.get(r.id) ?? 0 })), isHr });
}

export async function POST(request: NextRequest) {
  try {
    const auth = learningAuth(request);
    if ('error' in auth) return auth.error;
    if (!(await isLearningHrOrAdmin(request))) return NextResponse.json({ error: 'HR / L&D admin only' }, { status: 403 });
    const parsed = await parseCourseHeader(auth.companyId, await request.json().catch(() => null));
    if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
    let code = parsed.data.code;
    if (!code) {
      const n = await prisma.course.count({ where: { companyId: auth.companyId } });
      code = `CRS-${String(n + 1).padStart(4, '0')}`;
    }
    const dup = await prisma.course.findFirst({ where: { companyId: auth.companyId, code }, select: { id: true } });
    if (dup) return NextResponse.json({ error: `A course with code ${code} already exists` }, { status: 409 });
    const row = await prisma.course.create({ data: { ...parsed.data, code, companyId: auth.companyId, createdByUserId: auth.actor.userId } });
    await auditLearning(auth.companyId, auth.actor, 'Course', row.id, 'CREATE', null, row);
    return NextResponse.json(row, { status: 201 });
  } catch (err) {
    console.error('[courses] POST failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Failed to create course') }, { status: 500 });
  }
}
