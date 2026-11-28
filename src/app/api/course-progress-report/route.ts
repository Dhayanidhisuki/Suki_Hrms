/**
 * GET /api/course-progress-report?courseId&status — online course progress,
 * one row per employee and course with its lessons (Online Learning BRD FR-34).
 * HR sees everyone; a reporting manager their team (FR-40).
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { learningAuth } from '@/lib/learning/shared';
import { reviewScope } from '@/lib/learning/testReview';
import { courseProgressReport } from '@/lib/learning/courseProgressReport';
import { safeErrorMessage } from '@/lib/safeError';

const STATUSES = ['ENROLLED', 'IN_PROGRESS', 'COMPLETED'];

export async function GET(request: NextRequest) {
  try {
    const auth = learningAuth(request);
    if ('error' in auth) return auth.error;
    const scope = await reviewScope(request, auth.companyId, auth.actor);
    const sp = request.nextUrl.searchParams;
    const courseId = /^\d+$/.test(sp.get('courseId') ?? '') ? Number(sp.get('courseId')) : null;
    const status = STATUSES.includes(sp.get('status') ?? '') ? sp.get('status') : null;
    const [data, courses] = await Promise.all([
      courseProgressReport(auth.companyId, scope, { courseId, status }),
      prisma.course.findMany({ where: { companyId: auth.companyId, deletedAt: null }, orderBy: { title: 'asc' }, select: { id: true, title: true } }),
    ]);
    return NextResponse.json({ data, courses, isHr: scope.all });
  } catch (err) {
    console.error('[course-progress-report] failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Could not load the report') }, { status: 500 });
  }
}
