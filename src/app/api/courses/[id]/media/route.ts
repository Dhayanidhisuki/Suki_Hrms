/**
 * POST /api/courses/[id]/media { kind: 'VIDEO' | 'DOCUMENT', name, size }
 * Starts a lesson file upload for this course (HR / admin). The file then goes
 * up in pieces to …/media/[uploadId] — see src/lib/learning/courseMedia.ts for
 * why (the request proxy buffers at most 10 MB) and the limits.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { learningAuth, isLearningHrOrAdmin } from '@/lib/learning/shared';
import { startUpload } from '@/lib/learning/courseMedia';
import { safeErrorMessage } from '@/lib/safeError';

type Ctx = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, { params }: Ctx) {
  try {
    const auth = learningAuth(request);
    if ('error' in auth) return auth.error;
    if (!(await isLearningHrOrAdmin(request))) return NextResponse.json({ error: 'HR / admin only' }, { status: 403 });
    const courseId = Number((await params).id);
    const course = await prisma.course.findFirst({ where: { id: courseId, companyId: auth.companyId, deletedAt: null }, select: { id: true } });
    if (!course) return NextResponse.json({ error: 'Course not found' }, { status: 404 });
    const body = (await request.json().catch(() => ({}))) as { kind?: unknown; name?: unknown; size?: unknown };
    const out = await startUpload({
      companyId: auth.companyId, courseId, kind: String(body.kind ?? ''), name: String(body.name ?? ''), size: Number(body.size), userId: auth.actor.userId,
    });
    if ('error' in out) return NextResponse.json({ error: out.error }, { status: 400 });
    return NextResponse.json(out, { status: 201 });
  } catch (err) {
    console.error('[courses/media] start failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Could not start the upload') }, { status: 500 });
  }
}
