/**
 * POST /api/ess/face/check  { photo }  → { ok: true } | { ok: false, message }
 *
 * Checks one face photo while it is being taken (one live face, big
 * enough), so a bad shot is retaken on the spot instead of after all five.
 * Nothing is stored. Used by the ESS face setup and by HR capturing photos
 * in person, so it needs only a signed-in user.
 */

import { NextRequest, NextResponse } from 'next/server';
import { analyzeEnrollPhoto, ENROLL_PROBLEM_TEXT } from '@/lib/faceMatch';
import { isPhotoDataUrl } from '@/lib/faceEnrollment';

export async function POST(request: NextRequest) {
  if (!Number(request.headers.get('x-user-id'))) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await request.json().catch(() => null);
  if (!isPhotoDataUrl(body?.photo)) return NextResponse.json({ error: 'photo (JPEG/PNG data URL) is required' }, { status: 400 });
  const r = await analyzeEnrollPhoto(body.photo);
  return NextResponse.json(r.ok ? { ok: true } : { ok: false, message: ENROLL_PROBLEM_TEXT[r.problem] });
}
