/**
 * GET /api/courses/[id]/enrollments — who is enrolled and how far they are (HR / L&D).
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { learningAuth, isLearningHrOrAdmin } from '@/lib/learning/shared';

type Ctx = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, { params }: Ctx) {
  const auth = learningAuth(request);
  if ('error' in auth) return auth.error;
  if (!(await isLearningHrOrAdmin(request))) return NextResponse.json({ error: 'HR / L&D admin only' }, { status: 403 });
  const courseId = Number((await params).id);
  const rows = await prisma.courseEnrollment.findMany({
    where: { companyId: auth.companyId, courseId, status: { not: 'CANCELLED' } },
    orderBy: { createdAt: 'desc' },
    select: { id: true, employeeId: true, source: true, status: true, progressPct: true, dueDate: true, startedAt: true, completedAt: true, certificateId: true },
  });
  const emps = await prisma.employee.findMany({
    where: { id: { in: rows.map((r) => r.employeeId) } },
    select: { id: true, employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true },
  });
  const byId = new Map(emps.map((e) => [e.id, e]));
  return NextResponse.json({ data: rows.map((r) => ({ ...r, employee: byId.get(r.employeeId) ?? null })) });
}
