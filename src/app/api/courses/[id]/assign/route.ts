/**
 * POST /api/courses/[id]/assign { employeeIds?: number[], departmentId?: number, dueDate?: 'YYYY-MM-DD' }
 * Enrols the chosen employees (and / or a whole department) in a published course.
 * Already-enrolled people are left as they are. HR / L&D admin.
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
    const course = await prisma.course.findFirst({ where: { id, companyId: auth.companyId, deletedAt: null }, select: { id: true, status: true } });
    if (!course) return NextResponse.json({ error: 'Course not found' }, { status: 404 });
    if (course.status !== 'PUBLISHED') return NextResponse.json({ error: 'Publish the course before assigning it' }, { status: 409 });
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const employees = await resolveAssignees(auth.companyId, body);
    if (employees.length === 0) return NextResponse.json({ error: 'Choose employees or a department' }, { status: 400 });
    const dueDate = parseDueDate(body.dueDate);
    const { newEmployeeIds, ...result } = await enrollEmployees(auth.companyId, [id], employees, { source: 'ASSIGNED', dueDate, assignedByUserId: auth.actor.userId });
    await auditLearning(auth.companyId, auth.actor, 'Course', id, 'ASSIGN', null, result, `Assigned to ${employees.length} employee(s)`);
    // Only people newly enrolled get the "course assigned" mail.
    notifyCourseEvent(auth.companyId, 'COURSE_ASSIGNED', { employeeIds: newEmployeeIds, courseId: id, dueDate });
    return NextResponse.json({ ...result, employees: employees.length }, { status: 201 });
  } catch (err) {
    console.error('[courses/:id/assign] failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Failed to assign') }, { status: 500 });
  }
}
