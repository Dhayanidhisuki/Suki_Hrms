/**
 * GET /api/workforce/tracking/place?lat=&lon=
 *
 * The locality name ("Guindy, Chennai") for a Day 360 stop that matches no
 * site visit or Masters › Sites location (workforce.tracking.view). Looked up
 * on OpenStreetMap's Nominatim with the position rounded to ~110 m, one
 * request per second, cached — see src/lib/reverseGeocode.ts. Returns
 * { name: null } when the lookup is off or unavailable.
 */

import { NextRequest, NextResponse } from 'next/server';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { areaName } from '@/lib/reverseGeocode';

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'workforce.tracking.view');
  if (permErr) return permErr;
  const lat = Number(request.nextUrl.searchParams.get('lat'));
  const lon = Number(request.nextUrl.searchParams.get('lon'));
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    return NextResponse.json({ error: 'lat and lon are required' }, { status: 400 });
  }
  return NextResponse.json({ name: await areaName(lat, lon) });
}
