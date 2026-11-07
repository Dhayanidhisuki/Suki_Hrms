/**
 * POST /api/ess/location/ping  { latitude, longitude, accuracy? }
 *
 * One on-duty position from the employee's own browser. Accepted only when
 * tracking is on for them, they have agreed, and they are on duty (punched
 * in, not out). At most one position a minute is stored.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { resolveOwnEmployeeId } from '@/lib/reportingManager';
import { trackingState } from '@/lib/locationTracking';
import { hit } from '@/lib/rateLimit';

export async function POST(request: NextRequest) {
  const userId = Number(request.headers.get('x-user-id'));
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const employeeId = userId ? await resolveOwnEmployeeId(userId) : null;
  if (!employeeId) return NextResponse.json({ error: 'No linked employee record' }, { status: 403 });

  const body = await request.json().catch(() => null);
  const lat = Number(body?.latitude);
  const lon = Number(body?.longitude);
  const acc = body?.accuracy == null ? null : Number(body.accuracy);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    return NextResponse.json({ error: 'latitude and longitude are required' }, { status: 400 });
  }

  const state = await trackingState(employeeId);
  if (!state.enabled || !state.consented || !state.onDuty) {
    return NextResponse.json({ recorded: false, ...state });
  }
  if (!hit(`location-ping:${employeeId}`, 1, 60_000).allowed) {
    return NextResponse.json({ recorded: false, reason: 'too soon', ...state });
  }

  await prisma.locationPing.create({
    data: {
      companyId: scope.companyId,
      employeeId,
      recordedAt: new Date(),
      latitude: lat,
      longitude: lon,
      accuracyM: acc !== null && Number.isFinite(acc) ? Math.round(acc) : null,
    },
  });
  return NextResponse.json({ recorded: true, ...state });
}
