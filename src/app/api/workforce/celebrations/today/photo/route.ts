/**
 * GET /api/workforce/celebrations/today/photo?id=<employeeId> — the profile
 * photo of someone whose birthday is today, for the birthday popup.
 *
 * Any signed-in user of the company may load it, but only for an employee of
 * their own company whose birthday is today (IST); every other photo still
 * needs employee.view on /api/employees/[id]/photo.
 */

import { NextRequest, NextResponse } from 'next/server';
import { getCompanyId } from '@/lib/companyScope';
import { birthdaysOn, istTodayIso, photoOf } from '@/lib/birthdays';

export async function GET(request: NextRequest) {
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const id = Number(request.nextUrl.searchParams.get('id'));
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: 'id is required' }, { status: 400 });

  const today = await birthdaysOn(scope.companyId, istTodayIso());
  if (!today.some((p) => p.id === id)) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const photo = await photoOf(id);
  if (!photo) return NextResponse.json({ error: 'No photo' }, { status: 404 });
  return new NextResponse(new Uint8Array(photo.content), {
    status: 200,
    headers: { 'Content-Type': photo.contentType, 'Cache-Control': 'private, max-age=3600' },
  });
}
