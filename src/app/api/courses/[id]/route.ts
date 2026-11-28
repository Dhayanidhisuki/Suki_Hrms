/**
 * GET    /api/courses/[id] — HR / L&D: the course with modules (quiz answers
 *        included). Anyone else: a published course, answers stripped.
 * PUT    /api/courses/[id] — save header and, when `modules` is sent, the module
 *        list in order (HR / L&D). A module learners have progress on can be
 *        edited but not removed.
 * DELETE /api/courses/[id] — archive (soft delete) (HR / L&D).
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { learningAuth, isLearningHrOrAdmin, auditLearning } from '@/lib/learning/shared';
import { learnerModule } from '@/lib/learning/courses';
import { parseCourseHeader, parseModules } from '@/lib/learning/courseInput';
import { safeErrorMessage } from '@/lib/safeError';

type Ctx = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, { params }: Ctx) {
  const auth = learningAuth(request);
  if ('error' in auth) return auth.error;
  const isHr = await isLearningHrOrAdmin(request);
  const course = await prisma.course.findFirst({
    where: { id: Number((await params).id), companyId: auth.companyId, deletedAt: null, ...(isHr ? {} : { status: 'PUBLISHED' }) },
    include: { modules: { orderBy: { sortOrder: 'asc' } } },
  });
  if (!course) return NextResponse.json({ error: 'Course not found' }, { status: 404 });
  if (isHr) return NextResponse.json(course);
  return NextResponse.json({ ...course, modules: course.modules.map((m) => learnerModule(m)) });
}

export async function PUT(request: NextRequest, { params }: Ctx) {
  try {
    const auth = learningAuth(request);
    if ('error' in auth) return auth.error;
    if (!(await isLearningHrOrAdmin(request))) return NextResponse.json({ error: 'HR / L&D admin only' }, { status: 403 });
    const id = Number((await params).id);
    const existing = await prisma.course.findFirst({ where: { id, companyId: auth.companyId, deletedAt: null }, include: { modules: { select: { id: true } } } });
    if (!existing) return NextResponse.json({ error: 'Course not found' }, { status: 404 });

    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const header = await parseCourseHeader(auth.companyId, { ...existing, ...body, code: body.code ?? existing.code });
    if ('error' in header) return NextResponse.json({ error: header.error }, { status: 400 });
    const code = header.data.code ?? existing.code;
    if (code !== existing.code) {
      const dup = await prisma.course.findFirst({ where: { companyId: auth.companyId, code, NOT: { id } }, select: { id: true } });
      if (dup) return NextResponse.json({ error: `A course with code ${code} already exists` }, { status: 409 });
    }

    let modules = null as null | Awaited<ReturnType<typeof parseModules>>;
    if (body.modules !== undefined) {
      modules = parseModules(body.modules);
      if ('error' in modules) return NextResponse.json({ error: modules.error }, { status: 400 });
    }
    if (modules && 'data' in modules) {
      const groupIds = [...new Set(modules.data.map((m) => m.testGroupId).filter((x): x is number => x != null))];
      if (groupIds.length) {
        const found = await prisma.questionBankGroup.count({ where: { id: { in: groupIds }, companyId: auth.companyId, deletedAt: null } });
        if (found !== groupIds.length) return NextResponse.json({ error: 'A lesson test points at a question group that does not exist' }, { status: 400 });
      }
    }
    if ((header.data.status ?? existing.status) === 'PUBLISHED') {
      const count = modules && 'data' in modules ? modules.data.length : existing.modules.length;
      if (count === 0) return NextResponse.json({ error: 'Add at least one module before publishing' }, { status: 400 });
    }

    if (modules && 'data' in modules) {
      const keep = new Set(modules.data.map((m) => m.id).filter((x): x is number => x != null));
      const removed = existing.modules.map((m) => m.id).filter((mid) => !keep.has(mid));
      if (removed.length) {
        const used = await prisma.courseModuleProgress.count({ where: { moduleId: { in: removed } } });
        if (used) return NextResponse.json({ error: 'A module learners have already started cannot be removed — edit it, or archive the course and make a new one' }, { status: 409 });
        await prisma.courseModule.deleteMany({ where: { id: { in: removed }, courseId: id } });
      }
      for (const [i, m] of modules.data.entries()) {
        const data = {
          sortOrder: i, title: m.title, contentType: m.contentType, url: m.url, body: m.body,
          quizJson: m.contentType === 'QUIZ' ? JSON.stringify(m.quiz) : null, passMark: m.passMark, durationMinutes: m.durationMinutes, requiredWatchPct: m.requiredWatchPct, testGroupId: m.testGroupId, testSettingsJson: m.testSettingsJson, repeatUrl: m.repeatUrl,
        };
        if (m.id && existing.modules.some((x) => x.id === m.id)) await prisma.courseModule.update({ where: { id: m.id }, data });
        else await prisma.courseModule.create({ data: { ...data, courseId: id } });
      }
    }

    const updated = await prisma.course.update({ where: { id }, data: { ...header.data, code } });
    await auditLearning(auth.companyId, auth.actor, 'Course', id, 'UPDATE', existing, updated);
    const full = await prisma.course.findUnique({ where: { id }, include: { modules: { orderBy: { sortOrder: 'asc' } } } });
    return NextResponse.json(full);
  } catch (err) {
    console.error('[courses/:id] PUT failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Failed to save course') }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest, { params }: Ctx) {
  const auth = learningAuth(request);
  if ('error' in auth) return auth.error;
  if (!(await isLearningHrOrAdmin(request))) return NextResponse.json({ error: 'HR / L&D admin only' }, { status: 403 });
  const id = Number((await params).id);
  const existing = await prisma.course.findFirst({ where: { id, companyId: auth.companyId, deletedAt: null } });
  if (!existing) return NextResponse.json({ error: 'Course not found' }, { status: 404 });
  await prisma.course.update({ where: { id }, data: { deletedAt: new Date(), status: 'ARCHIVED' } });
  await auditLearning(auth.companyId, auth.actor, 'Course', id, 'ARCHIVE', existing, null);
  return NextResponse.json({ ok: true });
}
