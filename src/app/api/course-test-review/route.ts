/**
 * Test Review (Online Learning BRD FR-19–23) — HR sees every employee; a
 * reporting manager sees their direct reports. Logic: src/lib/learning/testReview.ts.
 *
 * GET  ?status=PENDING|ACCEPTED|RETEST_ORDERED|ALL &courseId &employeeId &result=PASS|FAIL &flagged=1
 *      → { data: rows, courses, isHr }
 * POST { action: 'ACCEPT', attemptIds: number[], note? }
 *      { action: 'RETEST', attemptId, reason, lessonIds? }   (lessonIds: final test only)
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { learningAuth, auditLearning } from '@/lib/learning/shared';
import { acceptAttempts, listReviewRows, orderRetest, reviewScope, type ReviewFilters } from '@/lib/learning/testReview';
import { safeErrorMessage } from '@/lib/safeError';

const STATUSES = ['PENDING', 'ACCEPTED', 'RETEST_ORDERED', 'ALL'] as const;
const num = (v: string | null) => (v && /^\d+$/.test(v) ? Number(v) : null);

export async function GET(request: NextRequest) {
  try {
    const auth = learningAuth(request);
    if ('error' in auth) return auth.error;
    const scope = await reviewScope(request, auth.companyId, auth.actor);
    const sp = request.nextUrl.searchParams;
    const status = sp.get('status') ?? 'PENDING';
    const result = sp.get('result');
    const filters: ReviewFilters = {
      status: (STATUSES as readonly string[]).includes(status) ? (status as ReviewFilters['status']) : 'PENDING',
      courseId: num(sp.get('courseId')),
      employeeId: num(sp.get('employeeId')),
      result: result === 'PASS' || result === 'FAIL' ? result : null,
      flaggedOnly: sp.get('flagged') === '1',
    };
    const [data, courses] = await Promise.all([
      listReviewRows(auth.companyId, scope, filters),
      prisma.course.findMany({ where: { companyId: auth.companyId, deletedAt: null }, orderBy: { title: 'asc' }, select: { id: true, title: true } }),
    ]);
    return NextResponse.json({ data, courses, isHr: scope.all });
  } catch (err) {
    console.error('[course-test-review] GET failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Could not load results') }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = learningAuth(request);
    if ('error' in auth) return auth.error;
    const scope = await reviewScope(request, auth.companyId, auth.actor);
    if (!scope.all && scope.employeeIds.length === 0) return NextResponse.json({ error: 'Only HR, an admin or a reporting manager can review test results' }, { status: 403 });
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const userId = auth.actor.userId;

    if (body.action === 'ACCEPT') {
      const ids = Array.isArray(body.attemptIds) ? body.attemptIds.map(Number).filter((n) => Number.isInteger(n) && n > 0) : [];
      if (!ids.length) return NextResponse.json({ error: 'Choose the results to accept' }, { status: 400 });
      const note = typeof body.note === 'string' && body.note.trim() ? body.note.trim().slice(0, 500) : null;
      const out = await acceptAttempts(auth.companyId, scope, ids, userId, note);
      await auditLearning(auth.companyId, auth.actor, 'CourseTestAttempt', null, 'REVIEW_ACCEPT', null, { ids, ...out });
      return NextResponse.json(out);
    }
    if (body.action === 'RETEST') {
      const attemptId = Number(body.attemptId);
      const lessonIds = Array.isArray(body.lessonIds) ? body.lessonIds.map(Number).filter((n) => Number.isInteger(n) && n > 0) : [];
      const out = await orderRetest(auth.companyId, scope, { attemptId, reason: String(body.reason ?? ''), lessonIds }, userId);
      if ('error' in out) return NextResponse.json({ error: out.error }, { status: out.status });
      await auditLearning(auth.companyId, auth.actor, 'CourseTestAttempt', attemptId, 'REVIEW_RETEST', null, { reason: body.reason, lessonIds, ...out });
      return NextResponse.json(out);
    }
    return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
  } catch (err) {
    console.error('[course-test-review] POST failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Could not save the review') }, { status: 500 });
  }
}
