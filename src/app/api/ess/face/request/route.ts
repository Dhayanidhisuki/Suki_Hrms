/**
 * POST /api/ess/face/request  { note? }
 * The employee asks HR to let them replace face photos already in use
 * (new glasses, beard, punches keep getting flagged…). HR answers in
 * Workforce › Face Enrollment › Requests by allowing one update or declining.
 */

import { NextRequest, NextResponse } from 'next/server';
import { ownEmployee } from '@/lib/essSelf';
import { faceState, requestUpdate } from '@/lib/faceEnrollment';

export async function POST(request: NextRequest) {
  const own = await ownEmployee(request);
  if ('error' in own) return own.error;
  const state = await faceState(own.employeeId);
  if (state.canUpload !== 'locked') return NextResponse.json({ error: 'You can already take your face photos — no request needed.' }, { status: 409 });
  const body = await request.json().catch(() => null);
  const note = typeof body?.note === 'string' && body.note.trim() ? body.note.trim().slice(0, 300) : null;
  await requestUpdate(own.employeeId, note);
  return NextResponse.json(await faceState(own.employeeId));
}
