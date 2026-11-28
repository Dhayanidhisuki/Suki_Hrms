/**
 * Training Catalogue (Masters → Learning): every training in one list — online
 * courses and classroom programs — with the skill it builds and the level step
 * (from → to). The step is what matches a training to a skill gap.
 * GET   → { items, skills, levels }
 * PATCH { type: 'ONLINE' | 'CLASSROOM', id, skillId, fromLevelId, toLevelId } — HR / admin.
 * Content stays where it is built: online lessons in Learning → Online Courses,
 * classroom details in Classroom Setup → Programs.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { learningAuth, isLearningHrOrAdmin, auditLearning } from '@/lib/learning/shared';
import { safeErrorMessage } from '@/lib/safeError';

export async function GET(request: NextRequest) {
  const auth = learningAuth(request);
  if ('error' in auth) return auth.error;
  const c = auth.companyId;
  const [courses, programs, skills, levels] = await Promise.all([
    prisma.course.findMany({
      where: { companyId: c, deletedAt: null },
      orderBy: { title: 'asc' },
      select: { id: true, code: true, title: true, category: true, status: true, estimatedMinutes: true, isMandatory: true, skillId: true, skillFromLevelId: true, skillLevelOnCompletionId: true, _count: { select: { modules: true, enrollments: true } } },
    }),
    prisma.trainingProgram.findMany({
      where: { companyId: c, deletedAt: null },
      orderBy: { name: 'asc' },
      select: { id: true, code: true, name: true, category: true, isActive: true, duration: true, durationUnit: true, isMandatory: true, skillId: true, fromLevelId: true, toLevelId: true },
    }),
    prisma.skill.findMany({ where: { companyId: c, deletedAt: null }, orderBy: { name: 'asc' }, select: { id: true, name: true, practicalSignOff: true } }),
    prisma.skillLevel.findMany({ where: { companyId: c, deletedAt: null, isActive: true }, orderBy: { levelNumber: 'asc' }, select: { id: true, levelNumber: true, name: true } }),
  ]);
  const items = [
    ...courses.map((x) => ({
      key: `ONLINE-${x.id}`, type: 'ONLINE' as const, id: x.id, code: x.code, title: x.title, category: x.category,
      status: x.status, length: x.estimatedMinutes ? `${x.estimatedMinutes} min` : null, mandatory: x.isMandatory,
      lessons: x._count.modules, learners: x._count.enrollments,
      skillId: x.skillId, fromLevelId: x.skillFromLevelId, toLevelId: x.skillLevelOnCompletionId,
    })),
    ...programs.map((x) => ({
      key: `CLASSROOM-${x.id}`, type: 'CLASSROOM' as const, id: x.id, code: x.code, title: x.name, category: x.category,
      status: x.isActive ? 'ACTIVE' : 'INACTIVE', length: x.duration != null ? `${Number(x.duration)} ${(x.durationUnit ?? 'HOURS').toLowerCase()}` : null,
      mandatory: x.isMandatory, lessons: null, learners: null,
      skillId: x.skillId, fromLevelId: x.fromLevelId, toLevelId: x.toLevelId,
    })),
  ];
  return NextResponse.json({ items, skills, levels });
}

export async function PATCH(request: NextRequest) {
  try {
    const auth = learningAuth(request);
    if ('error' in auth) return auth.error;
    if (!(await isLearningHrOrAdmin(request))) return NextResponse.json({ error: 'HR / admin only' }, { status: 403 });
    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const num = (v: unknown) => (v === '' || v == null || Number(v) === 0 ? null : Number(v));
    const id = Number(b.id);
    const skillId = num(b.skillId);
    const fromLevelId = num(b.fromLevelId);
    const toLevelId = num(b.toLevelId);
    const c = auth.companyId;
    if (skillId && !(await prisma.skill.findFirst({ where: { id: skillId, companyId: c, deletedAt: null }, select: { id: true } }))) {
      return NextResponse.json({ error: 'Skill not found' }, { status: 404 });
    }
    const levelIds = [fromLevelId, toLevelId].filter((x): x is number => x != null);
    const levels = levelIds.length ? await prisma.skillLevel.findMany({ where: { id: { in: levelIds }, companyId: c, deletedAt: null }, select: { id: true, levelNumber: true } }) : [];
    if (levels.length !== new Set(levelIds).size) return NextResponse.json({ error: 'Level not found' }, { status: 404 });
    if (!skillId && (fromLevelId || toLevelId)) return NextResponse.json({ error: 'Choose the skill first' }, { status: 400 });
    if (skillId && !toLevelId) return NextResponse.json({ error: 'Choose the level the training reaches' }, { status: 400 });
    const lvl = (x: number | null) => levels.find((l) => l.id === x)?.levelNumber ?? 0;
    if (fromLevelId && toLevelId && lvl(toLevelId) <= lvl(fromLevelId)) return NextResponse.json({ error: 'The "to" level must be above the "from" level' }, { status: 400 });

    if (b.type === 'ONLINE') {
      const before = await prisma.course.findFirst({ where: { id, companyId: c, deletedAt: null } });
      if (!before) return NextResponse.json({ error: 'Course not found' }, { status: 404 });
      await prisma.course.update({ where: { id }, data: { skillId, skillFromLevelId: skillId ? fromLevelId : null, skillLevelOnCompletionId: skillId ? toLevelId : null } });
      await auditLearning(c, auth.actor, 'Course', id, 'UPDATE', { skillId: before.skillId, from: before.skillFromLevelId, to: before.skillLevelOnCompletionId }, { skillId, from: fromLevelId, to: toLevelId }, 'Training Catalogue level step');
    } else if (b.type === 'CLASSROOM') {
      const before = await prisma.trainingProgram.findFirst({ where: { id, companyId: c, deletedAt: null } });
      if (!before) return NextResponse.json({ error: 'Program not found' }, { status: 404 });
      await prisma.trainingProgram.update({ where: { id }, data: { skillId, fromLevelId: skillId ? fromLevelId : null, toLevelId: skillId ? toLevelId : null } });
      await auditLearning(c, auth.actor, 'TrainingProgram', id, 'UPDATE', { skillId: before.skillId, from: before.fromLevelId, to: before.toLevelId }, { skillId, from: fromLevelId, to: toLevelId }, 'Training Catalogue level step');
    } else {
      return NextResponse.json({ error: 'Unknown training type' }, { status: 400 });
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('[training-catalogue] PATCH failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Could not save') }, { status: 500 });
  }
}
