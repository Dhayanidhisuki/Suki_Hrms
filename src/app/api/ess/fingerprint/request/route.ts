/**
 * POST /api/ess/fingerprint/request  { note? }
 * The employee asks HR to let them change the fingerprint in use (new phone,
 * sensor replaced…). HR answers in Workforce › Face Enrollment › Fingerprint ›
 * Requests by allowing one change or declining.
 */

import { NextRequest, NextResponse } from 'next/server';
import { ownEmployee } from '@/lib/essSelf';
import { fingerprintState, requestFingerprintChange } from '@/lib/fingerprintEnrollment';

export async function POST(request: NextRequest) {
  const own = await ownEmployee(request);
  if ('error' in own) return own.error;
  const state = await fingerprintState(own.employeeId);
  if (state.canSetup !== 'locked') return NextResponse.json({ error: 'You can already set up your fingerprint — no request needed.' }, { status: 409 });
  const body = await request.json().catch(() => null);
  const note = typeof body?.note === 'string' && body.note.trim() ? body.note.trim().slice(0, 300) : null;
  const result = await requestFingerprintChange(own.employeeId, note);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json(await fingerprintState(own.employeeId));
}
