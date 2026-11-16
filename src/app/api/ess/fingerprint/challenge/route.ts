/**
 * POST /api/ess/fingerprint/challenge  → { challenge, expiresAt, deviceId }
 *
 * Step 1 of a fingerprint punch. The app shows the fingerprint prompt, signs
 * the exact `challenge` string (UTF-8, SHA-256) with the keystore key, and
 * sends { fingerprint: { challenge, signature, deviceId } } to
 * /api/ess/attendance/punch-in or punch-out within 2 minutes.
 */

import { NextRequest, NextResponse } from 'next/server';
import { ownEmployee } from '@/lib/essSelf';
import { issuePunchChallenge } from '@/lib/fingerprintEnrollment';

export async function POST(request: NextRequest) {
  const own = await ownEmployee(request);
  if ('error' in own) return own.error;
  const result = await issuePunchChallenge(own.employeeId);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ challenge: result.challenge, expiresAt: result.expiresAt, deviceId: result.deviceId });
}
