/**
 * POST /api/learning-paths/[id]/assign { employeeIds?, departmentId?, dueDate? }
 * Enrols the people in every course of a published path (source PATH). HR / L&D admin.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { learningAuth, isLearningHrOrAdmin, auditLearning } from '@/lib/learning/shared';
import { enrollEmployees } from '@/lib/learning/courses';
import { notifyCourseEvent } from '@/lib/learning/courseNotify';
import { parseDueDate, resolveAssignees } from '@/lib/learning/assignTargets';
import { safeErrorMessage } from '@/lib/safeError';

type Ctx = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, { params }: Ctx) {
  try {
    const auth = learningAuth(request);
    if ('error' in auth) return auth.error;
    if (!(await isLearningHrOrAdmin(request))) return NextResponse.json({ error: 'HR / L&D admin only' }, { status: 403 });
    const id = Number((await params).id);
    const path = await prisma.learningPath.findFirst({ where: { id, companyId: auth.companyId, deletedAt: null }, include: { courses: { orderBy: { sortOrder: 'asc' } } } });
    if (!path) return NextResponse.json({ error: 'Learning path not found' }, { status: 404 });
    if (path.status !== 'PUBLISHED') return NextResponse.json({ error: 'Publish the learning path before assigning it' }, { status: 409 });
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const employees = await resolveAssignees(auth.companyId, body);
    if (employees.length === 0) return NextResponse.json({ error: 'Choose employees or a department' }, { status: 400 });
    const dueDate = parseDueDate(body.dueDate);
    const { newEmployeeIds, ...result } = await enrollEmployees(auth.companyId, path.courses.map((c) => c.courseId), employees, {
      source: 'PATH', pathId: id, dueDate, assignedByUserId: auth.actor.userId,
    });
    await auditLearning(auth.companyId, auth.actor, 'LearningPath', id, 'ASSIGN', null, result, `Assigned to ${employees.length} employee(s)`);
    // One "learning path assigned" mail per newly enrolled person (not one per course).
    notifyCourseEvent(auth.companyId, 'LEARNING_PATH_ASSIGNED', { employeeIds: newEmployeeIds, pathId: id, dueDate });
    return NextResponse.json({ ...result, employees: employees.length, courses: path.courses.length }, { status: 201 });
  } catch (err) {
    console.error('[learning-paths/:id/assign] failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Failed to assign') }, { status: 500 });
  }
}
