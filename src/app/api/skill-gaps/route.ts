/**
 * Skill gaps → training (the manufacturing learning cycle, docs/LEARNING_MASTERS_2026-11-28.md).
 *
 * GET  → { assigned, signOffs, canAssign } — what is already under way per employee × skill,
 *        for the Skill Matrix grid: open online enrolments and open classroom needs for a
 *        training of that skill, and pending practical sign-offs.
 * POST { skillId, employeeIds, training: { type: 'ONLINE' | 'CLASSROOM', id }, dueDate? }
 *        ONLINE    → enrols them in the published course (mail as usual).
 *        CLASSROOM → an approved training need for that program and skill, which goes into
 *                    classroom planning (yearly plan → session → nomination).
 *        Only for employees the caller may ASSIGN for (Learning Roles master).
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { learningAuth, auditLearning } from '@/lib/learning/shared';
import { enrollEmployees } from '@/lib/learning/courses';
import { notifyCourseEvent } from '@/lib/learning/courseNotify';
import { parseDueDate } from '@/lib/learning/assignTargets';
import { inScope, learningScope } from '@/lib/learning/skillFlow';
import { safeErrorMessage } from '@/lib/safeError';

const OPEN_NEED = ['DRAFT', 'SUBMITTED', 'PENDING', 'APPROVED', 'RETURNED', 'PLANNED'];

export async function GET(request: NextRequest) {
  const auth = learningAuth(request);
  if ('error' in auth) return auth.error;
  const c = auth.companyId;
  const [enrollments, needs, signOffs, assignScope] = await Promise.all([
    prisma.courseEnrollment.findMany({
      where: { companyId: c, status: { in: ['ENROLLED', 'IN_PROGRESS'] }, course: { skillId: { not: null }, deletedAt: null } },
      select: { employeeId: true, status: true, progressPct: true, course: { select: { skillId: true, title: true } } },
    }),
    prisma.trainingNeedRequest.findMany({
      where: { companyId: c, deletedAt: null, skillId: { not: null }, status: { in: OPEN_NEED } },
      select: { employeeId: true, skillId: true, status: true, trainingProgramId: true },
    }),
    prisma.skillSignOff.findMany({ where: { companyId: c, status: 'PENDING' }, select: { employeeId: true, skillId: true } }).catch(() => []),
    learningScope(request, c, auth.actor, 'ASSIGN'),
  ]);
  const programIds = [...new Set(needs.map((n) => n.trainingProgramId).filter((x): x is number => x != null))];
  const programs = programIds.length ? await prisma.trainingProgram.findMany({ where: { id: { in: programIds } }, select: { id: true, name: true } }) : [];
  const pName = new Map(programs.map((p) => [p.id, p.name]));
  const assigned = [
    ...enrollments.map((e) => ({ employeeId: e.employeeId, skillId: e.course.skillId!, kind: 'ONLINE' as const, title: e.course.title, status: e.status, progressPct: Number(e.progressPct) })),
    ...needs.map((n) => ({ employeeId: n.employeeId, skillId: n.skillId!, kind: 'CLASSROOM' as const, title: n.trainingProgramId ? pName.get(n.trainingProgramId) ?? 'Classroom training' : 'Training need', status: n.status, progressPct: null })),
  ];
  return NextResponse.json({ assigned, signOffs, canAssign: assignScope.all ? 'ALL' : assignScope.employeeIds });
}

export async function POST(request: NextRequest) {
  try {
    const auth = learningAuth(request);
    if ('error' in auth) return auth.error;
    const c = auth.companyId;
    const body = (await request.json().catch(() => ({}))) as { skillId?: unknown; employeeIds?: unknown; training?: { type?: unknown; id?: unknown }; dueDate?: unknown };
    const skillId = Number(body.skillId);
    const ids = Array.isArray(body.employeeIds) ? [...new Set(body.employeeIds.map(Number).filter((n) => Number.isInteger(n) && n > 0))] : [];
    if (!ids.length) return NextResponse.json({ error: 'Choose the employees' }, { status: 400 });
    const scope = await learningScope(request, c, auth.actor, 'ASSIGN');
    const allowed = ids.filter((id) => inScope(scope, id));
    if (!allowed.length) return NextResponse.json({ error: 'You may not assign training to these employees (Learning Roles)' }, { status: 403 });
    const employees = await prisma.employee.findMany({ where: { id: { in: allowed }, companyId: c, deletedAt: null }, select: { id: true } });
    const empIds = employees.map((e) => e.id);
    const dueDate = parseDueDate(body.dueDate);
    const type = body.training?.type;
    const trainingId = Number(body.training?.id);

    if (type === 'ONLINE') {
      const course = await prisma.course.findFirst({ where: { id: trainingId, companyId: c, deletedAt: null }, select: { id: true, status: true, skillId: true, title: true } });
      if (!course) return NextResponse.json({ error: 'Course not found' }, { status: 404 });
      if (course.status !== 'PUBLISHED') return NextResponse.json({ error: 'Publish the course before assigning it' }, { status: 409 });
      if (course.skillId !== skillId) return NextResponse.json({ error: 'This course does not build that skill' }, { status: 400 });
      const { newEmployeeIds, ...result } = await enrollEmployees(c, [course.id], empIds, { source: 'ASSIGNED', dueDate, assignedByUserId: auth.actor.userId });
      notifyCourseEvent(c, 'COURSE_ASSIGNED', { employeeIds: newEmployeeIds, courseId: course.id, dueDate });
      await auditLearning(c, auth.actor, 'Course', course.id, 'ASSIGN', null, { ...result, skillId, from: 'SKILL_GAP' }, `Assigned from a skill gap to ${empIds.length} employee(s)`);
      return NextResponse.json({ type, assigned: result.created, already: result.existing, skipped: ids.length - empIds.length }, { status: 201 });
    }
    if (type === 'CLASSROOM') {
      const program = await prisma.trainingProgram.findFirst({ where: { id: trainingId, companyId: c, deletedAt: null }, select: { id: true, skillId: true, toLevelId: true, name: true } });
      if (!program) return NextResponse.json({ error: 'Program not found' }, { status: 404 });
      if (program.skillId !== skillId) return NextResponse.json({ error: 'This program does not build that skill' }, { status: 400 });
      const levels = await prisma.employeeSkillLevel.findMany({ where: { companyId: c, skillId, employeeId: { in: empIds } }, select: { employeeId: true, currentLevelId: true } });
      const cur = new Map(levels.map((l) => [l.employeeId, l.currentLevelId]));
      const open = await prisma.trainingNeedRequest.findMany({ where: { companyId: c, deletedAt: null, skillId, trainingProgramId: program.id, employeeId: { in: empIds }, status: { in: OPEN_NEED } }, select: { employeeId: true } });
      const has = new Set(open.map((o) => o.employeeId));
      const now = new Date();
      const todo = empIds.filter((id) => !has.has(id));
      if (todo.length) {
        await prisma.trainingNeedRequest.createMany({
          data: todo.map((employeeId) => ({
            companyId: c, employeeId, skillId, trainingProgramId: program.id, source: 'SKILL_GAP', status: 'APPROVED',
            reason: `Skill gap — assigned ${program.name}`.slice(0, 500), currentLevelId: cur.get(employeeId) ?? null, requiredLevelId: program.toLevelId,
            targetDate: dueDate, proposedMethod: 'CLASSROOM', approvedByUserId: auth.actor.userId, approvedAt: now,
          })),
        });
      }
      await auditLearning(c, auth.actor, 'TrainingProgram', program.id, 'ASSIGN', null, { skillId, employees: todo.length, from: 'SKILL_GAP' }, `Classroom training need from a skill gap for ${todo.length} employee(s)`);
      return NextResponse.json({ type, assigned: todo.length, already: has.size, skipped: ids.length - empIds.length }, { status: 201 });
    }
    return NextResponse.json({ error: 'Choose a training' }, { status: 400 });
  } catch (err) {
    console.error('[skill-gaps] POST failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Could not assign') }, { status: 500 });
  }
}
