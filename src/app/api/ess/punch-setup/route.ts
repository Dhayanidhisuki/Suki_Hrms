/**
 * GET /api/ess/punch-setup → { face: FaceState, fingerprint: FingerprintState }
 *
 * Both punch checks of the signed-in employee in one call, for the mobile
 * app's setup screen (face photos and fingerprint are set up together there;
 * either one is enough to punch). Face photos set up on the web count here too.
 */

import { NextRequest, NextResponse } from 'next/server';
import { ownEmployee } from '@/lib/essSelf';
import { faceState } from '@/lib/faceEnrollment';
import { fingerprintState } from '@/lib/fingerprintEnrollment';

export async function GET(request: NextRequest) {
  const own = await ownEmployee(request);
  if ('error' in own) return own.error;
  const [face, fingerprint] = await Promise.all([faceState(own.employeeId), fingerprintState(own.employeeId)]);
  return NextResponse.json({ face, fingerprint });
}
