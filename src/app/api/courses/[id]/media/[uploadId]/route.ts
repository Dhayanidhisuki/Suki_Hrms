/**
 * PUT  /api/courses/[id]/media/[uploadId]?offset=N   body: the next piece (≤ 8 MB, raw bytes)
 * POST /api/courses/[id]/media/[uploadId]             finish: checks the file, returns { url, name, size }
 * HR / admin only. See src/lib/learning/courseMedia.ts.
 */

import { NextRequest, NextResponse } from 'next/server';
import { learningAuth, isLearningHrOrAdmin, auditLearning } from '@/lib/learning/shared';
import { appendChunk, completeUpload, CHUNK_BYTES } from '@/lib/learning/courseMedia';
import { safeErrorMessage } from '@/lib/safeError';

type Ctx = { params: Promise<{ id: string; uploadId: string }> };

async function gate(request: NextRequest) {
  const auth = learningAuth(request);
  if ('error' in auth) return { res: auth.error };
  if (!(await isLearningHrOrAdmin(request))) return { res: NextResponse.json({ error: 'HR / admin only' }, { status: 403 }) };
  return { auth };
}

export async function PUT(request: NextRequest, { params }: Ctx) {
  try {
    const g = await gate(request);
    if ('res' in g) return g.res;
    const p = await params;
    const offset = Number(request.nextUrl.searchParams.get('offset'));
    if (!Number.isInteger(offset) || offset < 0) return NextResponse.json({ error: 'Bad offset' }, { status: 400 });
    const declared = Number(request.headers.get('content-length') ?? 0);
    if (declared > CHUNK_BYTES) return NextResponse.json({ error: 'Piece too large' }, { status: 413 });
    const chunk = new Uint8Array(await request.arrayBuffer());
    const out = await appendChunk(p.uploadId, g.auth.companyId, Number(p.id), offset, chunk);
    if ('error' in out) return NextResponse.json({ error: out.error }, { status: out.status });
    return NextResponse.json(out);
  } catch (err) {
    console.error('[courses/media] chunk failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Could not save this piece') }, { status: 500 });
  }
}

export async function POST(request: NextRequest, { params }: Ctx) {
  try {
    const g = await gate(request);
    if ('res' in g) return g.res;
    const p = await params;
    const out = await completeUpload(p.uploadId, g.auth.companyId, Number(p.id));
    if ('error' in out) return NextResponse.json({ error: out.error }, { status: out.status });
    await auditLearning(g.auth.companyId, g.auth.actor, 'Course', Number(p.id), 'UPLOAD_MEDIA', null, out);
    return NextResponse.json(out, { status: 201 });
  } catch (err) {
    console.error('[courses/media] complete failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Could not finish the upload') }, { status: 500 });
  }
}
