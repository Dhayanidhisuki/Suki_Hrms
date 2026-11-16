/**
 * Fingerprint for punching from the mobile app — the signed-in employee's own side.
 * See src/lib/fingerprintEnrollment.ts for how the check works.
 *
 * GET    /api/ess/fingerprint  → FingerprintState
 * POST   /api/ess/fingerprint  { agree: true, deviceId, deviceName?, platform: 'android'|'ios', publicKey }
 *        Set up (first time, or once HR allowed a change). In use at once;
 *        HR checks it afterwards. publicKey: the keystore key that unlocks
 *        only with a fingerprint — base64 SPKI, base64 raw P-256 point, or PEM.
 * DELETE /api/ess/fingerprint  — stop using fingerprint (withdraw). Face punches still work.
 */

import { NextRequest, NextResponse } from 'next/server';
import { ownEmployee } from '@/lib/essSelf';
import { fingerprintState, removeFingerprint, submitFingerprint } from '@/lib/fingerprintEnrollment';

export async function GET(request: NextRequest) {
  const own = await ownEmployee(request);
  if ('error' in own) return own.error;
  return NextResponse.json(await fingerprintState(own.employeeId));
}

export async function POST(request: NextRequest) {
  const own = await ownEmployee(request);
  if ('error' in own) return own.error;
  const body = await request.json().catch(() => null);
  if (body?.agree !== true) return NextResponse.json({ error: 'Agree to the use of fingerprint for punching first (agree: true).' }, { status: 400 });

  const result = await submitFingerprint({
    companyId: own.companyId,
    employeeId: own.employeeId,
    userId: own.userId,
    deviceId: body.deviceId,
    deviceName: body.deviceName,
    platform: body.platform,
    publicKey: body.publicKey,
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json(await fingerprintState(own.employeeId), { status: 201 });
}

export async function DELETE(request: NextRequest) {
  const own = await ownEmployee(request);
  if ('error' in own) return own.error;
  await removeFingerprint(own.employeeId, own.userId, 'Withdrawn by the employee');
  return NextResponse.json(await fingerprintState(own.employeeId));
}
